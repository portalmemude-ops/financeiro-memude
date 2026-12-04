import { remainingMoney } from './money'
import { todayISO } from './format'
import type { Payable, Receivable, Transaction } from '@/types/finance'

export function receivableOutstanding(receivable: Pick<Receivable, 'amount' | 'receivedAmount'>): number {
  return remainingMoney(receivable.amount, receivable.receivedAmount)
}

export function isReceivablePending(receivable: Pick<Receivable, 'status'>): boolean {
  return ['open', 'partial', 'overdue'].includes(receivable.status)
}

export function transactionEffect(transaction: Pick<Transaction, 'type' | 'amount' | 'isReversal' | 'isTransfer' | 'inResult'>): number {
  const direction = transaction.type === 'income' ? 1 : -1

  return Number(transaction.amount) * direction * (transaction.isReversal ? -1 : 1)
}

/**
 * Nem todo dinheiro que entra é faturamento. Aporte de sócio é capital, e
 * transferência entre contas é o mesmo dinheiro mudando de lugar: os dois
 * movimentam o caixa mas ficam fora do faturamento, do DRE, do realizado do
 * mês, do balancete e dos centros de custo.
 *
 * O banco resolve isso em `in_result` (a partir da conta do plano e da marca de
 * transferência), então aqui basta respeitar a marca. Lançamentos antigos, sem
 * o campo preenchido, contam no resultado — que era o comportamento anterior.
 */
export function countsInResult(transaction: Pick<Transaction, 'inResult' | 'isTransfer'>): boolean {
  if (transaction.isTransfer)
    return false

  return transaction.inResult !== false
}

export function transactionIncome(transaction: Pick<Transaction, 'type' | 'amount' | 'isReversal' | 'isTransfer' | 'inResult'>): number {
  if (transaction.type !== 'income' || !countsInResult(transaction))
    return 0

  return Number(transaction.amount) * (transaction.isReversal ? -1 : 1)
}

export function transactionExpense(transaction: Pick<Transaction, 'type' | 'amount' | 'isReversal' | 'isTransfer' | 'inResult'>): number {
  if (transaction.type !== 'expense' || !countsInResult(transaction))
    return 0

  return Number(transaction.amount) * (transaction.isReversal ? -1 : 1)
}

/** Quanto ainda falta pagar de uma conta (nunca negativo, em centavos exatos). */
export function payableOutstanding(payable: Pick<Payable, 'amount' | 'paidAmount'>): number {
  return remainingMoney(payable.amount, payable.paidAmount)
}

/** Conta a pagar que ainda exige dinheiro: em aberto, vencida ou paga em parte. */
export function isPayablePending(payable: Pick<Payable, 'status'>): boolean {
  return ['open', 'partial', 'overdue'].includes(payable.status)
}

/**
 * Vencida = ainda pendente e com vencimento antes de hoje. Vale também para
 * conta paga em parte, que antes nunca aparecia como vencida.
 */
export function isPastDue(item: { status: string; dueDate: string }, today = todayISO()): boolean {
  return ['open', 'partial', 'overdue'].includes(item.status) && item.dueDate.slice(0, 10) < today
}

/**
 * Ordem da lista do dia a dia: primeiro o que ainda exige ação (vencidos e
 * próximos vencimentos, do mais antigo ao mais novo), depois o que já foi
 * baixado ou cancelado, do mais recente ao mais antigo.
 */
export function compareByUrgency(a: { status: string; dueDate: string }, b: { status: string; dueDate: string }): number {
  const pending = (item: { status: string }) => ['open', 'partial', 'overdue'].includes(item.status)
  const pa = pending(a)
  const pb = pending(b)
  if (pa !== pb)
    return pa ? -1 : 1

  return pa ? a.dueDate.localeCompare(b.dueDate) : b.dueDate.localeCompare(a.dueDate)
}
