import assert from 'node:assert/strict'
import { commissionValues, coreCommissionStatus, coreSaleBuyer, isAutoFinanceEligible, isCancelledCoreSale, saleParts } from '../utils/coreSaleMapping'

assert.equal(coreCommissionStatus('pendente'), 'pending')
assert.equal(coreCommissionStatus('pago'), 'received')
assert.equal(coreCommissionStatus('cancelado'), 'cancelled')
assert.equal(coreCommissionStatus('cancelada'), 'cancelled')
assert.equal(coreCommissionStatus('unknown'), 'pending')
assert.deepEqual(coreSaleBuyer({ nome: 'Cliente Teste', telefone: '5585999990001' }), {
  buyer_name: 'Cliente Teste', buyer_contact: '5585999990001',
})
assert.deepEqual(coreSaleBuyer(undefined), { buyer_name: null, buyer_contact: null })
console.log('Core sale mapping: 7 checks passed; a scheduled date never implies payment.')

// ---- financeiro automático das vendas do Core ---------------------------------
assert.equal(isAutoFinanceEligible('2026-10-31'), true, 'corte inclusivo')
assert.equal(isAutoFinanceEligible('2026-10-30'), false, 'venda histórica fica no Core')
assert.equal(isAutoFinanceEligible('2026-11-15T10:00:00'), true, 'aceita data com hora')
assert.equal(isAutoFinanceEligible(null), false, 'sem data não gera financeiro')
assert.deepEqual(commissionValues({ valor_imovel: 284000, comissao_percentual: 5, imposto_percentual: 6 }), { gross: 14200, tax: 852, net: 13348 })
assert.deepEqual(commissionValues({ valor_comissao_bruta: 11860, valor_imposto: 711.6, valor_comissao_liquida: 11148.4 }), { gross: 11860, tax: 711.6, net: 11148.4 })
assert.equal(isCancelledCoreSale('Cancelada'), true)
assert.equal(isCancelledCoreSale('concluida'), false)
assert.deepEqual(saleParts({ torre: '2', unidade: '1707' }), { tower: 'Torre 2', unit: 'Apto 1707' })
assert.deepEqual(saleParts({ observacoes: 'Bloco b - apto 204' }), { tower: 'Bloco B', unit: 'Apto 204' })
console.log('coreSaleFinance: ok')
