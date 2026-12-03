// ============================================================================
// Leitura de planilhas CSV para o Importador. Tudo aqui é função pura (sem
// Vue, sem banco) para ser testado: valores e datas brasileiros entram no
// formato do banco sem mudar de dia e sem multiplicar por 100.
// ============================================================================

import { parseMoneyInput } from './money'
import { documentRule, isValidCPF } from './validators'

export type ImportFieldType = 'text' | 'number' | 'date' | 'document' | 'cpf'

export interface ImportFieldDef {
  value: string
  title: string
  required?: boolean
  type?: ImportFieldType
}

export interface ImportRecord {

  /** Linha do arquivo onde o registro começa (o cabeçalho é a linha 1). */
  line: number
  cells: string[]
}

export interface ImportRow {
  line: number
  data: Record<string, string>
  errors: string[]
}

export interface ImportColumnMap {
  index: number
  field: string
}

/**
 * Valor de uma célula: "1.234,56", "1234,56", "1234.56" e "R$ 10" viram
 * número. Ponto único seguido de exatamente 3 dígitos ("1.234") é milhar,
 * como o Excel brasileiro exporta, e não R$ 1,23. Devolve null se não há número.
 */
export function parseImportNumber(raw: string | null | undefined): number | null {
  const text = String(raw ?? '').trim()
  if (!text)
    return null
  if (/^-?(?:R\$\s*)?\d{1,3}\.\d{3}$/.test(text))
    return parseMoneyInput(text.replace('.', ''))

  return parseMoneyInput(text)
}

const pad = (n: number) => String(n).padStart(2, '0')
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

function toISO(year: number, month: number, day: number): string | null {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1)
    return null
  const max = month === 2 && isLeap(year) ? 29 : DAYS_IN_MONTH[month - 1]

  return day > max ? null : `${year}-${pad(month)}-${pad(day)}`
}

/**
 * Data de uma célula em 'YYYY-MM-DD', ou null se inválida. Aceita dd/mm/aaaa,
 * dd/mm/aa, dd-mm-aaaa e aaaa-mm-dd (com hora opcional, ignorada). Não usa
 * `new Date(texto)`: ele lê 05/03 como 3 de maio e volta um dia no fuso −3.
 */
export function parseImportDate(raw: string | null | undefined): string | null {
  const text = String(raw ?? '').trim()

  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/)
  if (iso)
    return toISO(Number(iso[1]), Number(iso[2]), Number(iso[3]))

  const br = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})(?:\s.*)?$/)
  if (br) {
    const year = br[3].length === 2 ? 2000 + Number(br[3]) : Number(br[3])

    return toISO(year, Number(br[2]), Number(br[1]))
  }

  return null
}

/** Erros de uma linha já mapeada (vazio = linha válida). */
export function validateImportRow(data: Record<string, string>, fields: ImportFieldDef[]): string[] {
  const errors: string[] = []

  for (const f of fields) {
    const v = (data[f.value] ?? '').trim()
    if (!v) {
      if (f.required)
        errors.push(`${f.title}: obrigatório`)
      continue
    }
    if (f.type === 'document' && documentRule(v) !== true)
      errors.push(`${f.title}: ${documentRule(v)}`)
    if (f.type === 'cpf' && !isValidCPF(v))
      errors.push(`${f.title}: CPF inválido`)
    if (f.type === 'number') {
      const n = parseImportNumber(v)
      if (n == null)
        errors.push(`${f.title}: "${v}" não é um valor`)
      else if (n <= 0)
        errors.push(`${f.title}: deve ser maior que zero`)
    }
    if (f.type === 'date' && !parseImportDate(v))
      errors.push(`${f.title}: "${v}" não é uma data (use dd/mm/aaaa)`)
  }

  return errors
}

/** Aplica o mapeamento coluna → campo a cada registro e valida. */
export function buildImportRows(records: ImportRecord[], mapping: ImportColumnMap[], fields: ImportFieldDef[]): ImportRow[] {
  const active = mapping.filter(m => m.field)

  return records.map(({ line, cells }) => {
    const data: Record<string, string> = {}
    for (const m of active)
      data[m.field] = (cells[m.index] ?? '').trim()

    return { line, data, errors: validateImportRow(data, fields) }
  })
}

/**
 * Parser CSV com aspas e detecção do separador (; ou ,). Guarda a linha do
 * arquivo de cada registro para o relatório de erros apontar a linha certa.
 */
export function parseCSV(text: string): { headers: string[]; records: ImportRecord[] } {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const firstLine = clean.slice(0, clean.includes('\n') ? clean.indexOf('\n') : clean.length)
  const delim = firstLine.split(';').length > firstLine.split(',').length ? ';' : ','
  const out: ImportRecord[] = []
  let field = ''
  let cells: string[] = []
  let inQuotes = false
  let line = 1
  let recordLine = 1

  const pushRecord = () => {
    cells.push(field)
    out.push({ line: recordLine, cells })
    cells = []
    field = ''
  }

  for (let i = 0; i < clean.length; i++) {
    const c = clean[i]
    if (c === '\n')
      line++
    if (inQuotes) {
      if (c === '"' && clean[i + 1] === '"') {
        field += '"'
        i++
      }
      else if (c === '"') {
        inQuotes = false
      }
      else {
        field += c
      }
    }
    else if (c === '"') {
      inQuotes = true
    }
    else if (c === delim) {
      cells.push(field)
      field = ''
    }
    else if (c === '\n') {
      pushRecord()
      recordLine = line
    }
    else {
      field += c
    }
  }
  if (field.length || cells.length)
    pushRecord()

  const nonEmpty = out.filter(r => r.cells.some(c => c.trim() !== ''))
  const header = nonEmpty.shift()

  return { headers: (header?.cells ?? []).map(h => h.trim()), records: nonEmpty }
}
