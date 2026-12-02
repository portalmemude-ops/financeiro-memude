import assert from 'node:assert/strict'
import {
  DEFAULT_CORE_SYNC_TIMING,
  FULL_REFRESH_MS,
  SINCE_OVERLAP_MS,
  coreSyncTimingFrom,
  decideCoreSync,
  incrementalSince,
  isCoreSyncRunning,
  nextIncrementalCursor,
} from '../utils/coreSyncSchedule'

const MIN = 60_000
const at = (iso: string) => Date.parse(iso)
const idle = { lastStartedAt: '2026-12-02T10:00:00.000Z', lastCompletedAt: '2026-12-02T10:00:05.000Z' }
let checks = 0

const check = (fn: () => void) => {
  fn()
  checks++
}

// Um aviso isolado não gera cópia imediata: espera o lote terminar de chegar.
check(() => assert.deepEqual(
  decideCoreSync({ now: at('2026-12-02T12:00:30Z'), state: idle, oldestPendingAt: '2026-12-02T12:00:00Z' }),
  { run: false, reason: 'collecting', retryAt: at('2026-12-02T12:05:00Z') },
))
check(() => assert.deepEqual(
  decideCoreSync({ now: at('2026-12-02T12:05:00Z'), state: idle, oldestPendingAt: '2026-12-02T12:00:00Z' }),
  { run: true },
))

// Sem aviso pendente, nada roda.
check(() => assert.deepEqual(
  decideCoreSync({ now: at('2026-12-02T12:00:00Z'), state: idle, oldestPendingAt: null }),
  { run: false, reason: 'idle' },
))

// No máximo uma cópia a cada 15 minutos.
const justRan = { lastStartedAt: '2026-12-02T12:00:00.000Z', lastCompletedAt: '2026-12-02T12:00:04.000Z' }

check(() => assert.deepEqual(
  decideCoreSync({ now: at('2026-12-02T12:10:00Z'), state: justRan, oldestPendingAt: '2026-12-02T12:01:00Z' }),
  { run: false, reason: 'too_soon', retryAt: at('2026-12-02T12:15:00Z') },
))
check(() => assert.deepEqual(
  decideCoreSync({ now: at('2026-12-02T12:15:00Z'), state: justRan, oldestPendingAt: '2026-12-02T12:01:00Z' }),
  { run: true },
))

// Trava: nunca duas cópias ao mesmo tempo, nem com pedido manual.
const running = { lastStartedAt: '2026-12-02T12:00:00.000Z', lastCompletedAt: '2026-12-02T11:00:00.000Z' }

check(() => assert.equal(isCoreSyncRunning(running, at('2026-12-02T12:02:00Z')), true))
check(() => assert.deepEqual(
  decideCoreSync({ now: at('2026-12-02T12:02:00Z'), state: running, oldestPendingAt: '2026-12-02T11:00:00Z', force: true }),
  { run: false, reason: 'running' },
))
check(() => assert.equal(isCoreSyncRunning({ lastStartedAt: '2026-12-02T12:00:00Z', lastCompletedAt: null }, at('2026-12-02T12:01:00Z')), true))
check(() => assert.equal(isCoreSyncRunning({ lastStartedAt: null, lastCompletedAt: null }, at('2026-12-02T12:01:00Z')), false))

// Uma cópia que travou (o processo caiu) libera a trava depois do prazo.
check(() => assert.equal(isCoreSyncRunning(running, at('2026-12-02T12:00:00Z') + DEFAULT_CORE_SYNC_TIMING.leaseMs), false))

// Pedido manual (botão/endpoint) roda na hora quando não há cópia em andamento.
check(() => assert.deepEqual(
  decideCoreSync({ now: at('2026-12-02T12:01:00Z'), state: justRan, oldestPendingAt: null, force: true }),
  { run: true },
))

// Pico da meia-noite: ~460 avisos entre 00:00:10 e 00:03:43 viram UMA cópia.
{
  let state = { lastStartedAt: '2026-12-01T20:00:00.000Z', lastCompletedAt: '2026-12-01T20:00:05.000Z' } as { lastStartedAt: string; lastCompletedAt: string }
  const events = Array.from({ length: 460 }, (_, index) => at('2026-12-02T00:00:10Z') + Math.round(index * (213_000 / 459)))
  const handled = new Set<number>()
  let copies = 0
  for (let now = at('2026-12-02T00:00:00Z'); now <= at('2026-12-02T01:00:00Z'); now += MIN) {
    const pending = events.filter(time => time <= now && !handled.has(time))
    const decision = decideCoreSync({ now, state, oldestPendingAt: pending.length ? new Date(Math.min(...pending)).toISOString() : null })
    if (decision.run) {
      copies++
      pending.forEach(time => handled.add(time))
      state = { lastStartedAt: new Date(now).toISOString(), lastCompletedAt: new Date(now + 5_000).toISOString() }
    }
  }
  check(() => assert.equal(copies, 1))
  check(() => assert.equal(handled.size, 460))
}

// Tempos configuráveis por variável de ambiente, com padrão e limites.
check(() => assert.deepEqual(coreSyncTimingFrom({}), DEFAULT_CORE_SYNC_TIMING))
check(() => assert.equal(coreSyncTimingFrom({ delayMinutes: '2', minIntervalMinutes: '30' }).delayMs, 2 * MIN))
check(() => assert.equal(coreSyncTimingFrom({ delayMinutes: '2', minIntervalMinutes: '30' }).minIntervalMs, 30 * MIN))
check(() => assert.equal(coreSyncTimingFrom({ minIntervalMinutes: '0' }).minIntervalMs, MIN))
check(() => assert.equal(coreSyncTimingFrom({ delayMinutes: 'abc' }).delayMs, DEFAULT_CORE_SYNC_TIMING.delayMs))

// "Desde": primeira vez, pedido manual ou mais de 24 h desde a última completa => cópia completa.
const now = at('2026-12-02T12:00:00Z')

check(() => assert.equal(incrementalSince(undefined, now), null))
check(() => assert.equal(incrementalSince({}, now), null))
check(() => assert.equal(incrementalSince({ last_full_at: '2026-12-02T01:00:00Z', synced_from: '2026-12-02T11:30:00Z' }, now, true), null))
check(() => assert.equal(incrementalSince({ last_full_at: new Date(now - FULL_REFRESH_MS).toISOString(), synced_from: '2026-12-02T11:30:00Z' }, now), null))
check(() => assert.equal(
  incrementalSince({ last_full_at: '2026-12-02T01:00:00Z', synced_from: '2026-12-02T11:30:00.000Z' }, now),
  new Date(at('2026-12-02T11:30:00Z') - SINCE_OVERLAP_MS).toISOString(),
))

// Cursor: cópia completa registra last_full_at; parcial mantém o anterior.
check(() => assert.deepEqual(
  nextIncrementalCursor({}, '2026-12-02T12:00:00.000Z', null),
  { last_full_at: '2026-12-02T12:00:00.000Z', synced_from: '2026-12-02T12:00:00.000Z' },
))
check(() => assert.deepEqual(
  nextIncrementalCursor({ last_full_at: '2026-12-02T01:00:00.000Z', synced_from: '2026-12-02T11:30:00.000Z' }, '2026-12-02T12:00:00.000Z', '2026-12-02T11:20:00.000Z'),
  { last_full_at: '2026-12-02T01:00:00.000Z', synced_from: '2026-12-02T12:00:00.000Z' },
))

console.log(`Core sync schedule: ${checks} checks passed; a burst of webhooks becomes a single copy.`)
