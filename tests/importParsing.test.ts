import assert from 'node:assert/strict'
import {
  buildImportRows,
  parseCSV,
  parseImportDate,
  parseImportNumber,
  validateImportRow,
} from '../utils/importParsing'
import type { ImportFieldDef } from '../utils/importParsing'

// ---- valores -----------------------------------------------------------------
assert.equal(parseImportNumber('1234.56'), 1234.56, 'ponto decimal não vira 123456')
assert.equal(parseImportNumber('1.234,56'), 1234.56, 'formato brasileiro')
assert.equal(parseImportNumber('1234,56'), 1234.56, 'vírgula decimal')
assert.equal(parseImportNumber('R$ 2.500,00'), 2500, 'com símbolo')
assert.equal(parseImportNumber('1.234'), 1234, 'ponto com 3 dígitos é milhar')
assert.equal(parseImportNumber('1.234.567'), 1234567, 'vários milhares')
assert.equal(parseImportNumber('12.5'), 12.5, 'uma casa decimal')
assert.equal(parseImportNumber(''), null, 'vazio')
assert.equal(parseImportNumber('abc'), null, 'texto')

// ---- datas -------------------------------------------------------------------
assert.equal(parseImportDate('05/03/2026'), '2026-03-05', 'dd/mm/aaaa é dia/mês')
assert.equal(parseImportDate('25/03/2026'), '2026-03-25', 'dia acima de 12')
assert.equal(parseImportDate('5/3/26'), '2026-03-05', 'dd/mm/aa')
assert.equal(parseImportDate('05-03-2026'), '2026-03-05', 'dd-mm-aaaa')
assert.equal(parseImportDate('2026-03-05'), '2026-03-05', 'ISO sem mudar de dia')
assert.equal(parseImportDate('2026-03-05T00:00:00'), '2026-03-05', 'ISO com hora')
assert.equal(parseImportDate('05/03/2026 10:30'), '2026-03-05', 'data com hora')
assert.equal(parseImportDate('29/02/2028'), '2028-02-29', 'bissexto')
assert.equal(parseImportDate('29/02/2026'), null, '29/02 em ano comum')
assert.equal(parseImportDate('31/04/2026'), null, 'abril tem 30 dias')
assert.equal(parseImportDate('12/13/2026'), null, 'mês 13')
assert.equal(parseImportDate('2026-02-30'), null, 'ISO inexistente')
assert.equal(parseImportDate('ontem'), null, 'texto')
assert.equal(parseImportDate(''), null, 'vazio')

// ---- validação de linha ------------------------------------------------------
const fields: ImportFieldDef[] = [
  { value: 'description', title: 'Descrição', required: true },
  { value: 'amount', title: 'Valor', required: true, type: 'number' },
  { value: 'dueDate', title: 'Vencimento', required: true, type: 'date' },
  { value: 'doc', title: 'Documento', type: 'document' },
]

assert.deepEqual(validateImportRow({ description: 'Aluguel', amount: '1.500,00', dueDate: '10/01/2027' }, fields), [], 'linha válida')
assert.equal(validateImportRow({ description: '', amount: '10', dueDate: '10/01/2027' }, fields).length, 1, 'descrição obrigatória')
assert.equal(validateImportRow({ description: 'X', amount: '0', dueDate: '10/01/2027' }, fields).length, 1, 'valor zero')
assert.equal(validateImportRow({ description: 'X', amount: '10', dueDate: '31/02/2027' }, fields).length, 1, 'data inexistente')
assert.equal(validateImportRow({ description: 'X', amount: '10', dueDate: '10/01/2027', doc: '123' }, fields).length, 1, 'documento inválido')

// ---- CSV + número da linha ---------------------------------------------------
const csv = '\uFEFFDescrição;Valor;Vencimento\r\nAluguel;1.500,00;10/01/2027\r\n\r\n"Conta; com ponto e vírgula";abc;10/01/2027\r\nLuz;"200,10";31/04/2027'
const parsed = parseCSV(csv)

assert.deepEqual(parsed.headers, ['Descrição', 'Valor', 'Vencimento'], 'cabeçalho sem BOM')
assert.deepEqual(parsed.records.map(r => r.line), [2, 4, 5], 'linhas do arquivo, pulando a vazia')
assert.equal(parsed.records[1].cells[0], 'Conta; com ponto e vírgula', 'aspas protegem o separador')

const rows = buildImportRows(parsed.records, [
  { index: 0, field: 'description' },
  { index: 1, field: 'amount' },
  { index: 2, field: 'dueDate' },
], fields)

assert.deepEqual(rows.map(r => r.errors.length), [0, 1, 1], 'erros por linha')
assert.equal(rows[2].line, 5, 'erro aponta a linha 5')

console.log('importParsing.test: ok')
