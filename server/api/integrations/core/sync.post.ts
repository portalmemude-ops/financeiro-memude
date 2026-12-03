import { isError } from 'h3'
import { enforceRateLimit, logServerError } from '../../../utils/security'
import { authorizeCoreSync } from '../../../utils/core-integration'
import { runCoreSync } from '../../../utils/core-sync-scheduler'

// Sincronização manual (cópia completa na hora). Respeita a trava: se já houver
// uma cópia em andamento, responde 409 em vez de rodar outra em paralelo.
export default defineEventHandler(async event => {
  await authorizeCoreSync(event)
  enforceRateLimit(event, 'core-sync', 6, 60 * 60 * 1000)

  let result: Awaited<ReturnType<typeof runCoreSync>>
  try {
    result = await runCoreSync({ force: true, event })
  }
  catch (failure) {
    // O detalhe fica no log e em integration_sync_state.last_error (tela da integração).
    if (isError(failure) && failure.statusCode < 500)
      throw failure
    logServerError('core-sync', failure)
    throw createError({ statusCode: 502, message: 'Não foi possível sincronizar com o MeMude Core. Veja o último erro na tela da integração.' })
  }

  if (!result.ran)
    throw createError({ statusCode: 409, message: 'Já existe uma sincronização com o MeMude Core em andamento. Tente de novo em alguns minutos.' })

  return result
})
