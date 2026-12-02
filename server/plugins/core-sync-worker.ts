import { runCoreSync } from '../utils/core-sync-scheduler'

// ============================================================================
// Verifica a cada minuto se há avisos do Core esperando uma cópia
// (regras em utils/coreSyncSchedule.ts; trava em server/utils/core-sync-scheduler.ts).
//
// Desligar: CORE_SYNC_WORKER=off. Em `nuxt dev` fica desligado, a menos que
// CORE_SYNC_WORKER=on (para não sincronizar sem querer a partir de uma máquina local).
// ============================================================================

const TICK_MS = 60_000

export default defineNitroPlugin(() => {
  if (import.meta.prerender)
    return

  const mode = String(process.env.CORE_SYNC_WORKER ?? '').trim().toLowerCase()
  if (mode === 'off' || (import.meta.dev && mode !== 'on'))
    return

  let busy = false

  const tick = async () => {
    if (busy)
      return
    busy = true
    try {
      const result = await runCoreSync()
      if (result.ran)
        console.info(`[core-sync] cópia concluída: ${JSON.stringify(result.counts)}; ${result.eventsProcessed} avisos atendidos.`)
    }
    catch (error) {
      console.error(`[core-sync] falha: ${error instanceof Error ? error.message : String(error)}`)
    }
    finally {
      busy = false
    }
  }

  // unref: o timer nunca segura o processo aberto (build, testes, desligamento).
  setTimeout(tick, 15_000).unref?.()
  setInterval(tick, TICK_MS).unref?.()
})
