import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import { coreSyncTimingFrom, decideCoreSync } from '../../utils/coreSyncSchedule'
import { PORTAL_MEMUDE_COMPANY_ID, syncCore } from './core-integration'
import { serviceRoleClient } from './service-client'

// ============================================================================
// Sincronização agendada com o MeMude Core (avisos juntados + trava).
//
// - O webhook só registra o aviso como "pending" (server/api/integrations/core/webhook.post.ts).
// - A cada minuto, server/plugins/core-sync-worker.ts chama runCoreSync().
// - runCoreSync decide (utils/coreSyncSchedule.ts) se é hora de uma cópia,
//   pega a trava e, ao terminar, marca como atendidos os avisos que a cópia cobriu.
//
// A trava usa a linha "corretores" de integration_sync_state: só quem conseguir
// trocar o last_started_at que leu (compare-and-swap num único UPDATE) roda a cópia.
// Assim nunca há duas cópias ao mesmo tempo, mesmo com mais de um container.
// ============================================================================

/** Pedido de exclusão de venda: continua sendo atendido na hora pelo webhook. */
export const CORE_SALE_DELETE_EVENT = 'vendas.delete.requested.v1'
const LOCK_RESOURCE = 'corretores'

/** Status de avisos que uma cópia completa atende (exclusão de venda nunca entra). */
const COVERED_STATUSES = ['pending', 'failed', 'processing']

export type CoreSyncRun =
  | { ran: false; reason: 'running' | 'idle' | 'collecting' | 'too_soon' }
  | ({ ran: true; eventsProcessed: number } & Awaited<ReturnType<typeof syncCore>>)

function timing() {
  return coreSyncTimingFrom({
    delayMinutes: process.env.CORE_SYNC_DELAY_MINUTES,
    minIntervalMinutes: process.env.CORE_SYNC_MIN_INTERVAL_MINUTES,
  })
}

function coveredEvents(finance: SupabaseClient) {
  return finance
    .from('integration_events')
    .select('created_at')
    .eq('company_id', PORTAL_MEMUDE_COMPANY_ID)
    .eq('source', 'memude_core')
    .neq('event_type', CORE_SALE_DELETE_EVENT)
}

/**
 * Roda uma cópia completa do Core se estiver na hora.
 * `force` (botão/endpoint manual): ignora a espera, mas nunca roda junto com outra cópia.
 */
export async function runCoreSync(options: { force?: boolean; event?: H3Event } = {}): Promise<CoreSyncRun> {
  const finance = serviceRoleClient(options.event)

  const { data: lock, error: lockError } = await finance
    .from('integration_sync_state')
    .select('last_started_at,last_completed_at')
    .eq('company_id', PORTAL_MEMUDE_COMPANY_ID)
    .eq('source', 'memude_core')
    .eq('resource', LOCK_RESOURCE)
    .single()

  if (lockError || !lock)
    throw new Error(`Falha ao consultar o estado da sincronização: ${lockError?.message ?? 'linha ausente'}`)

  const { data: oldest, error: oldestError } = await coveredEvents(finance)
    .eq('status', 'pending')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()

  if (oldestError)
    throw new Error(`Falha ao consultar avisos pendentes: ${oldestError.message}`)

  const decision = decideCoreSync({
    now: Date.now(),
    state: { lastStartedAt: lock.last_started_at, lastCompletedAt: lock.last_completed_at },
    oldestPendingAt: oldest?.created_at ?? null,
    force: options.force,
    timing: timing(),
  })

  if (!decision.run)
    return { ran: false, reason: decision.reason }

  // Corte pelo relógio do banco: só os avisos que já existiam antes da cópia começar
  // são marcados como atendidos. Os que chegarem durante a cópia ficam para a próxima.
  const { data: newest, error: newestError } = await coveredEvents(finance)
    .in('status', COVERED_STATUSES)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (newestError)
    throw new Error(`Falha ao consultar avisos pendentes: ${newestError.message}`)

  // Pega a trava: só um UPDATE consegue trocar o last_started_at que foi lido.
  const startedAt = new Date().toISOString()
  let claim = finance
    .from('integration_sync_state')
    .update({ last_started_at: startedAt, last_error: null, updated_at: startedAt })
    .eq('company_id', PORTAL_MEMUDE_COMPANY_ID)
    .eq('source', 'memude_core')
    .eq('resource', LOCK_RESOURCE)
  claim = lock.last_started_at ? claim.eq('last_started_at', lock.last_started_at) : claim.is('last_started_at', null)

  const { data: claimed, error: claimError } = await claim.select('id')
  if (claimError)
    throw new Error(`Falha ao reservar a sincronização: ${claimError.message}`)
  if (!claimed?.length)
    return { ran: false, reason: 'running' }

  const cutoff = newest?.created_at ?? null
  try {
    const result = await syncCore(options.event, { startedAt, full: options.force })

    let eventsProcessed = 0
    if (cutoff) {
      const processedAt = new Date().toISOString()

      const { data: processed, error: processedError } = await finance
        .from('integration_events')
        .update({ status: 'processed', processed_at: processedAt, next_retry_at: null, updated_at: processedAt })
        .eq('company_id', PORTAL_MEMUDE_COMPANY_ID)
        .eq('source', 'memude_core')
        .neq('event_type', CORE_SALE_DELETE_EVENT)
        .in('status', COVERED_STATUSES)
        .lte('created_at', cutoff)
        .select('id')

      if (processedError)
        throw new Error(`Cópia concluída, mas não foi possível marcar os avisos: ${processedError.message}`)
      eventsProcessed = processed?.length ?? 0
    }

    return { ran: true, eventsProcessed, ...result }
  }
  catch (failure) {
    const message = failure instanceof Error ? failure.message : 'Falha desconhecida na sincronização.'
    if (cutoff) {
      // Os avisos continuam pendentes e entram na próxima tentativa (após o intervalo mínimo).
      await finance
        .from('integration_events')
        .update({ last_error: message, updated_at: new Date().toISOString() })
        .eq('company_id', PORTAL_MEMUDE_COMPANY_ID)
        .eq('source', 'memude_core')
        .neq('event_type', CORE_SALE_DELETE_EVENT)
        .eq('status', 'pending')
        .lte('created_at', cutoff)
    }
    throw failure
  }
}
