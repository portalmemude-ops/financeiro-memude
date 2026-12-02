import { enforceRateLimit } from '../../../utils/security'
import { authorizeCoreSync } from '../../../utils/core-integration'
import { runCoreSync } from '../../../utils/core-sync-scheduler'

// Sincronização manual (cópia completa na hora). Respeita a trava: se já houver
// uma cópia em andamento, responde 409 em vez de rodar outra em paralelo.
export default defineEventHandler(async event => {
  await authorizeCoreSync(event)
  enforceRateLimit(event, 'core-sync', 6, 60 * 60 * 1000)

  const result = await runCoreSync({ force: true, event })
  if (!result.ran)
    throw createError({ statusCode: 409, message: 'Já existe uma sincronização com o MeMude Core em andamento. Tente de novo em alguns minutos.' })

  return result
})
