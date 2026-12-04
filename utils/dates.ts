// ============================================================================
// Datas no fuso da empresa (Fortaleza, UTC−3, sem horário de verão).
//
// `new Date().toISOString()` devolve a hora de Londres: às 21h em Fortaleza já
// é o dia seguinte. Campos de data/hora da tela usam sempre a hora LOCAL, e o
// banco converte para a data de Fortaleza nas funções de baixa.
// ============================================================================

export const BUSINESS_TIME_ZONE = 'America/Fortaleza'

const pad = (n: number) => String(n).padStart(2, '0')

/** Data local (yyyy-mm-dd) de um instante. */
export function localDateISO(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Valor para `<input type="datetime-local">` (yyyy-mm-ddThh:mm) na hora local. */
export function localDateTimeInput(date: Date = new Date()): string {
  return `${localDateISO(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/**
 * Converte o valor de um campo de data ("2026-12-03") ou data/hora local
 * ("2026-12-03T14:30") num instante ISO completo. Data sem hora vira meio-dia
 * local, longe da virada do dia em qualquer fuso brasileiro.
 */
export function localInputToISO(value: string): string {
  const text = value.trim()
  const withTime = text.length <= 10 ? `${text}T12:00` : text
  const date = new Date(withTime)

  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString()
}

const daysInMonth = (year: number, monthIndex: number) => new Date(year, monthIndex + 1, 0).getDate()

/**
 * Soma meses a uma data yyyy-mm-dd sem "pular" mês: 31/01 + 1 mês = 28/02 (ou
 * 29/02), e não 03/03 como faz `Date.setMonth`. Mantém o dia original quando
 * cabe no mês de destino (`anchorDay`), para séries como 31/01 → 28/02 → 31/03.
 */
export function addMonthsISO(iso: string, months: number, anchorDay?: number): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  const day = anchorDay ?? d
  const total = (y * 12) + (m - 1) + months
  const year = Math.floor(total / 12)
  const monthIndex = total - (year * 12)

  return `${year}-${pad(monthIndex + 1)}-${pad(Math.min(day, daysInMonth(year, monthIndex)))}`
}

/** Soma dias a uma data yyyy-mm-dd. */
export function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)

  return localDateISO(new Date(y, m - 1, d + days))
}
