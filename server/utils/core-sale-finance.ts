import type { SupabaseClient } from '@supabase/supabase-js'
import { commissionValues, isAutoFinanceEligible, isCancelledCoreSale, saleParts } from '../../utils/coreSaleMapping'

// ============================================================================
// Financeiro automático das vendas do Core, agora feito pela cópia do próprio
// servidor (a cada 15 min e no botão "Sincronizar agora"). Antes só a Edge
// Function core-sync criava estes títulos, então uma venda nova copiada pela
// cópia automática ficava sem conta a receber até alguém clicar no botão.
//
// Mesma regra da função (porte fiel): para vendas a partir de 31/10/2026 cria
//  - parcela da comissão (valor LÍQUIDO + data prevista de pagamento)
//  - título em Contas a Receber pelo valor líquido (é o que entra no caixa)
//  - divisão corretor / MeMude e a conta a pagar do repasse do corretor
// e, nas cópias seguintes, só atualiza valores e datas enquanto os títulos
// estiverem em aberto. Venda histórica nunca gera título (o banco recusa).
// ============================================================================

const FINANCE_ACCOUNT = 'Conta MeMude'

export interface CoreSaleRow {
  id: string
  lead_id: string
  empreendimento_id: string
  corretor_id: string | null
  valor_imovel: number
  comissao_percentual: number
  imposto_percentual?: number | null
  valor_comissao_bruta: number | null
  valor_imposto: number | null
  valor_comissao_liquida: number | null
  valor_corretor: number | null
  valor_memude: number | null
  status: string
  data_venda: string
  data_pagamento: string | null
  observacoes: string | null
  torre?: string | null
  unidade?: string | null
}

export interface SaleFinanceContext {
  companyId: string
  saleIds: Map<string, string>
  employeeIds: Map<string, string>
  buyerNames: Map<string, string | null>
  developmentNames: Map<string, string>
  brokerNames: Map<string, string>
}

const num = (value: unknown) => Number(value ?? 0) || 0
const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100
const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const pct = (value: unknown) => `${num(value).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`
const fmtDate = (value: string | null | undefined) => value ? value.slice(0, 10).split('-').reverse().join('/') : '—'

async function must<T>(label: string, promise: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await promise
  if (error)
    throw new Error(`${label}: ${error.message}`)

  return data
}

/** Resumo gravado nas observações (o mesmo texto que a Edge Function grava). */
export function commissionSummary(row: CoreSaleRow, brokerName: string) {
  const { gross, tax, net } = commissionValues(row)
  const { tower, unit } = saleParts(row)
  const dueDate = row.data_pagamento || row.data_venda

  return [
    `VGV ${brl(num(row.valor_imovel))}`,
    [tower, unit].filter(Boolean).join(' · ') || null,
    `Comissão bruta ${pct(row.comissao_percentual)} = ${brl(gross)}`,
    `Imposto ${pct(row.imposto_percentual)} = ${brl(tax)}`,
    `Comissão líquida ${brl(net)}`,
    `Corretor (${brokerName}) ${brl(round2(num(row.valor_corretor)))}`,
    `MeMude ${brl(round2(num(row.valor_memude)))}`,
    `Data da venda ${fmtDate(row.data_venda)}`,
    `Previsão de pagamento ${fmtDate(dueDate)}`,
  ].filter(Boolean).join(' · ')
}

export async function syncSaleFinance(client: SupabaseClient, vendas: CoreSaleRow[], ctx: SaleFinanceContext) {
  const db = client as any

  const lookupId = async (table: string, name: string) => {
    const { data } = await db.from(table).select('id').eq('company_id', ctx.companyId).eq('name', name).limit(1).maybeSingle()

    return (data?.id as string | undefined) ?? null
  }

  const commissionRows = await must<any[]>('commissions', db.from('commissions')
    .select('id, core_venda_id, commission_installments(id, status, receivable_id), commission_splits(id, beneficiary_type, payable_id)')
    .eq('company_id', ctx.companyId).eq('source', 'memude_core'))

  const commissions = new Map((commissionRows ?? []).map(row => [row.core_venda_id, row]))

  const [receivableCategory, payableCategory, costCenter] = await Promise.all([
    lookupId('chart_accounts', 'Comissões de vendas'),
    lookupId('chart_accounts', 'Repasse de comissões'),
    lookupId('cost_centers', 'Comercial'),
  ])

  const updateReceivableIfOpen = async (id: string | null, values: Record<string, unknown>, cancelled: boolean) => {
    if (!id)
      return
    const query = db.from('receivables').update({ ...values, updated_at: new Date().toISOString() }).eq('id', id)
    if (cancelled)
      await must('receivables cancel', query.in('status', ['open', 'overdue']))
    else
      await must('receivables update', query.in('status', ['open', 'overdue', 'partial']).lt('received_amount', num(values.amount)))
  }

  const updatePayableIfOpen = async (id: string | null, values: Record<string, unknown>) => {
    if (id)
      await must('payables update', db.from('payables').update({ ...values, updated_at: new Date().toISOString() }).eq('id', id).eq('status', 'open'))
  }

  let created = 0
  for (const row of vendas) {
    const commission = commissions.get(row.id)
    if (!commission || !isAutoFinanceEligible(row.data_venda))
      continue

    const cancelled = isCancelledCoreSale(row.status)
    const { net } = commissionValues(row)
    const brokerValue = round2(num(row.valor_corretor))
    const memudeValue = round2(num(row.valor_memude))
    const dueDate = row.data_pagamento || row.data_venda
    if (!dueDate || net <= 0)
      continue

    const saleId = ctx.saleIds.get(row.id) ?? null
    const brokerId = row.corretor_id ? ctx.employeeIds.get(row.corretor_id) ?? null : null
    const brokerName = row.corretor_id ? ctx.brokerNames.get(row.corretor_id) ?? 'corretor' : 'corretor'
    const development = ctx.developmentNames.get(row.empreendimento_id) ?? 'Empreendimento'
    const buyer = ctx.buyerNames.get(row.lead_id) ?? 'não informado'
    const summary = commissionSummary(row, brokerName)
    const description = `Comissão líquida ${development} - Cliente ${buyer}`

    await must('commissions notes', db.from('commissions').update({ notes: summary }).eq('id', commission.id))

    // Parcela + Contas a Receber
    let installment = (commission.commission_installments ?? [])[0]
    if (!installment && !cancelled) {
      installment = await must<any>('commission_installments', db.from('commission_installments').insert({
        commission_id: commission.id,
        installment_number: 1,
        amount: net,
        expected_date: dueDate,
        status: 'pending',
      }).select('id, status, receivable_id').single())

      const receivable = await must<any>('receivables', db.from('receivables').insert({
        company_id: ctx.companyId,
        sale_id: saleId,
        commission_installment_id: installment.id,
        description,
        amount: net,
        due_date: dueDate,
        competence_date: row.data_venda,
        category_id: receivableCategory,
        cost_center_id: costCenter,
        invoice_rule: 'none',
        recurrence: 'once',
        status: 'open',
        account: FINANCE_ACCOUNT,
        notes: summary,
      }).select('id').single())

      await must('commission_installments link', db.from('commission_installments').update({ receivable_id: receivable.id }).eq('id', installment.id))
      created++
    }
    else if (installment) {
      if (installment.status === 'pending') {
        await must('commission_installments update', db.from('commission_installments')
          .update(cancelled ? { status: 'cancelled' } : { amount: net, expected_date: dueDate }).eq('id', installment.id))
      }
      await updateReceivableIfOpen(installment.receivable_id,
        cancelled
          ? { status: 'cancelled' }
          : { amount: net, due_date: dueDate, competence_date: row.data_venda, description, notes: summary },
        cancelled)
    }

    // Divisão corretor / MeMude + Contas a Pagar do corretor
    const splits = commission.commission_splits ?? []
    const share = (value: number) => net > 0 ? round2(value / net * 100) : null
    const brokerSplit = splits.find((split: any) => split.beneficiary_type === 'broker')
    if (brokerValue > 0) {
      if (!brokerSplit && !cancelled) {
        const payable = await must<any>('payables', db.from('payables').insert({
          company_id: ctx.companyId,
          employee_id: brokerId,
          description: `Comissão corretor ${brokerName} - ${development} - Cliente ${buyer}`,
          amount: brokerValue,
          due_date: dueDate,
          competence_date: row.data_venda,
          category_id: payableCategory,
          cost_center_id: costCenter,
          recurrence: 'once',
          status: 'open',
          account: FINANCE_ACCOUNT,
          notes: summary,
        }).select('id').single())

        await must('commission_splits broker', db.from('commission_splits').insert({
          commission_id: commission.id,
          beneficiary_type: 'broker',
          beneficiary_id: brokerId,
          percentage: share(brokerValue),
          amount: brokerValue,
          payable_id: payable.id,
          status: 'pending',
        }))
      }
      else if (brokerSplit) {
        await must('commission_splits broker update', db.from('commission_splits')
          .update({ beneficiary_id: brokerId, percentage: share(brokerValue), amount: brokerValue }).eq('id', brokerSplit.id).eq('status', 'pending'))
        await updatePayableIfOpen(brokerSplit.payable_id,
          cancelled ? { status: 'cancelled' } : { amount: brokerValue, due_date: dueDate, competence_date: row.data_venda, employee_id: brokerId, notes: summary })
      }
    }

    const memudeSplit = splits.find((split: any) => split.beneficiary_type === 'brokerage')
    if (memudeValue > 0) {
      if (!memudeSplit && !cancelled) {
        await must('commission_splits brokerage', db.from('commission_splits').insert({
          commission_id: commission.id,
          beneficiary_type: 'brokerage',
          percentage: share(memudeValue),
          amount: memudeValue,
          status: 'pending',
        }))
      }
      else if (memudeSplit) {
        await must('commission_splits brokerage update', db.from('commission_splits')
          .update({ percentage: share(memudeValue), amount: memudeValue }).eq('id', memudeSplit.id).eq('status', 'pending'))
      }
    }
  }

  return created
}
