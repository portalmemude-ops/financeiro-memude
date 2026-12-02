import { createHash, randomUUID } from 'node:crypto'
import { PORTAL_MEMUDE_COMPANY_ID, verifyCoreWebhook } from '../../../utils/core-integration'
import { CORE_SALE_DELETE_EVENT } from '../../../utils/core-sync-scheduler'
import { serviceRoleClient } from '../../../utils/service-client'

// Aviso de alteração vindo do MeMude Core.
// - Pedido de exclusão de venda: atendido na hora (só chama delete_core_sale_mirror).
// - Qualquer outro aviso: só é registrado como "pending". A cópia do Core roda
//   depois, uma vez para o lote inteiro (server/utils/core-sync-scheduler.ts).
export default defineEventHandler(async event => {
  const rawBody = await readRawBody(event, 'utf8')
  if (!rawBody || !verifyCoreWebhook(event, rawBody))
    throw createError({ statusCode: 401, message: 'Assinatura do webhook inválida ou expirada.' })

  const payload = JSON.parse(rawBody) as Record<string, unknown>
  const eventId = typeof payload.event_id === 'string' ? payload.event_id : randomUUID()
  const entityType = typeof payload.entity_type === 'string' ? payload.entity_type : 'unknown'
  const entityId = typeof payload.entity_id === 'string' ? payload.entity_id : null
  const eventType = typeof payload.event_type === 'string' ? payload.event_type : 'changed'
  const isSaleDeletion = eventType === CORE_SALE_DELETE_EVENT && entityType === 'vendas' && Boolean(entityId)
  const finance = serviceRoleClient(event)

  const { error } = await finance.from('integration_events').insert({
    company_id: PORTAL_MEMUDE_COMPANY_ID,
    event_id: eventId,
    source: 'memude_core',
    event_type: eventType,
    entity_type: entityType,
    entity_id: entityId,
    occurred_at: typeof payload.occurred_at === 'string' ? payload.occurred_at : new Date().toISOString(),
    payload,
    payload_hash: createHash('sha256').update(rawBody).digest('hex'),
    status: isSaleDeletion ? 'processing' : 'pending',
    attempts: isSaleDeletion ? 1 : 0,
  })

  if (error?.code === '23505') {
    const { data: existing } = await finance
      .from('integration_events')
      .select('status,attempts')
      .eq('source', 'memude_core')
      .eq('event_id', eventId)
      .maybeSingle()

    if (existing?.status === 'processed' || existing?.status === 'ignored')
      return { accepted: true, duplicate: true }
    if (!isSaleDeletion && existing?.status === 'pending')
      return { accepted: true, duplicate: true, queued: true }

    const { error: retryError } = await finance
      .from('integration_events')
      .update({
        status: isSaleDeletion ? 'processing' : 'pending',
        attempts: Number(existing?.attempts ?? 0) + (isSaleDeletion ? 1 : 0),
        last_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq('source', 'memude_core')
      .eq('event_id', eventId)

    if (retryError)
      throw createError({ statusCode: 500, message: 'Não foi possível reprocessar o evento.' })
  }
  if (error && error.code !== '23505')
    throw createError({ statusCode: 500, message: 'Não foi possível registrar o evento.' })

  if (!isSaleDeletion)
    return { accepted: true, queued: true }

  try {
    const deletionRequestId = typeof payload.deletion_request_id === 'string'
      ? payload.deletion_request_id
      : eventId

    const { data: result, error: deleteError } = await (finance as any).rpc('delete_core_sale_mirror', {
      _core_venda_id: entityId,
      _request_id: deletionRequestId,
    })

    if (deleteError)
      throw createError({ statusCode: 409, message: deleteError.message })

    await finance.from('integration_events').update({
      status: 'processed',
      processed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }).eq('source', 'memude_core').eq('event_id', eventId)

    return { accepted: true, result }
  }
  catch (failure) {
    const message = failure instanceof Error ? failure.message : 'Falha ao processar evento.'

    await finance.from('integration_events').update({
      status: 'failed',
      last_error: message,
      next_retry_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    }).eq('source', 'memude_core').eq('event_id', eventId)
    throw failure
  }
})
