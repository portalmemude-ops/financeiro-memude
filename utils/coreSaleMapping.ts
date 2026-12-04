export function coreCommissionStatus(status: string): string {
  if (status === 'pago')
    return 'received'
  if (status === 'cancelado' || status === 'cancelada')
    return 'cancelled'

  return 'pending'
}

export function coreSaleBuyer(lead: { nome?: string | null; telefone?: string | null; email?: string | null } | undefined) {
  return { buyer_name: lead?.nome || null, buyer_contact: lead?.telefone || lead?.email || null }
}

// ============================================================================
// Financeiro automático das vendas do Core — regras puras, usadas pela cópia
// do servidor (server/utils/core-sale-finance.ts) e testadas em
// tests/coreSaleMapping.test.ts. A Edge Function core-sync tem uma cópia
// literal (o editor do Supabase não resolve imports fora da pasta da função).
// ============================================================================

/** Vendas com data anterior ficam só no Core (o banco também recusa). */
export const AUTO_FINANCE_FROM = '2026-10-31'

/** Só vendas a partir do corte geram contas a receber e repasses. */
export function isAutoFinanceEligible(saleDate: unknown): boolean {
  const text = String(saleDate ?? '')

  return /^\d{4}-\d{2}-\d{2}/.test(text) && text.slice(0, 10) >= AUTO_FINANCE_FROM
}

const num = (value: unknown) => Number(value ?? 0) || 0
const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100

/** Comissão bruta, imposto e líquida de uma venda do Core (2 casas). */
export function commissionValues(row: {
  valor_comissao_bruta?: unknown
  valor_imovel?: unknown
  comissao_percentual?: unknown
  valor_imposto?: unknown
  imposto_percentual?: unknown
  valor_comissao_liquida?: unknown
}) {
  const gross = round2(num(row.valor_comissao_bruta) || num(row.valor_imovel) * num(row.comissao_percentual) / 100)
  const tax = round2(num(row.valor_imposto) || gross * num(row.imposto_percentual) / 100)
  const net = round2(num(row.valor_comissao_liquida) || gross - tax)

  return { gross, tax, net }
}

export const isCancelledCoreSale = (status: unknown) =>
  ['cancelada', 'cancelado', 'canceled', 'cancelled'].includes(String(status ?? '').toLowerCase())

// ---- Torre e unidade ---------------------------------------------------------
// Fonte principal: vendas.torre e vendas.unidade do Core. Vendas antigas sem
// esses campos: lê das observações (ex.: "Torre 2 - Apto 1707").
const BLOCK_RE = /\b(torre|bloco|quadra)\s*(?:n[º°o]\.?\s*)?([a-z]|\d{1,4}[a-z]?)\b/i
const APT_RE = /\b(apartamento|apto|ap|casa|lote|sala)\.?\s*(?:n[º°o]\.?\s*)?([a-z]?\d[a-z0-9-]{0,7})\b/i
const BLOCK_LABEL: Record<string, string> = { torre: 'Torre', bloco: 'Bloco', quadra: 'Quadra' }
const APT_LABEL: Record<string, string> = { apartamento: 'Apto', apto: 'Apto', ap: 'Apto', casa: 'Casa', lote: 'Lote', sala: 'Sala' }
const BLOCK_PREFIX_RE = /^(torre|bloco|quadra)\b\.?\s*/i
const APT_PREFIX_RE = /^(apartamento|apto|ap|casa|lote|sala)\b\.?\s*/i

function formatTower(value: string | null | undefined): string | null {
  const text = value?.trim()
  if (!text)
    return null
  const prefix = text.match(BLOCK_PREFIX_RE)
  if (prefix)
    return [BLOCK_LABEL[prefix[1].toLowerCase()], text.slice(prefix[0].length).trim().toUpperCase()].filter(Boolean).join(' ')

  return `Torre ${text.toUpperCase()}`
}

function formatUnit(value: string | null | undefined): string | null {
  const text = value?.trim()
  if (!text)
    return null
  const prefix = text.match(APT_PREFIX_RE)
  if (prefix)
    return [APT_LABEL[prefix[1].toLowerCase()], text.slice(prefix[0].length).trim().toUpperCase()].filter(Boolean).join(' ')

  return `Apto ${text.toUpperCase()}`
}

export function saleParts(row: { torre?: string | null; unidade?: string | null; observacoes?: string | null }) {
  const notes = row.observacoes ?? ''
  const block = notes.match(BLOCK_RE)
  const apt = notes.match(APT_RE)

  return {
    tower: formatTower(row.torre) ?? (block ? `${BLOCK_LABEL[block[1].toLowerCase()]} ${block[2].toUpperCase()}` : null),
    unit: formatUnit(row.unidade) ?? (apt ? `${APT_LABEL[apt[1].toLowerCase()]} ${apt[2].toUpperCase()}` : null),
  }
}
