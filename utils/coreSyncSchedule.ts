// ============================================================================
// Agenda da sincronização com o MeMude Core.
//
// Cada alteração no Core vira um aviso (webhook). Antes, cada aviso baixava
// TUDO do Core na hora: à meia-noite a atualização do WordPress gera ~460
// avisos em 2 minutos, que viravam ~460 cópias completas em paralelo.
//
// Agora o aviso só é registrado (status "pending") e um único processo junta
// os avisos: espera um pouco para o lote terminar de chegar, nunca roda duas
// cópias ao mesmo tempo e roda no máximo uma cópia a cada X minutos.
//
// Este arquivo só tem as regras (funções puras, testadas em
// tests/coreSyncSchedule.test.ts). Quem consulta e grava no banco é
// server/utils/core-sync-scheduler.ts.
// ============================================================================

const MINUTE = 60_000

export interface CoreSyncTiming {

  /** Espera depois do primeiro aviso pendente, para juntar o lote. */
  delayMs: number

  /** Intervalo mínimo entre o início de duas cópias. */
  minIntervalMs: number

  /** Depois deste tempo, uma cópia "em andamento" é considerada travada (o processo caiu). */
  leaseMs: number
}

export const DEFAULT_CORE_SYNC_TIMING: CoreSyncTiming = {
  delayMs: 5 * MINUTE,
  minIntervalMs: 15 * MINUTE,
  leaseMs: 10 * MINUTE,
}

function minutes(value: unknown, fallback: number, min: number) {
  const parsed = Number(value)
  if (value === undefined || value === null || value === '' || !Number.isFinite(parsed))
    return fallback

  return Math.max(min, parsed) * MINUTE
}

/** Lê os tempos das variáveis CORE_SYNC_DELAY_MINUTES / CORE_SYNC_MIN_INTERVAL_MINUTES. */
export function coreSyncTimingFrom(env: { delayMinutes?: unknown; minIntervalMinutes?: unknown }): CoreSyncTiming {
  return {
    delayMs: minutes(env.delayMinutes, DEFAULT_CORE_SYNC_TIMING.delayMs, 0),
    minIntervalMs: minutes(env.minIntervalMinutes, DEFAULT_CORE_SYNC_TIMING.minIntervalMs, 1),
    leaseMs: DEFAULT_CORE_SYNC_TIMING.leaseMs,
  }
}

export interface CoreSyncState {
  lastStartedAt: string | null
  lastCompletedAt: string | null
}

export type CoreSyncDecision =
  | { run: true }
  | { run: false; reason: 'running' | 'idle' | 'collecting' | 'too_soon'; retryAt?: number }

function time(value: string | null | undefined) {
  if (!value)
    return null
  const parsed = Date.parse(value)

  return Number.isFinite(parsed) ? parsed : null
}

/** Há uma cópia em andamento (começou, não terminou e ainda está dentro do prazo)? */
export function isCoreSyncRunning(state: CoreSyncState, now: number, timing: CoreSyncTiming = DEFAULT_CORE_SYNC_TIMING) {
  const started = time(state.lastStartedAt)
  if (started === null)
    return false
  const completed = time(state.lastCompletedAt)
  const unfinished = completed === null || completed < started

  return unfinished && now - started < timing.leaseMs
}

/**
 * Decide se uma cópia completa deve rodar agora.
 * - `force`: pedido manual; respeita só a trava (nunca duas ao mesmo tempo).
 * - Sem aviso pendente: não roda.
 * - O aviso pendente mais antigo ainda é recente: espera o lote terminar de chegar.
 * - A última cópia começou há menos de `minIntervalMs`: espera.
 */
export function decideCoreSync(input: {
  now: number
  state: CoreSyncState
  oldestPendingAt: string | null
  force?: boolean
  timing?: CoreSyncTiming
}): CoreSyncDecision {
  const timing = input.timing ?? DEFAULT_CORE_SYNC_TIMING
  const { now, state } = input

  if (isCoreSyncRunning(state, now, timing))
    return { run: false, reason: 'running' }
  if (input.force)
    return { run: true }

  const oldest = time(input.oldestPendingAt)
  if (oldest === null)
    return { run: false, reason: 'idle' }
  if (now - oldest < timing.delayMs)
    return { run: false, reason: 'collecting', retryAt: oldest + timing.delayMs }

  const started = time(state.lastStartedAt)
  if (started !== null && now - started < timing.minIntervalMs)
    return { run: false, reason: 'too_soon', retryAt: started + timing.minIntervalMs }

  return { run: true }
}

// ----------------------------------------------------------------------------
// Busca só do que mudou (leads e empreendimentos)
//
// O finance-export do Core aceita { resource, offset } e, quando suportar,
// { since } (ISO-8601): só linhas com updated_at >= since. Enquanto o Core
// ignorar o campo, ele devolve tudo e nada muda aqui (o upsert é idempotente).
// Uma vez por dia a cópia é completa, para corrigir qualquer diferença.
// ----------------------------------------------------------------------------

export interface IncrementalCursor {

  /** Início da última cópia completa deste recurso que terminou com sucesso. */
  last_full_at?: string | null

  /** Início da última cópia (completa ou parcial) que terminou com sucesso. */
  synced_from?: string | null
}

export const FULL_REFRESH_MS = 24 * 60 * MINUTE

/** Folga para relógios diferentes e linhas gravadas durante a cópia anterior. */
export const SINCE_OVERLAP_MS = 10 * MINUTE

/** Devolve o `since` a pedir ao Core, ou `null` quando a cópia deve ser completa. */
export function incrementalSince(cursor: IncrementalCursor | null | undefined, now: number, force = false): string | null {
  if (force)
    return null
  const lastFull = time(cursor?.last_full_at)
  const syncedFrom = time(cursor?.synced_from)
  if (lastFull === null || syncedFrom === null || now - lastFull >= FULL_REFRESH_MS)
    return null

  return new Date(Math.min(syncedFrom, now) - SINCE_OVERLAP_MS).toISOString()
}

/** Cursor a gravar depois de uma cópia que terminou com sucesso. */
export function nextIncrementalCursor(previous: IncrementalCursor | null | undefined, startedAt: string, since: string | null): IncrementalCursor {
  return {
    ...(previous ?? {}),
    last_full_at: since === null ? startedAt : previous?.last_full_at ?? null,
    synced_from: startedAt,
  }
}
