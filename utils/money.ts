// ============================================================================
// Dinheiro em centavos. Somar R$ 0,10 + R$ 0,20 em ponto flutuante dá
// 0,30000000000000004; em centavos inteiros dá 30. Todo cálculo de saldo,
// parcela ou restante passa por aqui antes de ir para a tela ou para o banco.
// ============================================================================

/** Converte reais em centavos inteiros (arredondamento comercial, meio para cima). */
export function toCents(value: number | string | null | undefined): number {
  const n = Number(value ?? 0)
  if (!Number.isFinite(n))
    return 0

  return Math.round((Math.abs(n) * 100) + 1e-6) * Math.sign(n)
}

/** Centavos inteiros → reais. */
export const fromCents = (cents: number): number => cents / 100

/** Arredonda para 2 casas sem o erro de ponto flutuante (1.005 → 1.01). */
export const roundMoney = (value: number | string | null | undefined): number => fromCents(toCents(value))

/** Soma exata de valores monetários. */
export function sumMoney(values: Iterable<number | string | null | undefined>): number {
  let cents = 0
  for (const value of values)
    cents += toCents(value)

  return fromCents(cents)
}

/** a − b sem resíduo de ponto flutuante. */
export const subtractMoney = (a: number | string | null | undefined, b: number | string | null | undefined): number =>
  fromCents(toCents(a) - toCents(b))

/** Restante de um título: valor − já baixado, nunca negativo. */
export const remainingMoney = (amount: number | string | null | undefined, settled: number | string | null | undefined): number =>
  Math.max(0, subtractMoney(amount, settled))

/**
 * Divide um total em N parcelas que somam exatamente o total. Os centavos que
 * sobram vão para as primeiras parcelas: R$ 100,00 em 3 → 33,34 + 33,33 + 33,33.
 */
export function splitInstallments(total: number, count: number): number[] {
  const parts = Math.max(1, Math.floor(count))
  const cents = toCents(total)
  const base = Math.trunc(cents / parts)
  let remainder = cents - (base * parts)

  return Array.from({ length: parts }, () => {
    const extra = remainder > 0 ? 1 : remainder < 0 ? -1 : 0

    remainder -= extra

    return fromCents(base + extra)
  })
}

/**
 * Lê um valor digitado em formato brasileiro ou americano:
 * "1.234,56" → 1234.56, "1234,5" → 1234.5, "1234.56" → 1234.56, "R$ 10" → 10.
 * Devolve null quando não há número.
 */
export function parseMoneyInput(raw: string | number | null | undefined): number | null {
  if (typeof raw === 'number')
    return Number.isFinite(raw) ? roundMoney(raw) : null
  if (raw == null)
    return null

  let text = String(raw).replace(/[^\d,.-]/g, '')
  if (!/\d/.test(text))
    return null

  const lastComma = text.lastIndexOf(',')
  const lastDot = text.lastIndexOf('.')
  if (lastComma > lastDot)
    text = text.replace(/\./g, '').replace(',', '.')
  else if (lastDot > lastComma && lastComma >= 0)
    text = text.replace(/,/g, '')
  else if (lastDot >= 0 && text.split('.').length > 2)
    text = text.replace(/\./g, '')

  const n = Number(text)

  return Number.isFinite(n) ? roundMoney(n) : null
}
