<script setup lang="ts">
import { useFinanceStore } from '@/stores/finance'
import { useAppStore } from '@/stores/app'
import { compareByUrgency } from '@/utils/financeLedger'
import { inMonth } from '@/utils/dateFilter'
import type { BeneficiaryKind } from '@/utils/employees'
import type { Payable } from '@/types/finance'
import type { SettleConfirm } from '@/components/SettleDialog.vue'

const finance = useFinanceStore()
const app = useAppStore()

useHead({ title: 'Contas a Pagar' })

const search = ref('')
const statusFilter = ref<string>('all')
const costCenterFilter = ref<string | null>(null)
const monthFilter = ref('all')

const dueDates = computed(() => finance.companyPayables.map(p => p.dueDate))

const filtered = computed(() => finance.companyPayables.filter(p => {
  const text = `${p.description} ${finance.supplierName(p.supplierId)} ${finance.employeeName(p.employeeId)}`.toLowerCase()
  const okSearch = !search.value || text.includes(search.value.toLowerCase())

  const okStatus = statusFilter.value === 'all'
    || (statusFilter.value === 'overdue' ? isPastDue(p) : p.status === statusFilter.value)

  const okCC = !costCenterFilter.value || p.costCenterId === costCenterFilter.value
  const okMonth = inMonth(p.dueDate, monthFilter.value)

  return okSearch && okStatus && okCC && okMonth
}).sort(compareByUrgency))

// Em aberto = pendente e ainda no prazo; vencida = pendente com prazo passado
// (inclui conta paga em parte). Os totais somam o que ainda falta pagar.
const open = computed(() => finance.companyPayables.filter(p => isPayablePending(p) && !isPastDue(p)))
const overdue = computed(() => finance.companyPayables.filter(p => isPastDue(p)))

// "Total cadastrado" desconsidera cancelados (não representam obrigação real)
const registered = computed(() => finance.companyPayables.filter(p => p.status !== 'cancelled'))
const sum = (arr: Payable[]) => sumMoney(arr.map(p => p.amount))
const sumOpen = (arr: Payable[]) => sumMoney(arr.map(payableOutstanding))

const paidThisMonth = computed(() => {
  const ms = new Date()

  ms.setDate(1)
  ms.setHours(0, 0, 0, 0)

  return finance.companyPayables.filter(p => p.status === 'paid' && p.paidAt && new Date(p.paidAt) >= ms)
})

// Pagamentos do mês pelo que de fato saiu do caixa (inclui baixas parciais).
const paidThisMonthTotal = computed(() => {
  const month = todayISO().slice(0, 7)

  return sumMoney(finance.companyTransactions
    .filter(t => t.payableId && t.date.slice(0, 7) === month)
    .map(t => Number(t.amount) * (t.isReversal ? -1 : 1)))
})

const headers = [
  { title: 'Descrição', key: 'description' },
  { title: 'Categoria', key: 'categoryId' },
  { title: 'Centro de custo', key: 'costCenterId' },
  { title: 'Vencimento', key: 'dueDate' },
  { title: 'Valor', key: 'amount', align: 'end' as const },
  { title: 'Status', key: 'status' },
  { title: '', key: 'actions', sortable: false, align: 'end' as const },
]

const statusItems = [
  { title: 'Todos', value: 'all' },
  { title: 'Em aberto', value: 'open' },
  { title: 'Pago em parte', value: 'partial' },
  { title: 'Vencido', value: 'overdue' },
  { title: 'Pago', value: 'paid' },
  { title: 'Cancelado', value: 'cancelled' },
]

const categoryOptions = computed(() => finance.companyChartAccounts.filter(a => a.type === 'expense' && a.parentId).map(a => ({ title: `${a.code} · ${a.name}`, value: a.id })))
const costCenterOptions = computed(() => finance.companyCostCenters.map(c => ({ title: c.name, value: c.id })))
const supplierOptions = computed(() => finance.companySuppliers.filter(s => s.isActive).map(s => ({ title: s.tradeName || s.legalName, value: s.id })))
const recurrenceOptions = Object.entries(recurrenceLabels).map(([value, title]) => ({ title, value }))
const methodOptions = Object.entries(payableMethodLabels).map(([value, title]) => ({ title, value }))

// Contas já usadas no histórico; o campo aceita digitar uma nova.
const accountOptions = computed(() =>
  [...new Set(finance.companyPayables.map(p => (p.account ?? '').trim()).filter(Boolean))].sort(),
)

// 👉 Dialog form
const dialog = ref(false)
const formRef = ref()
interface AttachmentUploader { upload: (entityId: string) => Promise<string | undefined>; hasPendingFile: () => boolean }
const boletoField = ref<AttachmentUploader>()
const proofField = ref<AttachmentUploader>()
const hasPendingAttachment = () => Boolean(boletoField.value?.hasPendingFile() || proofField.value?.hasPendingFile())
const editing = ref<Partial<Payable>>({})
const proofLink = ref('')
const attachmentReference = ref('')
const originalPaidAmount = ref(0)
const paymentSituation = ref<'paid' | 'unpaid'>('unpaid')

// Resumo da baixa na edição: total da conta, quanto já saiu e quanto falta.
// O total acompanha o campo "Valor" se ele for alterado no formulário.
const paymentSummary = computed(() => {
  const total = Number(editing.value.amount) || 0
  const paid = originalPaidAmount.value
  const remaining = Math.max(Math.round((total - paid) * 100) / 100, 0)

  return [
    { label: 'Valor total', value: total, color: '' },
    { label: 'Já pago', value: paid, color: 'success' },
    { label: 'Falta pagar', value: remaining, color: remaining > 0 ? 'warning' : '' },
  ]
})

const reopenReason = ref('')
const beneficiaryKind = ref<BeneficiaryKind>('supplier')

// Colaborador e corretor vêm do mesmo cadastro, em listas separadas. Corretor
// inativo só aparece se já for o beneficiário da conta aberta.
const employeeOptions = computed(() => finance.companyEmployees
  .filter(e => employeeBeneficiaryKind(e) === 'employee')
  .map(e => ({ title: e.fullName, value: e.id })))

const brokerOptions = computed(() => finance.companyEmployees
  .filter(e => employeeBeneficiaryKind(e) === 'broker' && (e.status === 'active' || e.id === editing.value.employeeId))
  .map(e => ({ title: e.fullName, value: e.id })))

// Chave Pix de quem recebe: vem do cadastro e, se alterada aqui, volta para lá.
const payeePix = ref('')

const payee = computed(() => beneficiaryKind.value === 'supplier'
  ? { supplierId: editing.value.supplierId }
  : { employeeId: editing.value.employeeId })

const hasPayee = computed(() => Boolean(payee.value.supplierId || payee.value.employeeId))
const payeeKindLabel = computed(() => ({ supplier: 'fornecedor', employee: 'colaborador', broker: 'corretor' })[beneficiaryKind.value])

watch(() => [payee.value.supplierId, payee.value.employeeId], () => {
  payeePix.value = finance.payeePix(payee.value) ?? ''
})

// Trocar o tipo limpa a pessoa escolhida se ela não pertence à lista nova.
function onBeneficiaryKindChange(kind: BeneficiaryKind) {
  if (kind === 'supplier' || !editing.value.employeeId)
    return
  const person = finance.companyEmployees.find(e => e.id === editing.value.employeeId)
  if (employeeBeneficiaryKind(person) !== kind)
    editing.value.employeeId = undefined
}

async function savePayeePix() {
  if (!hasPayee.value || payeePix.value.trim() === (finance.payeePix(payee.value) ?? ''))
    return
  await finance.savePayeePix(payee.value, payeePix.value)
}

async function copyPayeePix() {
  try {
    await navigator.clipboard.writeText(payeePix.value.trim())
    showMessage('Chave Pix copiada.')
  }
  catch {
    showMessage('Não foi possível copiar a chave Pix.', 'error')
  }
}

const installmentMode = ref(false)
const installmentCount = ref(3)
const installmentAmountMode = ref<'total' | 'each'>('total')

// Vencimentos editados à mão na prévia (chave = número da parcela). A parcela 1
// usa o próprio campo "Vencimento"; as outras seguem mês a mês até serem trocadas.
const installmentDueDates = ref<Record<number, string>>({})

const installmentPreview = computed(() => installmentMode.value && installmentCount.value > 1
  ? buildInstallmentPlan(editing.value, installmentCount.value, installmentAmountMode.value, installmentDueDates.value)
  : [])

function setInstallmentDueDate(installmentNumber: number, value: string) {
  if (installmentNumber === 1) {
    editing.value.dueDate = value

    return
  }
  if (value)
    installmentDueDates.value = { ...installmentDueDates.value, [installmentNumber]: value }
  else
    resetInstallmentDueDate(installmentNumber)
}

function resetInstallmentDueDate(installmentNumber: number) {
  const rest = { ...installmentDueDates.value }

  delete rest[installmentNumber]
  installmentDueDates.value = rest
}

const saving = ref(false)
const actionLoading = ref(false)
const notify = useNotify()

function showMessage(text: string, color: 'success' | 'error' | 'primary' = 'success') {
  notify.show(text, color === 'primary' ? 'info' : color)
}

function openNew() {
  editing.value = {
    recurrence: 'once',
    dueDate: todayISO(),
    status: 'open',
    amount: undefined,
    account: accountOptions.value[0] ?? 'Conta MeMude',
    paymentMethod: 'pix',
  }
  proofLink.value = ''
  attachmentReference.value = ''
  originalPaidAmount.value = 0
  paymentSituation.value = 'unpaid'
  reopenReason.value = ''
  beneficiaryKind.value = 'supplier'
  payeePix.value = ''
  installmentMode.value = false
  installmentCount.value = 3
  installmentAmountMode.value = 'total'
  installmentDueDates.value = {}
  dialog.value = true
}

// Atalho do "+" do cabeçalho: ?novo=1 abre o cadastro e some da URL.
const route = useRoute()

watch(() => route.query.novo, novo => {
  if (!novo)
    return
  if (app.canManageFinance)
    openNew()
  navigateTo({ query: { ...route.query, novo: undefined } }, { replace: true })
}, { immediate: true })

function openEdit(p: Payable) {
  editing.value = structuredClone(toRaw(p))
  proofLink.value = p.proofUrl?.startsWith('http') ? p.proofUrl : ''
  attachmentReference.value = p.proofUrl?.startsWith('http') ? '' : (p.proofUrl || '')
  originalPaidAmount.value = p.paidAmount ?? 0
  paymentSituation.value = originalPaidAmount.value > 0 ? 'paid' : 'unpaid'
  reopenReason.value = ''

  // "overdue" é um status DERIVADO (nunca persistido) — não gravar de volta
  if (editing.value.status === 'overdue')
    editing.value.status = 'open'
  beneficiaryKind.value = p.employeeId
    ? employeeBeneficiaryKind(finance.companyEmployees.find(e => e.id === p.employeeId))
    : 'supplier'
  payeePix.value = finance.payeePix(p) ?? ''
  installmentMode.value = false
  dialog.value = true
}
async function save() {
  const shouldReopen = Boolean(editing.value.id)
    && originalPaidAmount.value > 0
    && paymentSituation.value === 'unpaid'

  if (shouldReopen && !reopenReason.value.trim()) {
    showMessage('Informe o motivo para marcar a conta como não paga.', 'error')

    return
  }
  const { valid } = await formRef.value.validate()
  if (!valid)
    return
  const data = { ...editing.value }

  data.proofUrl = proofLink.value || attachmentReference.value || undefined
  if (beneficiaryKind.value === 'supplier')
    data.employeeId = undefined
  else
    data.supplierId = undefined

  saving.value = true
  let accountWasSaved = false
  try {
    await savePayeePix()
    if (!data.id && installmentMode.value && installmentCount.value > 1) {
      if (hasPendingAttachment())
        throw new Error('Para anexar um arquivo diretamente, cadastre a conta sem parcelamento e depois edite cada parcela.')
      await finance.createInstallmentPayable(data, installmentCount.value, installmentAmountMode.value, installmentDueDates.value)
    }
    else {
      const saved = await finance.savePayable(data)
      if (!saved)
        throw new Error('Não foi possível salvar a conta.')
      accountWasSaved = true

      // Persist the ID before uploading so a retry updates instead of duplicating.
      editing.value = structuredClone(toRaw(saved))
      for (const field of [boletoField.value, proofField.value]) {
        if (field?.hasPendingFile())
          await field.upload(saved.id)
      }
      if (shouldReopen) {
        const reopened = await finance.reopenPayable(saved.id, reopenReason.value.trim())
        if (!reopened)
          throw new Error('Não foi possível reabrir o pagamento.')
        editing.value = structuredClone(toRaw(reopened))
        originalPaidAmount.value = 0
      }
    }
    dialog.value = false
    showMessage(shouldReopen
      ? 'Conta atualizada, pagamento estornado e saldo do caixa recalculado.'
      : data.id ? 'Conta atualizada com sucesso.' : 'Conta cadastrada com sucesso.')
  }
  catch (error) {
    const detail = error instanceof Error ? error.message : 'Não foi possível concluir a operação.'
    const attachmentFailed = accountWasSaved && hasPendingAttachment()

    const message = accountWasSaved && shouldReopen
      ? `Os dados da conta foram salvos, mas não foi possível estornar o pagamento: ${detail}`
      : attachmentFailed ? `A conta foi salva, mas o anexo falhou: ${detail}` : detail

    showMessage(message, 'error')
  }
  finally {
    saving.value = false
  }
}

// 👉 Pagar
const payDialog = ref(false)
const payTarget = ref<Payable | null>(null)
const payProof = ref('')

const payAccounts = computed(() => [...new Set([
  ...finance.companyTransactions.map(t => (t.account ?? '').trim()),
  ...accountOptions.value,
].filter(Boolean))])

function openPay(p: Payable) {
  payTarget.value = p
  payProof.value = ''
  payDialog.value = true
}

/** Comprovante para abrir direto da lista: o mais novo ou o link guardado na conta. */
function proofHref(p: Payable) {
  const file = finance.attachmentsOf('payable', p.id, 'comprovante')[0]

  return file ? attachmentUrl(file.id) : attachmentHref(p.proofUrl, app.currentCompanyId)
}

function boletoHref(p: Payable) {
  const file = finance.attachmentsOf('payable', p.id, 'boleto')[0]

  return file ? attachmentUrl(file.id) : ''
}

function onProofDeleted(reference: string) {
  if (attachmentReference.value !== reference)
    return
  attachmentReference.value = ''
  if (editing.value.id)
    finance.clearAttachmentReference('payable', editing.value.id)
}

async function doPay(input: SettleConfirm) {
  if (!payTarget.value)
    return
  actionLoading.value = true
  try {
    await finance.payPayable(payTarget.value.id, { ...input, proofUrl: payProof.value || undefined })
    payDialog.value = false
    showMessage(input.amount < payableOutstanding(payTarget.value)
      ? `Pagamento parcial registrado. O restante vence em ${formatDate(input.nextDueDate ?? payTarget.value.dueDate)}.`
      : 'Pagamento registrado com sucesso.')
  }
  catch (error) {
    showMessage(error instanceof Error ? error.message : 'Não foi possível registrar o pagamento.', 'error')
  }
  finally {
    actionLoading.value = false
  }
}

// 👉 Cancelar
const cancelDialog = ref(false)
const cancelTarget = ref<Payable | null>(null)
function askCancel(p: Payable) {
  cancelTarget.value = p
  cancelDialog.value = true
}
async function doCancel() {
  if (!cancelTarget.value)
    return
  actionLoading.value = true
  try {
    await finance.cancelPayable(cancelTarget.value.id)
    showMessage('Conta cancelada com sucesso.')
  }
  catch (error) {
    showMessage(error instanceof Error ? error.message : 'Não foi possível cancelar a conta.', 'error')
  }
  finally {
    actionLoading.value = false
    cancelTarget.value = null
  }
}

const deleteDialog = ref(false)
const deleteTarget = ref<Payable | null>(null)
function askDelete(p: Payable) {
  deleteTarget.value = p
  deleteDialog.value = true
}
async function doDelete() {
  if (!deleteTarget.value)
    return
  actionLoading.value = true
  try {
    await finance.deletePayable(deleteTarget.value.id)
    showMessage('Conta excluída permanentemente.')
  }
  catch (error) {
    showMessage(error instanceof Error ? error.message : 'Não foi possível excluir a conta.', 'error')
  }
  finally {
    actionLoading.value = false
    deleteTarget.value = null
  }
}

// 👉 Recorrências
async function runRecurrences() {
  try {
    const n = await finance.generateRecurrences()

    showMessage(n > 0
      ? `${n} lançamento(s) recorrente(s) gerado(s).`
      : 'Nenhuma recorrência pendente.', 'primary')
  }
  catch (error) {
    showMessage(error instanceof Error ? error.message : 'Não foi possível gerar as recorrências.', 'error')
  }
}
</script>

<template>
  <div>
    <AppPageHeader
      title="Contas a Pagar"
      subtitle="Gestão de pagamentos, recorrências e parcelas"
      icon="lucide-circle-arrow-up"
    >
      <template #actions>
        <VBtn
          v-if="app.canManageFinance"
          variant="tonal"
          prepend-icon="lucide-refresh-cw"
          @click="runRecurrences"
        >
          Gerar recorrências
        </VBtn>
        <VBtn
          v-if="app.canManageFinance"
          prepend-icon="lucide-plus"
          @click="openNew"
        >
          Nova conta
        </VBtn>
      </template>
    </AppPageHeader>

    <VRow class="match-height mb-1">
      <VCol
        cols="12"
        sm="6"
        lg="3"
      >
        <KpiCard
          title="Em aberto"
          :value="formatBRL(sumOpen(open))"
          icon="lucide-clock"
          color="info"
          :subtitle="`${open.length} conta(s)`"
        />
      </VCol>
      <VCol
        cols="12"
        sm="6"
        lg="3"
      >
        <KpiCard
          title="Vencidas"
          :value="formatBRL(sumOpen(overdue))"
          icon="lucide-triangle-alert"
          color="error"
          :subtitle="`${overdue.length} conta(s)`"
        />
      </VCol>
      <VCol
        cols="12"
        sm="6"
        lg="3"
      >
        <KpiCard
          title="Pago no mês"
          :value="formatBRL(paidThisMonthTotal)"
          icon="lucide-circle-check"
          color="success"
          :subtitle="`${paidThisMonth.length} conta(s) quitada(s)`"
        />
      </VCol>
      <VCol
        cols="12"
        sm="6"
        lg="3"
      >
        <KpiCard
          title="Total cadastrado"
          :value="formatBRL(sum(registered))"
          icon="lucide-layers"
          color="primary"
          :subtitle="`${registered.length} lançamento(s)`"
        />
      </VCol>
    </VRow>

    <VCard>
      <VCardText class="d-flex flex-wrap gap-4 align-center">
        <VTextField
          v-model="search"
          aria-label="Buscar descrição ou fornecedor"
          placeholder="Buscar descrição/fornecedor"
          prepend-inner-icon="lucide-search"
          density="compact"
          style="max-inline-size: 280px;"
          clearable
        />
        <VSelect
          v-model="statusFilter"
          :items="statusItems"
          density="compact"
          label="Status"
          style="max-inline-size: 180px;"
        />
        <VSelect
          v-model="costCenterFilter"
          :items="costCenterOptions"
          density="compact"
          label="Centro de custo"
          style="max-inline-size: 240px;"
          clearable
        />
        <MonthFilter
          v-model="monthFilter"
          :dates="dueDates"
        />
      </VCardText>
      <VDivider />

      <VDataTable
        :headers="headers"
        :items="filtered"
        :items-per-page="10"
        item-value="id"
        class="text-no-wrap"
      >
        <template #item.description="{ item }">
          <div class="py-2">
            <div class="font-weight-medium">
              {{ item.description }}
            </div>
            <div class="text-caption text-disabled">
              {{ item.supplierId ? finance.supplierName(item.supplierId) : finance.employeeName(item.employeeId) }}
              <template v-if="item.totalInstallments">
                · parcela {{ item.installmentNumber }}/{{ item.totalInstallments }}
              </template>
              <template v-else-if="item.recurrence !== 'once'">
                · {{ recurrenceLabels[item.recurrence] }}
              </template>
            </div>
          </div>
        </template>
        <template #item.categoryId="{ item }">
          {{ finance.accountName(item.categoryId) }}
        </template>
        <template #item.costCenterId="{ item }">
          {{ finance.costCenterName(item.costCenterId) }}
        </template>
        <template #item.dueDate="{ item }">
          <div>
            {{ formatDate(item.dueDate) }}
            <div
              v-if="item.status === 'overdue'"
              class="text-caption text-error"
            >
              {{ Math.abs(daysUntil(item.dueDate)) }} dia(s) em atraso
            </div>
            <div
              v-else-if="item.status === 'open' && daysUntil(item.dueDate) <= 7"
              class="text-caption text-warning"
            >
              vence em {{ daysUntil(item.dueDate) }} dia(s)
            </div>
          </div>
        </template>
        <template #item.amount="{ item }">
          <span class="font-weight-medium">{{ formatBRL(item.amount) }}</span>
        </template>
        <template #item.status="{ item }">
          <StatusChip
            :value="item.status"
            :map="payableStatusMeta"
          />
        </template>
        <template #item.actions="{ item }">
          <div class="d-flex justify-end">
            <IconBtn
              v-if="app.canManageFinance && isPayablePending(item)"
              color="success"
              aria-label="Dar baixa"
              @click="openPay(item)"
            >
              <VIcon icon="lucide-check-check" />
              <VTooltip activator="parent">
                Dar baixa
              </VTooltip>
            </IconBtn>
            <IconBtn
              v-if="boletoHref(item)"
              :href="boletoHref(item)"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Ver boleto"
            >
              <VIcon icon="lucide-file-text" />
              <VTooltip activator="parent">
                Ver boleto
              </VTooltip>
            </IconBtn>
            <IconBtn
              v-if="proofHref(item)"
              :href="proofHref(item)"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Ver comprovante"
            >
              <VIcon icon="lucide-paperclip" />
              <VTooltip activator="parent">
                Ver comprovante
              </VTooltip>
            </IconBtn>
            <IconBtn
              v-if="app.canManageFinance"
              color="primary"
              aria-label="Editar conta"
              @click="openEdit(item)"
            >
              <VIcon icon="lucide-pencil" />
              <VTooltip activator="parent">
                Editar conta
              </VTooltip>
            </IconBtn>
            <IconBtn
              v-if="app.canManageFinance && ['open', 'overdue'].includes(item.status)"
              color="warning"
              aria-label="Cancelar conta"
              @click="askCancel(item)"
            >
              <VIcon icon="lucide-circle-x" />
              <VTooltip activator="parent">
                Cancelar conta
              </VTooltip>
            </IconBtn>
            <IconBtn
              v-if="app.canAdmin"
              color="error"
              aria-label="Excluir conta permanentemente"
              @click="askDelete(item)"
            >
              <VIcon icon="lucide-trash-2" />
              <VTooltip activator="parent">
                Excluir permanentemente
              </VTooltip>
            </IconBtn>
          </div>
        </template>
        <template #no-data>
          <div class="text-center py-8 text-disabled">
            Nenhuma conta encontrada
          </div>
        </template>
      </VDataTable>
    </VCard>

    <!-- Dialog cadastro -->
    <VDialog
      v-model="dialog"
      max-width="680"
      persistent
    >
      <VCard>
        <VCardItem class="account-dialog__header">
          <VCardTitle>{{ editing.id ? 'Editar conta a pagar' : 'Nova conta a pagar' }}</VCardTitle>
        </VCardItem>
        <VCardText class="account-dialog__body">
          <VForm
            ref="formRef"
            @submit.prevent="save"
          >
            <VRow>
              <VCol
                v-if="editing.id && originalPaidAmount > 0"
                cols="12"
                class="account-dialog__choice"
              >
                <VLabel>Situação do pagamento</VLabel>
                <VBtnToggle
                  v-model="paymentSituation"
                  class="account-dialog__choice-toggle"
                  color="primary"
                  mandatory
                  variant="outlined"
                >
                  <VBtn value="paid">
                    {{ editing.status === 'partial' ? 'Pago parcialmente' : 'Pago' }}
                  </VBtn>
                  <VBtn value="unpaid">
                    Não pago
                  </VBtn>
                </VBtnToggle>
                <VRow
                  v-if="paymentSituation === 'paid'"
                  dense
                  class="mt-1"
                >
                  <VCol
                    v-for="item in paymentSummary"
                    :key="item.label"
                    cols="12"
                    sm="4"
                  >
                    <VSheet
                      border
                      rounded="lg"
                      class="pa-3 h-100"
                    >
                      <div class="text-caption text-medium-emphasis">
                        {{ item.label }}
                      </div>
                      <div
                        class="text-subtitle-1 font-weight-bold"
                        :class="item.color ? `text-${item.color}` : ''"
                      >
                        {{ formatBRL(item.value) }}
                      </div>
                    </VSheet>
                  </VCol>
                </VRow>
                <VAlert
                  v-if="paymentSituation === 'unpaid'"
                  type="warning"
                  variant="tonal"
                  density="compact"
                >
                  A baixa de {{ formatBRL(originalPaidAmount) }} será estornada e o valor retornará ao saldo em aberto.
                  O histórico contábil será preservado.
                </VAlert>
                <VTextarea
                  v-if="paymentSituation === 'unpaid'"
                  v-model="reopenReason"
                  label="Motivo da reabertura"
                  placeholder="Ex.: pagamento marcado por engano"
                  rows="2"
                  :rules="[requiredRule]"
                />
              </VCol>
              <VCol
                cols="12"
                class="account-dialog__choice"
              >
                <VLabel>Tipo de beneficiário</VLabel>
                <VBtnToggle
                  v-model="beneficiaryKind"
                  class="account-dialog__choice-toggle"
                  color="primary"
                  mandatory
                  variant="outlined"
                  @update:model-value="onBeneficiaryKindChange"
                >
                  <VBtn value="supplier">
                    Fornecedor
                  </VBtn>
                  <VBtn value="employee">
                    Colaborador
                  </VBtn>
                  <VBtn value="broker">
                    Corretor
                  </VBtn>
                </VBtnToggle>
              </VCol>
              <VCol
                cols="12"
                md="6"
              >
                <VSelect
                  v-if="beneficiaryKind === 'supplier'"
                  v-model="editing.supplierId"
                  label="Fornecedor"
                  :items="supplierOptions"
                  clearable
                />
                <VSelect
                  v-else-if="beneficiaryKind === 'employee'"
                  v-model="editing.employeeId"
                  label="Colaborador"
                  :items="employeeOptions"
                  clearable
                />
                <VAutocomplete
                  v-else
                  v-model="editing.employeeId"
                  label="Corretor"
                  :items="brokerOptions"
                  clearable
                />
              </VCol>
              <VCol
                cols="12"
                md="6"
              >
                <VTextField
                  v-model="payeePix"
                  :label="`Chave Pix do ${payeeKindLabel}`"
                  placeholder="CPF, e-mail, telefone ou chave aleatória"
                  :disabled="!hasPayee"
                  :hint="hasPayee ? `Fica salva no cadastro e vale para todas as contas deste ${payeeKindLabel}.` : `Escolha o ${payeeKindLabel} primeiro.`"
                  persistent-hint
                >
                  <template #append-inner>
                    <IconBtn
                      v-if="payeePix"
                      size="small"
                      aria-label="Copiar chave Pix"
                      @click="copyPayeePix"
                    >
                      <VIcon icon="lucide-copy" />
                    </IconBtn>
                  </template>
                </VTextField>
              </VCol>
              <VCol
                cols="12"
                md="6"
              >
                <VTextField
                  v-model="editing.description"
                  label="Descrição"
                  :rules="[requiredRule]"
                />
              </VCol>
              <VCol
                cols="12"
                md="4"
              >
                <MoneyField
                  v-model="editing.amount"
                  :label="installmentMode && installmentAmountMode === 'total' ? 'Valor total' : installmentMode ? 'Valor de cada parcela' : 'Valor'"
                  required
                />
              </VCol>
              <VCol
                cols="12"
                md="4"
              >
                <VTextField
                  v-model="editing.dueDate"
                  label="Vencimento"
                  type="date"
                  :rules="[requiredRule]"
                />
              </VCol>
              <VCol
                cols="12"
                md="4"
              >
                <VTextField
                  v-model="editing.competenceDate"
                  label="Competência"
                  type="date"
                />
              </VCol>
              <VCol
                cols="12"
                md="6"
              >
                <VSelect
                  v-model="editing.categoryId"
                  label="Categoria"
                  :items="categoryOptions"
                  clearable
                />
              </VCol>
              <VCol
                cols="12"
                md="6"
              >
                <VSelect
                  v-model="editing.costCenterId"
                  label="Centro de custo"
                  :items="costCenterOptions"
                  clearable
                />
              </VCol>
              <VCol
                cols="12"
                md="6"
              >
                <VSelect
                  v-model="editing.recurrence"
                  label="Recorrência"
                  :items="recurrenceOptions"
                />
              </VCol>
              <VCol
                cols="12"
                md="6"
              >
                <VCombobox
                  v-model="editing.account"
                  label="Conta"
                  :items="accountOptions"
                  clearable
                  hint="De qual conta sai o dinheiro. Pode digitar uma nova."
                  persistent-hint
                />
              </VCol>
              <VCol
                cols="12"
                md="6"
              >
                <VSelect
                  v-model="editing.paymentMethod"
                  label="Forma de pagamento"
                  :items="methodOptions"
                  clearable
                />
              </VCol>
              <VCol
                cols="12"
                md="6"
              >
                <VTextField
                  v-model="proofLink"
                  label="Link externo (opcional)"
                  placeholder="https://..."
                />
              </VCol>
              <VCol
                cols="12"
                md="6"
              >
                <AttachmentField
                  ref="boletoField"
                  entity-type="payable"
                  :entity-id="editing.id"
                  kind="boleto"
                  label="Anexar boleto"
                />
              </VCol>
              <VCol
                cols="12"
                md="6"
              >
                <AttachmentField
                  ref="proofField"
                  entity-type="payable"
                  :entity-id="editing.id"
                  kind="comprovante"
                  label="Anexar comprovante ou nota"
                  :reference="attachmentReference"
                  @deleted="onProofDeleted"
                />
              </VCol>
              <VCol
                v-if="!editing.id"
                cols="12"
              >
                <VCheckbox
                  v-model="installmentMode"
                  label="Parcelar esta conta"
                />
                <div
                  v-if="installmentMode"
                  class="d-flex flex-wrap gap-4 align-center"
                >
                  <VTextField
                    v-model.number="installmentCount"
                    label="Número de parcelas (mensais)"
                    type="number"
                    min="2"
                    max="120"
                    style="max-inline-size: 220px;"
                  />
                  <VBtnToggle
                    v-model="installmentAmountMode"
                    class="account-dialog__choice-toggle"
                    color="primary"
                    mandatory
                    variant="outlined"
                    aria-label="O valor digitado é"
                  >
                    <VBtn value="total">
                      Valor é o total
                    </VBtn>
                    <VBtn value="each">
                      Valor é de cada parcela
                    </VBtn>
                  </VBtnToggle>
                </div>
                <VTable
                  v-if="installmentPreview.length"
                  density="compact"
                  fixed-header
                  :height="installmentPreview.length > 6 ? 320 : undefined"
                  class="mt-3 installment-preview"
                >
                  <thead>
                    <tr>
                      <th>Parcela</th>
                      <th>Vencimento</th>
                      <th class="text-end">
                        Valor
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="item in installmentPreview"
                      :key="item.installmentNumber"
                    >
                      <td>{{ item.installmentNumber }}/{{ item.totalInstallments }}</td>
                      <td>
                        <div class="d-flex align-center gap-1">
                          <VTextField
                            :model-value="item.dueDate"
                            type="date"
                            density="compact"
                            variant="plain"
                            hide-details
                            :aria-label="`Vencimento da parcela ${item.installmentNumber}`"
                            @update:model-value="value => setInstallmentDueDate(item.installmentNumber, value)"
                          />
                          <IconBtn
                            v-if="installmentDueDates[item.installmentNumber]"
                            size="x-small"
                            title="Voltar ao vencimento automático"
                            @click="resetInstallmentDueDate(item.installmentNumber)"
                          >
                            <VIcon
                              icon="lucide-undo-2"
                              size="16"
                            />
                          </IconBtn>
                        </div>
                      </td>
                      <td class="text-end tabular-nums">
                        {{ formatBRL(item.amount) }}
                      </td>
                    </tr>
                  </tbody>
                  <tfoot>
                    <tr>
                      <th colspan="2">
                        Total
                      </th>
                      <th class="text-end tabular-nums">
                        {{ formatBRL(sumMoney(installmentPreview.map(i => i.amount))) }}
                      </th>
                    </tr>
                  </tfoot>
                </VTable>
              </VCol>
              <VCol cols="12">
                <VTextarea
                  v-model="editing.notes"
                  label="Observações"
                  rows="2"
                />
              </VCol>
            </VRow>
          </VForm>
        </VCardText>
        <VCardText class="d-flex justify-end gap-3 pt-0">
          <VBtn
            variant="outlined"
            color="default"
            @click="dialog = false"
          >
            Cancelar
          </VBtn>
          <VBtn
            :loading="saving"
            :disabled="saving"
            @click="save"
          >
            Salvar
          </VBtn>
        </VCardText>
      </VCard>
    </VDialog>

    <!-- Dialog baixa -->
    <SettleDialog
      v-model="payDialog"
      kind="payment"
      :description="payTarget?.description"
      :remaining="payTarget ? payableOutstanding(payTarget) : 0"
      :default-account="payTarget?.account || 'Conta MeMude'"
      :default-method="payTarget?.paymentMethod || 'pix'"
      :accounts="payAccounts"
      :loading="actionLoading"
      ask-next-due
      :current-due-date="payTarget?.dueDate"
      :show-pix="Boolean(payTarget?.supplierId || payTarget?.employeeId)"
      :pix-key="finance.payeePix(payTarget ?? undefined)"
      :pix-holder="finance.payeeName(payTarget ?? undefined)"
      @confirm="doPay"
    >
      <template #extra>
        <AttachmentField
          v-if="payTarget"
          readonly
          class="mb-4"
          entity-type="payable"
          :entity-id="payTarget.id"
          kind="boleto"
          label="Boleto"
        />
        <FileUpload
          v-model="payProof"
          entity-type="payable"
          :entity-id="payTarget?.id ?? ''"
          label="Comprovante do pagamento"
        />
      </template>
    </SettleDialog>

    <ConfirmDialog
      v-model="cancelDialog"
      title="Cancelar conta"
      :message="`Deseja cancelar '${cancelTarget?.description}'?`"
      confirm-text="Cancelar conta"
      confirm-color="error"
      @confirm="doCancel"
    />

    <ConfirmDialog
      v-model="deleteDialog"
      title="Excluir conta permanentemente"
      :message="`A conta '${deleteTarget?.description}' será removida definitivamente. Esta ação só é permitida quando não há baixa, transação, comissão ou outro vínculo. Deseja continuar?`"
      confirm-text="Excluir permanentemente"
      confirm-color="error"
      @confirm="doDelete"
    />
  </div>
</template>
