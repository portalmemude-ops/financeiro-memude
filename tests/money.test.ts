import assert from 'node:assert/strict'
import {
  parseMoneyInput,
  remainingMoney,
  roundMoney,
  splitInstallments,
  subtractMoney,
  sumMoney,
  toCents,
} from '../utils/money'
import { buildInstallmentPlan } from '../utils/installments'
import { addDaysISO, addMonthsISO, localDateISO, localDateTimeInput, localInputToISO } from '../utils/dates'

// ---- dinheiro --------------------------------------------------------------
assert.equal(sumMoney([0.1, 0.2]), 0.3, '0,10 + 0,20 = 0,30 exatos')
assert.equal(sumMoney([1234.56, 0.01, -0.57]), 1234, 'soma com estorno fecha nos centavos')
assert.equal(roundMoney(1.005), 1.01, 'meio centavo arredonda para cima')
assert.equal(roundMoney(-1.005), -1.01, 'negativo arredonda simétrico')
assert.equal(toCents('12,5' as unknown as number), 0, 'texto com vírgula não é número cru')
assert.equal(subtractMoney(1000, 999.99), 0.01, 'subtração sem resíduo')
assert.equal(remainingMoney(1000, 1200), 0, 'restante nunca negativo')
assert.equal(remainingMoney(300.3, 100.1), 200.2, 'restante exato')

assert.deepEqual(splitInstallments(100, 3), [33.34, 33.33, 33.33], 'parcelas somam o total')
assert.equal(sumMoney(splitInstallments(1999.99, 7)), 1999.99, 'parcelas fecham o total')
assert.deepEqual(splitInstallments(50, 1), [50], 'uma parcela = total')
assert.deepEqual(splitInstallments(10, 0), [10], 'zero parcelas vira uma')

assert.equal(parseMoneyInput('1.234,56'), 1234.56, 'formato brasileiro')
assert.equal(parseMoneyInput('R$ 1.234,5'), 1234.5, 'com símbolo')
assert.equal(parseMoneyInput('1234.56'), 1234.56, 'formato americano')
assert.equal(parseMoneyInput('1,234.56'), 1234.56, 'milhar americano')
assert.equal(parseMoneyInput('1.234.567'), 1234567, 'só milhar com pontos')
assert.equal(parseMoneyInput(''), null, 'vazio')
assert.equal(parseMoneyInput('abc'), null, 'sem número')

// ---- datas -------------------------------------------------------------------
assert.equal(addMonthsISO('2026-01-31', 1), '2026-02-28', '31/01 + 1 mês = 28/02')
assert.equal(addMonthsISO('2028-01-31', 1), '2028-02-29', 'ano bissexto')
assert.equal(addMonthsISO('2026-01-31', 2, 31), '2026-03-31', 'série mantém o dia 31')
assert.equal(addMonthsISO('2026-11-15', 3), '2027-02-15', 'vira o ano')
assert.equal(addMonthsISO('2026-03-10', -3), '2025-12-10', 'meses negativos')
assert.equal(addDaysISO('2026-12-31', 1), '2027-01-01', 'soma de dias vira o ano')

const evening = new Date(2026, 11, 3, 22, 15)

assert.equal(localDateISO(evening), '2026-12-03', '22h continua sendo o mesmo dia local')
assert.equal(localDateTimeInput(evening), '2026-12-03T22:15', 'campo data/hora usa a hora local')
assert.equal(new Date(localInputToISO('2026-12-03T22:15')).getTime(), evening.getTime(), 'ida e volta do campo')
assert.equal(localDateISO(new Date(localInputToISO('2026-12-03'))), '2026-12-03', 'data pura vira meio-dia local')

console.log('money.test: ok')

// ---- parcelamento ------------------------------------------------------------
const plan = buildInstallmentPlan({ description: 'Notebook', amount: 3000, dueDate: '2026-01-31' }, 3)

assert.deepEqual(plan.map(p => p.amount), [1000, 1000, 1000], 'total dividido em 3')
assert.deepEqual(plan.map(p => p.dueDate), ['2026-01-31', '2026-02-28', '2026-03-31'], 'vencimentos sem pular mês')
assert.equal(plan[1].description, 'Notebook (2/3)', 'descrição numerada')

const each = buildInstallmentPlan({ description: 'Aluguel', amount: 1500, dueDate: '2026-05-10' }, 2, 'each')

assert.deepEqual(each.map(p => p.amount), [1500, 1500], 'valor por parcela repetido')

const odd = buildInstallmentPlan({ amount: 100, dueDate: '2026-05-10' }, 3)

assert.deepEqual(odd.map(p => p.amount), [33.34, 33.33, 33.33], 'centavos fecham')

const custom = buildInstallmentPlan({ amount: 300, dueDate: '2026-05-10' }, 3, 'total', { 2: '2026-06-25', 3: '' })

assert.deepEqual(custom.map(p => p.dueDate), ['2026-05-10', '2026-06-25', '2026-07-10'], 'vencimento editado só na parcela escolhida')

console.log('installments: ok')
