import { addMonthsISO, localDateISO } from './dates'
import { splitInstallments } from './money'

export interface InstallmentPlanItem {
  description: string
  amount: number
  dueDate: string
  installmentNumber: number
  totalInstallments: number
}

/**
 * Plano de parcelas mensais. Com `amountMode = 'total'` o valor informado é o
 * total da compra e é dividido em parcelas que fecham nos centavos; com 'each'
 * cada parcela recebe o valor informado. O vencimento mantém o dia original
 * (31/01 → 28/02 → 31/03), sem pular mês. `dueDateOverrides` troca o
 * vencimento de parcelas específicas (chave = número da parcela, 1 em diante);
 * as demais seguem o cálculo automático.
 */
export function buildInstallmentPlan(
  base: { description?: string; amount?: number | string; dueDate?: string },
  count: number,
  amountMode: 'total' | 'each' = 'total',
  dueDateOverrides: Record<number, string | undefined> = {},
  today: string = localDateISO(),
): InstallmentPlanItem[] {
  const total = Math.max(1, Math.floor(count))
  const firstDue = (base.dueDate || today).slice(0, 10)
  const anchorDay = Number(firstDue.slice(8, 10))

  const amounts = amountMode === 'total'
    ? splitInstallments(Number(base.amount ?? 0), total)
    : Array.from({ length: total }, () => Number(base.amount ?? 0))

  const description = (base.description || 'Parcela').replace(/\s*\(\d+\/\d+\)\s*$/, '')

  return amounts.map((amount, index) => ({
    description: `${description} (${index + 1}/${total})`,
    amount,
    dueDate: dueDateOverrides[index + 1]?.slice(0, 10) || addMonthsISO(firstDue, index, anchorDay),
    installmentNumber: index + 1,
    totalInstallments: total,
  }))
}
