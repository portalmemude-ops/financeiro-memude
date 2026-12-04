import {
  compareByUrgency,
  isPastDue,
  isReceivablePending,
  payableOutstanding,
  receivableOutstanding,
  transactionEffect,
  transactionExpense,
  transactionIncome,
} from '../utils/financeLedger'

let passed = 0
let failed = 0

function assert(name: string, condition: boolean) {
  if (condition) {
    passed++
  }
  else {
    failed++
    console.error(`  ✗ ${name}`)
  }
}

assert('título em aberto mantém o valor integral pendente', receivableOutstanding({ amount: 1000 }) === 1000)
assert('baixa parcial considera somente o saldo restante', receivableOutstanding({ amount: 1000, receivedAmount: 350 }) === 650)
assert('saldo nunca fica negativo', receivableOutstanding({ amount: 1000, receivedAmount: 1200 }) === 0)
assert('status parcial continua pendente', isReceivablePending({ status: 'partial' }))
assert('status recebido não entra na projeção', !isReceivablePending({ status: 'received' }))
assert('receita aumenta o caixa', transactionEffect({ type: 'income', amount: 500 }) === 500)
assert('despesa reduz o caixa', transactionEffect({ type: 'expense', amount: 200 }) === -200)
assert('estorno de receita reduz o caixa', transactionEffect({ type: 'income', amount: 500, isReversal: true }) === -500)
assert('estorno de despesa aumenta o caixa', transactionEffect({ type: 'expense', amount: 200, isReversal: true }) === 200)
assert('DRE reconhece somente receitas no agregador de entradas', transactionIncome({ type: 'expense', amount: 200 }) === 0)
assert('estorno reduz receitas realizadas', transactionIncome({ type: 'income', amount: 500, isReversal: true }) === -500)
assert('estorno reduz despesas realizadas', transactionExpense({ type: 'expense', amount: 200, isReversal: true }) === -200)

// 👉 Transferência entre contas: muda o saldo das contas, não o resultado.
assert('perna de saída da transferência reduz o caixa da origem', transactionEffect({ type: 'expense', amount: 300, isTransfer: true }) === -300)
assert('perna de entrada da transferência aumenta o caixa do destino', transactionEffect({ type: 'income', amount: 300, isTransfer: true }) === 300)
assert('transferência não vira receita no DRE', transactionIncome({ type: 'income', amount: 300, isTransfer: true }) === 0)
assert('transferência não vira despesa no DRE', transactionExpense({ type: 'expense', amount: 300, isTransfer: true }) === 0)
assert(
  'transferência completa é neutra no caixa total',
  transactionEffect({ type: 'expense', amount: 300, isTransfer: true })
  + transactionEffect({ type: 'income', amount: 300, isTransfer: true }) === 0,
)
assert(
  'transferência completa é neutra no resultado',
  transactionIncome({ type: 'income', amount: 300, isTransfer: true })
  - transactionExpense({ type: 'expense', amount: 300, isTransfer: true }) === 0,
)
assert('ajuste de saldo de uma perna só altera o caixa', transactionEffect({ type: 'income', amount: 54545.64, isTransfer: true }) === 54545.64)

// 👉 Aporte de sócio: entra no caixa, não é faturamento.
assert('aporte não conta como faturamento', transactionIncome({ type: 'income', amount: 5000, inResult: false }) === 0)
assert('aporte entra no caixa', transactionEffect({ type: 'income', amount: 5000, inResult: false }) === 5000)
assert('despesa fora do resultado não entra no DRE', transactionExpense({ type: 'expense', amount: 800, inResult: false }) === 0)
assert('lançamento marcado como do resultado continua contando', transactionIncome({ type: 'income', amount: 5000, inResult: true }) === 5000)
assert('lançamento antigo sem a marca continua contando', transactionIncome({ type: 'income', amount: 5000 }) === 5000)
assert('transferência ignora a marca de resultado', transactionIncome({ type: 'income', amount: 300, isTransfer: true, inResult: true }) === 0)

assert('conta a pagar parcial: resta só o que falta', payableOutstanding({ amount: 1000, paidAmount: 999.9 }) === 0.1)
assert('parcial com prazo passado é vencida', isPastDue({ status: 'partial', dueDate: '2026-01-10' }, '2026-02-01'))
assert('paga nunca é vencida', !isPastDue({ status: 'paid', dueDate: '2026-01-10' }, '2026-02-01'))
assert('vence hoje ainda não é vencida', !isPastDue({ status: 'open', dueDate: '2026-02-01' }, '2026-02-01'))

const ordered = [
  { status: 'paid', dueDate: '2026-01-01' },
  { status: 'open', dueDate: '2026-03-01' },
  { status: 'paid', dueDate: '2026-02-01' },
  { status: 'partial', dueDate: '2026-01-15' },
].sort(compareByUrgency).map(x => `${x.status}@${x.dueDate}`).join(',')

assert('pendentes primeiro (mais antigo antes), depois baixados (mais recente antes)', ordered === 'partial@2026-01-15,open@2026-03-01,paid@2026-02-01,paid@2026-01-01')

console.log(`\nFinance ledger: ${passed} passaram, ${failed} falharam.`)
if (failed > 0)
  process.exit(1)
