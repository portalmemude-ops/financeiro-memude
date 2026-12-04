// ============================================================================
// Financeiro automático das vendas do Core (server/utils/core-sale-finance.ts)
// testado contra um banco falso em memória: rodar a cópia duas vezes não
// duplica nada, venda histórica não gera título e venda cancelada cancela os
// títulos em aberto. Nada toca o Supabase.
// ============================================================================
import assert from 'node:assert/strict'
import type { SupabaseClient } from '@supabase/supabase-js'
import { type CoreSaleRow, syncSaleFinance } from '../server/utils/core-sale-finance'

type Row = Record<string, any>

const tables: Record<string, Row[]> = {
  commissions: [],
  commission_installments: [],
  commission_splits: [],
  receivables: [],
  payables: [],
  chart_accounts: [{ id: 'cat-rec', company_id: 'c1', name: 'Comissões de vendas' }, { id: 'cat-pay', company_id: 'c1', name: 'Repasse de comissões' }],
  cost_centers: [{ id: 'cc', company_id: 'c1', name: 'Comercial' }],
}

let seq = 0

/** Imitação mínima do query builder do supabase-js, só com o que o módulo usa. */
function from(table: string) {
  const filters: Array<(row: Row) => boolean> = []
  let mode: 'select' | 'insert' | 'update' = 'select'
  let values: Row = {}
  let selectCols = '*'

  const builder: any = {
    select(cols = '*') {
      selectCols = cols

      return builder
    },
    insert(row: Row) {
      mode = 'insert'
      values = row

      return builder
    },
    update(row: Row) {
      mode = 'update'
      values = row

      return builder
    },
    eq(col: string, val: unknown) {
      filters.push(r => r[col] === val)

      return builder
    },
    in(col: string, vals: unknown[]) {
      filters.push(r => vals.includes(r[col]))

      return builder
    },
    lt(col: string, val: number) {
      filters.push(r => Number(r[col] ?? 0) < val)

      return builder
    },
    limit: () => builder,
    maybeSingle: () => builder.then((res: any) => ({ data: res.data?.[0] ?? null, error: null })),
    single: () => builder.then((res: any) => ({ data: Array.isArray(res.data) ? res.data[0] : res.data, error: null })),
    then(resolve: (value: any) => any) {
      const rows = tables[table]
      if (mode === 'insert') {
        const row = { id: `${table}-${++seq}`, received_amount: 0, ...values }

        rows.push(row)

        return Promise.resolve({ data: [row], error: null }).then(resolve)
      }
      const matched = rows.filter(r => filters.every(f => f(r)))
      if (mode === 'update') {
        matched.forEach(r => Object.assign(r, values))

        return Promise.resolve({ data: matched, error: null }).then(resolve)
      }

      const data = matched.map(r => selectCols.includes('commission_installments(')
        ? { ...r, commission_installments: tables.commission_installments.filter(i => i.commission_id === r.id), commission_splits: tables.commission_splits.filter(s => s.commission_id === r.id) }
        : r)

      return Promise.resolve({ data, error: null }).then(resolve)
    },
  }

  return builder
}
const client = { from } as unknown as SupabaseClient

const sale = (id: string, date: string, extra: Partial<CoreSaleRow> = {}): CoreSaleRow => ({
  id,
  lead_id: `lead-${id}`,
  empreendimento_id: 'emp',
  corretor_id: 'cor',
  valor_imovel: 300000,
  comissao_percentual: 5,
  imposto_percentual: 6,
  valor_comissao_bruta: 15000,
  valor_imposto: 900,
  valor_comissao_liquida: 14100,
  valor_corretor: 5000,
  valor_memude: 9100,
  status: 'concluida',
  data_venda: date,
  data_pagamento: '2026-12-30',
  observacoes: 'Torre 1 - Apto 101',
  ...extra,
})

const ctx = {
  companyId: 'c1',
  saleIds: new Map([['nova', 'sale-nova'], ['antiga', 'sale-antiga']]),
  employeeIds: new Map([['cor', 'emp-cor']]),
  buyerNames: new Map([['lead-nova', 'Maria Souza'], ['lead-antiga', 'João Lima']]),
  developmentNames: new Map([['emp', 'Vibe Cumbuco']]),
  brokerNames: new Map([['cor', 'Reno Alencar']]),
}

async function main() {
  tables.commissions.push({ id: 'com-nova', company_id: 'c1', source: 'memude_core', core_venda_id: 'nova' })
  tables.commissions.push({ id: 'com-antiga', company_id: 'c1', source: 'memude_core', core_venda_id: 'antiga' })

  const vendas = [sale('nova', '2026-11-20'), sale('antiga', '2026-09-10')]

  const first = await syncSaleFinance(client, vendas, ctx)

  assert.equal(first, 1, 'só a venda a partir de 31/10/2026 gera título')
  assert.equal(tables.receivables.length, 1, 'um título a receber')
  assert.equal(tables.receivables[0].amount, 14100, 'pelo valor líquido')
  assert.equal(tables.receivables[0].account, 'Conta MeMude')
  assert.equal(tables.receivables[0].description, 'Comissão líquida Vibe Cumbuco - Cliente Maria Souza')
  assert.equal(tables.payables.length, 1, 'um repasse do corretor')
  assert.equal(tables.payables[0].amount, 5000)
  assert.equal(tables.commission_splits.length, 2, 'divisão corretor + MeMude')
  assert.ok(!tables.receivables.some(r => r.sale_id === 'sale-antiga'), 'venda histórica sem título')

  const second = await syncSaleFinance(client, vendas, ctx)

  assert.equal(second, 0, 'segunda cópia não cria nada')
  assert.equal(tables.receivables.length, 1, 'sem título duplicado')
  assert.equal(tables.payables.length, 1, 'sem repasse duplicado')
  assert.equal(tables.commission_installments.length, 1, 'sem parcela duplicada')

  // Core corrigiu o valor líquido: o título em aberto acompanha.
  await syncSaleFinance(client, [sale('nova', '2026-11-20', { valor_comissao_liquida: 13900 })], ctx)
  assert.equal(tables.receivables[0].amount, 13900, 'valor atualizado enquanto em aberto')

  // Venda cancelada no Core: títulos em aberto são cancelados.
  await syncSaleFinance(client, [sale('nova', '2026-11-20', { status: 'cancelada' })], ctx)
  assert.equal(tables.receivables[0].status, 'cancelled', 'conta a receber cancelada')
  assert.equal(tables.payables[0].status, 'cancelled', 'repasse cancelado')

  console.log('coreSaleFinance (servidor): ok')
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
