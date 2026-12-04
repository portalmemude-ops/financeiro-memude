<script setup lang="ts">
import { useFinanceStore } from '@/stores/finance'
import { useAppStore } from '@/stores/app'
import type { ImportFieldDef, ImportRecord, ImportRow } from '@/utils/importParsing'

const finance = useFinanceStore()
const app = useAppStore()
const notify = useNotify()

useHead({ title: 'Importador' })

const step = ref(1)

// ---- Campos por módulo ------------------------------------------------------
// Vendas não entram por aqui: vêm só do MeMude Core. Importar vendas antigas
// duplicaria as comissões que o Core já controla.
const moduleFields: Record<string, ImportFieldDef[]> = {
  suppliers: [
    { value: 'legalName', title: 'Razão social / Nome', required: true },
    { value: 'tradeName', title: 'Nome fantasia' },
    { value: 'documentNumber', title: 'Documento (CPF/CNPJ)', required: true, type: 'document' },
    { value: 'email', title: 'E-mail' },
    { value: 'phone', title: 'Telefone' },
    { value: 'pix', title: 'Chave PIX' },
  ],
  employees: [
    { value: 'fullName', title: 'Nome completo', required: true },
    { value: 'cpf', title: 'CPF', required: true, type: 'cpf' },
    { value: 'email', title: 'E-mail' },
    { value: 'phone', title: 'Telefone' },
    { value: 'baseSalary', title: 'Salário base', type: 'number' },
  ],
  payables: [
    { value: 'description', title: 'Descrição', required: true },
    { value: 'amount', title: 'Valor', required: true, type: 'number' },
    { value: 'dueDate', title: 'Vencimento', required: true, type: 'date' },
    { value: 'supplierName', title: 'Fornecedor (nome)' },
  ],
  receivables: [
    { value: 'description', title: 'Descrição', required: true },
    { value: 'clientName', title: 'Cliente' },
    { value: 'amount', title: 'Valor', required: true, type: 'number' },
    { value: 'dueDate', title: 'Vencimento', required: true, type: 'date' },
  ],
}

const moduleOptions = [
  { title: 'Fornecedores', value: 'suppliers' },
  { title: 'Colaboradores', value: 'employees' },
  { title: 'Contas a pagar', value: 'payables' },
  { title: 'Contas a receber', value: 'receivables' },
]

// Títulos importados não emitem NFS-e, a menos que o operador escolha.
const invoiceRuleOptions = [
  { title: 'Não emitir NFS-e', value: 'none' },
  { title: 'Emitir NFS-e ao receber', value: 'on_receive' },
]

const receivableInvoiceRule = ref<'none' | 'on_receive'>('none')

const targetModule = ref('suppliers')
const fields = computed(() => moduleFields[targetModule.value])
const fieldOptions = computed(() => [{ title: '— Ignorar —', value: '' }, ...fields.value])
const moduleLabel = computed(() => moduleOptions.find(m => m.value === targetModule.value)?.title ?? '')

// ---- Arquivo ----------------------------------------------------------------
const file = ref<File | File[] | null>(null)
const headers = ref<string[]>([])
const records = ref<ImportRecord[]>([])
const parseError = ref<string | null>(null)

// mapeamento coluna(index) -> campo do sistema
const mapping = ref<{ column: string; index: number; field: string }[]>([])

/** Sugere o campo de cada coluna pelo nome do cabeçalho; o operador confere no passo 2. */
function autoMap() {
  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036F]/g, '').replace(/[^a-z0-9]/g, '')

  const synonyms: Record<string, string[]> = {
    legalName: ['razaosocial', 'nome', 'razao', 'fornecedor', 'name'],
    tradeName: ['nomefantasia', 'fantasia'],
    documentNumber: ['documento', 'cnpj', 'cpf', 'cpfcnpj', 'doc'],
    cpf: ['cpf', 'documento'],
    fullName: ['nome', 'nomecompleto', 'colaborador', 'name'],
    email: ['email', 'mail'],
    phone: ['telefone', 'fone', 'celular', 'whatsapp'],
    pix: ['pix', 'chavepix'],
    baseSalary: ['salario', 'salariobase', 'valor'],
    description: ['descricao', 'historico', 'descr'],
    amount: ['valor', 'total', 'montante'],
    dueDate: ['vencimento', 'datavencimento', 'data'],
    clientName: ['cliente', 'tomador'],
    supplierName: ['fornecedor'],
  }

  // cada campo só recebe uma coluna (evita "Nome" e "Nome fantasia" no mesmo campo)
  const used = new Set<string>()

  mapping.value = headers.value.map((h, index) => {
    const nh = norm(h)
    const match = fields.value.find(f => !used.has(f.value) && (norm(f.title) === nh || (synonyms[f.value] ?? []).some(s => nh.includes(s))))
    if (match)
      used.add(match.value)

    return { column: h, index, field: match?.value ?? '' }
  })
}

function onFileChange() {
  parseError.value = null
  headers.value = []
  records.value = []

  const f = Array.isArray(file.value) ? file.value[0] : file.value
  if (!f)
    return
  const reader = new FileReader()

  reader.onload = () => {
    const parsed = parseCSV(String(reader.result ?? ''))
    if (!parsed.headers.length) {
      parseError.value = 'Arquivo vazio ou sem cabeçalho.'

      return
    }
    headers.value = parsed.headers
    records.value = parsed.records
  }
  reader.onerror = () => {
    parseError.value = 'Não foi possível ler o arquivo.'
  }
  reader.readAsText(f, 'utf-8')
}

// refaz a sugestão só quando o arquivo ou o destino mudam, para não perder
// o que o operador já ajustou ao voltar do passo 3
let mappedFor = ''

watch([step, targetModule], () => {
  const key = `${targetModule.value}|${headers.value.join('|')}`
  if (step.value === 2 && key !== mappedFor) {
    autoMap()
    mappedFor = key
  }
})

// ---- Conferência -------------------------------------------------------------
const validated = computed<ImportRow[]>(() => buildImportRows(records.value, mapping.value, fields.value))
const validRows = computed(() => validated.value.filter(r => !r.errors.length))
const errorRows = computed(() => validated.value.filter(r => r.errors.length))
const previewFields = computed(() => fields.value.filter(f => mapping.value.some(m => m.field === f.value)))

/** Valor como será gravado (R$ e dd/mm/aaaa), para conferir antes de importar. */
function previewValue(f: ImportFieldDef, raw: string) {
  if (!raw)
    return '—'
  if (f.type === 'number')
    return formatBRL(parseImportNumber(raw))
  if (f.type === 'date')
    return formatDate(parseImportDate(raw))

  return raw
}

// ---- Importação -------------------------------------------------------------
const importing = ref(false)
const imported = ref(0)
const failures = ref<{ line: number; message: string }[]>([])

function resolveByName(list: { id: string; name?: string; fullName?: string; legalName?: string; tradeName?: string }[], name?: string) {
  if (!name)
    return undefined
  const n = name.toLowerCase()

  return list.find(x => [x.name, x.fullName, x.legalName, x.tradeName].some(v => v?.toLowerCase() === n))?.id
}

type RowData = Record<string, string>

const num = (v?: string) => parseImportNumber(v) ?? undefined
const date = (v?: string) => parseImportDate(v) ?? undefined
const digits = (v?: string) => (v ?? '').replace(/\D/g, '')

const importers: Record<string, (d: RowData) => Promise<unknown>> = {
  suppliers: d => finance.saveSupplier({ legalName: d.legalName, tradeName: d.tradeName, documentNumber: digits(d.documentNumber), documentType: digits(d.documentNumber).length === 11 ? 'cpf' : 'cnpj', email: d.email, phone: d.phone, bankInfo: d.pix ? { pix: d.pix } : {} }),
  employees: d => finance.saveEmployee({ fullName: d.fullName, cpf: digits(d.cpf), email: d.email, phone: d.phone, baseSalary: num(d.baseSalary), employmentType: 'clt' }),
  payables: d => finance.savePayable({ description: d.description, amount: num(d.amount), dueDate: date(d.dueDate), supplierId: resolveByName(finance.companySuppliers, d.supplierName), recurrence: 'once' }),
  receivables: d => finance.saveReceivable({ description: d.description, clientName: d.clientName, amount: num(d.amount), dueDate: date(d.dueDate), invoiceRule: receivableInvoiceRule.value, recurrence: 'once' }),
}

/** Grava uma linha por vez e guarda o erro de cada linha que falhar. */
async function doImport() {
  const run = importers[targetModule.value]
  if (!run || importing.value)
    return
  importing.value = true
  imported.value = 0
  failures.value = errorRows.value.map(r => ({ line: r.line, message: r.errors.join(' · ') }))
  try {
    for (const row of validRows.value) {
      try {
        // o store devolve undefined quando o perfil não pode gravar
        if (!await run(row.data))
          throw new Error('Seu perfil não pode gravar dados.')
        imported.value++
      }
      catch (err) {
        failures.value.push({ line: row.line, message: errorMessage(err) })
      }
    }
  }
  finally {
    importing.value = false
  }
  failures.value.sort((a, b) => a.line - b.line)
  step.value = 4
  if (failures.value.length)
    notify.error(`${imported.value} importado(s), ${failures.value.length} com erro.`)
  else
    notify.success(`${imported.value} registro(s) importado(s).`)
}

function restart() {
  file.value = null
  headers.value = []
  records.value = []
  mapping.value = []
  imported.value = 0
  failures.value = []
  mappedFor = ''
  step.value = 1
}

const items = [
  { title: 'Arquivo', value: 1 },
  { title: 'Colunas', value: 2 },
  { title: 'Conferência', value: 3 },
  { title: 'Resultado', value: 4 },
]

function next() {
  if (step.value === 3)
    doImport()
  else if (step.value < 4)
    step.value++
}
function prev() {
  if (step.value > 1)
    step.value--
}

const canAdvance = computed(() => {
  if (!app.canManageFinance || importing.value)
    return false
  if (step.value === 1)
    return headers.value.length > 0
  if (step.value === 3)
    return validRows.value.length > 0

  return true
})
</script>

<template>
  <div>
    <AppPageHeader
      title="Importador"
      subtitle="Traga cadastros e contas de outro sistema por planilha CSV"
      icon="lucide-wand-sparkles"
    />

    <VAlert
      type="info"
      variant="tonal"
      class="mb-6"
    >
      Salve a planilha como CSV, escolha o destino e confira as colunas e os valores antes de importar.
      As vendas não entram por aqui: elas vêm do MeMude Core.
    </VAlert>

    <VCard>
      <VStepper
        v-model="step"
        :items="items"
        class="smart-import-stepper"
        flat
      >
        <!-- Passo 1 -->
        <template #item.1>
          <VCardText>
            <h6 class="text-h6 mb-4">
              1. Selecione o arquivo CSV e o destino
            </h6>
            <VRow>
              <VCol
                cols="12"
                md="7"
              >
                <VFileInput
                  v-model="file"
                  label="Arquivo .csv"
                  accept=".csv,text/csv"
                  prepend-icon="lucide-file-spreadsheet"
                  show-size
                  clearable
                  @update:model-value="onFileChange"
                />
              </VCol>
              <VCol
                cols="12"
                md="5"
              >
                <VSelect
                  v-model="targetModule"
                  label="Destino"
                  :items="moduleOptions"
                />
              </VCol>
              <VCol
                v-if="targetModule === 'receivables'"
                cols="12"
                md="5"
                offset-md="7"
              >
                <VSelect
                  v-model="receivableInvoiceRule"
                  label="Nota fiscal dos títulos"
                  :items="invoiceRuleOptions"
                />
              </VCol>
            </VRow>
            <VAlert
              v-if="parseError"
              type="error"
              variant="tonal"
              density="compact"
              :text="parseError"
            />
            <VAlert
              v-else-if="headers.length"
              type="success"
              variant="tonal"
              density="compact"
              :text="`${headers.length} coluna(s) e ${records.length} registro(s) encontrado(s).`"
            />
          </VCardText>
        </template>

        <!-- Passo 2 -->
        <template #item.2>
          <VCardText>
            <h6 class="text-h6 mb-4">
              2. Colunas da planilha — {{ moduleLabel }}
            </h6>
            <VTable density="comfortable">
              <thead>
                <tr>
                  <th>Coluna do arquivo</th>
                  <th style="inline-size: 48px;" />
                  <th>Campo no MeMude</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(row, i) in mapping"
                  :key="i"
                >
                  <td class="font-weight-medium">
                    {{ row.column }}
                  </td>
                  <td class="text-center text-disabled">
                    <VIcon icon="lucide-arrow-right" />
                  </td>
                  <td>
                    <VSelect
                      v-model="row.field"
                      :items="fieldOptions"
                      :aria-label="`Campo para a coluna ${row.column}`"
                      density="compact"
                      hide-details
                    />
                  </td>
                </tr>
              </tbody>
            </VTable>
          </VCardText>
        </template>

        <!-- Passo 3 -->
        <template #item.3>
          <VCardText>
            <h6 class="text-h6 mb-4">
              3. Confira antes de importar
            </h6>
            <VRow class="mb-2">
              <VCol
                cols="12"
                md="6"
              >
                <VAlert
                  type="success"
                  variant="tonal"
                  :text="`${validRows.length} registro(s) pronto(s) para importar.`"
                />
              </VCol>
              <VCol
                cols="12"
                md="6"
              >
                <VAlert
                  :type="errorRows.length ? 'error' : 'info'"
                  variant="tonal"
                  :text="errorRows.length ? `${errorRows.length} registro(s) com erro não serão importados.` : 'Nenhum registro com erro.'"
                />
              </VCol>
            </VRow>

            <template v-if="validRows.length">
              <div class="text-subtitle-2 mb-2">
                Prévia dos valores como serão gravados{{ validRows.length > 20 ? ' (primeiros 20)' : '' }}
              </div>
              <VTable
                density="compact"
                class="mb-6"
              >
                <thead>
                  <tr>
                    <th>Linha</th>
                    <th
                      v-for="f in previewFields"
                      :key="f.value"
                    >
                      {{ f.title }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="r in validRows.slice(0, 20)"
                    :key="r.line"
                  >
                    <td>{{ r.line }}</td>
                    <td
                      v-for="f in previewFields"
                      :key="f.value"
                      :class="{ 'text-no-wrap': f.type === 'number' || f.type === 'date' }"
                    >
                      {{ previewValue(f, r.data[f.value]) }}
                    </td>
                  </tr>
                </tbody>
              </VTable>
            </template>

            <template v-if="errorRows.length">
              <div class="text-subtitle-2 mb-2">
                Registros com erro{{ errorRows.length > 50 ? ' (primeiros 50)' : '' }}
              </div>
              <VTable density="compact">
                <thead>
                  <tr><th>Linha</th><th>Erros</th></tr>
                </thead>
                <tbody>
                  <tr
                    v-for="r in errorRows.slice(0, 50)"
                    :key="r.line"
                  >
                    <td>{{ r.line }}</td>
                    <td class="text-error">
                      {{ r.errors.join(' · ') }}
                    </td>
                  </tr>
                </tbody>
              </VTable>
            </template>
          </VCardText>
        </template>

        <template #actions />

        <!-- Passo 4 -->
        <template #item.4>
          <VCardText>
            <h6 class="text-h6 mb-4">
              4. Resultado
            </h6>
            <VAlert
              :type="failures.length ? (imported ? 'warning' : 'error') : 'success'"
              variant="tonal"
              class="mb-4"
              :text="`${moduleLabel}: ${imported} importado(s), ${failures.length} com erro.`"
            />
            <VTable
              v-if="failures.length"
              density="compact"
            >
              <thead>
                <tr><th>Linha</th><th>Motivo</th></tr>
              </thead>
              <tbody>
                <tr
                  v-for="f in failures"
                  :key="f.line"
                >
                  <td>{{ f.line }}</td>
                  <td class="text-error">
                    {{ f.message }}
                  </td>
                </tr>
              </tbody>
            </VTable>
          </VCardText>
        </template>
      </VStepper>

      <VDivider />

      <VCardText class="import-actions d-flex justify-space-between gap-2">
        <VBtn
          variant="outlined"
          color="default"
          :disabled="step === 1 || step === 4 || importing"
          prepend-icon="lucide-arrow-left"
          @click="prev"
        >
          Voltar
        </VBtn>
        <VBtn
          v-if="step < 4"
          append-icon="lucide-arrow-right"
          :disabled="!canAdvance"
          :loading="importing"
          @click="next"
        >
          {{ step === 3 ? `Importar ${validRows.length} registro(s)` : 'Avançar' }}
        </VBtn>
        <VBtn
          v-else
          color="success"
          prepend-icon="lucide-rotate-ccw"
          @click="restart"
        >
          Nova importação
        </VBtn>
      </VCardText>
    </VCard>
  </div>
</template>

<style lang="scss" scoped>
@media (max-width: 599.98px) {
  .smart-import-stepper :deep(.v-stepper-header) {
    justify-content: flex-start;
    max-inline-size: 100%;
    overflow-x: auto;
    overscroll-behavior-inline: contain;
    scrollbar-width: thin;
  }

  .smart-import-stepper :deep(.v-stepper-item) {
    flex: 0 0 6rem;
    padding: 0.75rem 0.5rem;
  }

  .smart-import-stepper :deep(.v-stepper-item__title) {
    font-size: 0.75rem;
    line-height: 1rem;
    white-space: normal;
  }

  .smart-import-stepper :deep(.v-stepper-window) {
    margin: 0;
  }

  .smart-import-stepper :deep(.v-card-text) {
    padding-inline: 0.75rem;
  }

  .import-actions {
    flex-direction: column-reverse;
  }

  .import-actions :deep(.v-btn) {
    inline-size: 100%;
  }
}

@media (max-width: 399.98px) {
  .smart-import-stepper :deep(.v-stepper-header) {
    justify-content: space-evenly;
    overflow-x: hidden;
  }

  .smart-import-stepper :deep(.v-stepper-item) {
    flex: 0 0 3rem;
    min-inline-size: 3rem;
  }

  .smart-import-stepper :deep(.v-stepper-item__title),
  .smart-import-stepper :deep(.v-stepper-header .v-divider) {
    display: none;
  }
}
</style>
