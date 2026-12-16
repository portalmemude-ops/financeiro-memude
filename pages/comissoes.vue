<script setup lang="ts">
import { useFinanceStore } from '@/stores/finance'
import { useAppStore } from '@/stores/app'
import { type DateWindow, isWithin } from '@/utils/dateFilter'
import type { Commission, ReceiptMethod } from '@/types/finance'
import type { SettleConfirm } from '@/components/SettleDialog.vue'

const finance = useFinanceStore()
const app = useAppStore()
const notify = useNotify()

useHead({ title: 'Comissões' })

const rows = computed(() => finance.companyCommissions.map(c => {
  const sale = finance.saleById(c.saleId)
  const insts = finance.installmentsOf(c.id)
  const receivedAmount = insts.filter(i => i.status === 'received').reduce((s, i) => s + i.amount, 0)

  return {
    ...c,
    buyer: sale?.buyerName ?? '—',
    development: finance.developmentName(sale?.developmentId),
    broker: finance.employeeName(sale?.brokerId),
    installments: insts.length,
    receivedAmount,
    saleDate: sale?.saleDate ?? c.createdAt,
  }
}))

// 👉 Filtro de período (pela data da venda; afeta KPIs + tabela)
const periodWindow = ref<DateWindow>({ start: null, end: null })

const filteredRows = computed(() =>
  rows.value.filter(r => isWithin(r.saleDate, periodWindow.value)),
)

const totalGenerated = computed(() => filteredRows.value.reduce((s, c) => s + c.totalAmount, 0))
const totalReceived = computed(() => filteredRows.value.reduce((s, c) => s + c.receivedAmount, 0))
const totalPending = computed(() => totalGenerated.value - totalReceived.value)

const totalBrokerPayouts = computed(() =>
  finance.commissionSplits
    .filter(sp => filteredRows.value.some(c => c.id === sp.commissionId) && sp.beneficiaryType === 'broker' && sp.status === 'pending')
    .reduce((s, sp) => s + sp.amount, 0),
)

const headers = [
  { title: 'Venda', key: 'buyer' },
  { title: 'Modelo', key: 'receiptType' },
  { title: 'Comissão total', key: 'totalAmount', align: 'end' as const },
  { title: 'Recebido', key: 'receivedAmount', align: 'end' as const },
  { title: 'Parcelas', key: 'installments', align: 'center' as const },
  { title: 'Status', key: 'status' },
  { title: '', key: 'actions', sortable: false, align: 'end' as const },
]

// 👉 Detalhe
const dialog = ref(false)
const current = ref<Commission | null>(null)

const detail = computed(() => {
  if (!current.value)
    return null
  const sale = finance.saleById(current.value.saleId)

  return {
    commission: current.value,
    sale,
    installments: finance.installmentsOf(current.value.id),
    splits: finance.splitsOf(current.value.id),
  }
})

function openDetail(c: Commission) {
  current.value = c
  dialog.value = true
}

// Receber parcela / pagar repasse passam pela janela de baixa: data, conta,
// forma e confirmação. Nada de mover dinheiro com um clique.
const { accountNames } = useAccountBalances()
const settleOpen = ref(false)
const settleLoading = ref(false)
const settleTarget = ref<{ kind: 'receipt' | 'payment'; id: string; description: string; remaining: number; account?: string; method?: string; dueDate?: string } | null>(null)

function receiveInstallment(receivableId?: string) {
  const r = finance.receivables.find(x => x.id === receivableId)
  if (!r)
    return
  settleTarget.value = { kind: 'receipt', id: r.id, description: r.description, remaining: receivableOutstanding(r) }
  settleOpen.value = true
}

/** Repasse pago em parte: a conta a pagar ligada, para mostrar pago, restante e vencimento. */
function splitPartial(payableId?: string) {
  const p = payableId ? finance.payables.find(x => x.id === payableId) : undefined

  return p?.status === 'partial' ? p : undefined
}
function paySplit(payableId?: string) {
  const p = finance.payables.find(x => x.id === payableId)
  if (!p)
    return
  settleTarget.value = { kind: 'payment', id: p.id, description: p.description, remaining: payableOutstanding(p), account: p.account, method: p.paymentMethod, dueDate: p.dueDate }
  settleOpen.value = true
}

async function confirmSettle(input: SettleConfirm) {
  const target = settleTarget.value
  if (!target)
    return
  settleLoading.value = true
  try {
    if (target.kind === 'receipt') {
      await finance.receiveReceivable(target.id, { amount: input.amount, receivedAt: input.settledAt, method: input.method as ReceiptMethod, account: input.account, notes: input.notes })
      notify.success('Recebimento registrado.')
    }
    else {
      const saved = await finance.payPayable(target.id, { amount: input.amount, settledAt: input.settledAt, method: input.method, account: input.account, nextDueDate: input.nextDueDate })

      notify.success(saved?.status === 'partial'
        ? `Parte do repasse paga. O restante vence em ${formatDate(saved.dueDate)}.`
        : 'Repasse pago.')
    }
    settleOpen.value = false
  }
  catch (err) {
    notify.error(err, 'Não foi possível registrar a baixa.')
  }
  finally {
    settleLoading.value = false
  }
}
</script>

<template>
  <div>
    <AppPageHeader
      title="Comissões"
      subtitle="Motor de comissões — recebimentos, parcelas e repasses"
      icon="lucide-hand-coins"
    />

    <VAlert
      v-if="app.isAgency"
      type="info"
      variant="tonal"
      class="mb-4"
    >
      O motor de comissões é exclusivo da imobiliária.
    </VAlert>

    <template v-else>
      <VRow class="match-height mb-1">
        <VCol
          cols="12"
          sm="6"
          lg="3"
        >
          <KpiCard
            title="Comissões geradas"
            :value="formatBRL(totalGenerated)"
            icon="lucide-circle-dollar-sign"
            color="primary"
          />
        </VCol>
        <VCol
          cols="12"
          sm="6"
          lg="3"
        >
          <KpiCard
            title="Recebido"
            :value="formatBRL(totalReceived)"
            icon="lucide-circle-check"
            color="success"
          />
        </VCol>
        <VCol
          cols="12"
          sm="6"
          lg="3"
        >
          <KpiCard
            title="A receber"
            :value="formatBRL(totalPending)"
            icon="lucide-clock"
            color="warning"
          />
        </VCol>
        <VCol
          cols="12"
          sm="6"
          lg="3"
        >
          <KpiCard
            title="Repasses a pagar"
            :value="formatBRL(totalBrokerPayouts)"
            icon="lucide-forward"
            color="info"
          />
        </VCol>
      </VRow>

      <VCard>
        <VCardText class="d-flex flex-wrap align-center gap-3">
          <PeriodRangeFilter v-model="periodWindow" />
        </VCardText>
        <VDivider />
        <VDataTable
          :headers="headers"
          :items="filteredRows"
          :items-per-page="10"
          item-value="id"
          class="text-no-wrap"
        >
          <template #item.buyer="{ item }">
            <div class="py-2">
              <div class="font-weight-medium">
                {{ item.buyer }}
              </div>
              <div class="text-caption text-disabled">
                {{ item.development }} · {{ item.broker }}
              </div>
            </div>
          </template>
          <template #item.receiptType="{ item }">
            <VChip
              size="small"
              color="primary"
            >
              {{ receiptTypeLabels[item.receiptType] }}
            </VChip>
          </template>
          <template #item.totalAmount="{ item }">
            <span class="font-weight-medium">{{ formatBRL(item.totalAmount) }}</span>
          </template>
          <template #item.receivedAmount="{ item }">
            {{ formatBRL(item.receivedAmount) }}
          </template>
          <template #item.installments="{ item }">
            {{ item.installments }}
          </template>
          <template #item.status="{ item }">
            <StatusChip
              :value="item.status"
              :map="commissionStatusMeta"
            />
          </template>
          <template #item.actions="{ item }">
            <VBtn
              size="small"
              variant="tonal"
              @click="openDetail(item)"
            >
              Detalhes
            </VBtn>
          </template>
        </VDataTable>
      </VCard>

      <!-- Cenários -->
      <VCard
        title="Como funcionam os cenários de recebimento"
        class="mt-6"
      >
        <VCardText>
          <VRow>
            <VCol
              cols="12"
              md="4"
            >
              <div class="font-weight-medium mb-1">
                <VChip
                  size="small"
                  color="primary"
                  class="me-1"
                >
                  1
                </VChip> Lançamento c/ repasse
              </div>
              <p class="text-body-2 text-medium-emphasis mb-0">
                A construtora paga a comissão total ao Portal MeMude (conta a receber). O Portal MeMude retém sua parte e gera uma conta a pagar ao corretor após o recebimento.
              </p>
            </VCol>
            <VCol
              cols="12"
              md="4"
            >
              <div class="font-weight-medium mb-1">
                <VChip
                  size="small"
                  color="primary"
                  class="me-1"
                >
                  2
                </VChip> Avulso consolidado
              </div>
              <p class="text-body-2 text-medium-emphasis mb-0">
                O Portal MeMude recebe do comprador (conta a receber) e repassa a parte do corretor (conta a pagar).
              </p>
            </VCol>
            <VCol
              cols="12"
              md="4"
            >
              <div class="font-weight-medium mb-1">
                <VChip
                  size="small"
                  color="primary"
                  class="me-1"
                >
                  3
                </VChip> Avulso dividido
              </div>
              <p class="text-body-2 text-medium-emphasis mb-0">
                O comprador paga diretamente cada parte. O Portal MeMude registra somente sua parte; a parte do corretor fica informativa, sem conta a pagar.
              </p>
            </VCol>
          </VRow>
        </VCardText>
      </VCard>
    </template>

    <!-- Dialog detalhe -->
    <VDialog
      v-model="dialog"
      max-width="720"
      scrollable
    >
      <VCard v-if="detail">
        <VCardItem>
          <VCardTitle>Comissão — {{ detail.sale?.buyerName }}</VCardTitle>
          <VCardSubtitle>{{ finance.developmentName(detail.sale?.developmentId) }} · {{ receiptTypeLabels[detail.commission.receiptType] }}</VCardSubtitle>
          <template #append>
            <StatusChip
              :value="detail.commission.status"
              :map="commissionStatusMeta"
            />
          </template>
        </VCardItem>
        <VDivider />
        <VCardText>
          <div class="text-overline mb-2">
            Parcelas da comissão (recebimento)
          </div>
          <VTable
            density="compact"
            class="mb-6"
          >
            <thead>
              <tr>
                <th>#</th>
                <th>Valor</th>
                <th>Previsto</th>
                <th>Recebido</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="inst in detail.installments"
                :key="inst.id"
              >
                <td>{{ inst.installmentNumber }}</td>
                <td>{{ formatBRL(inst.amount) }}</td>
                <td>{{ formatDate(inst.expectedDate) }}</td>
                <td>{{ formatDate(inst.receivedDate) }}</td>
                <td>
                  <StatusChip
                    :value="inst.status"
                    :map="installmentStatusMeta"
                  />
                </td>
                <td class="text-end">
                  <VBtn
                    v-if="app.canManageFinance && inst.status !== 'received' && inst.receivableId"
                    size="x-small"
                    color="success"
                    variant="tonal"
                    @click="receiveInstallment(inst.receivableId)"
                  >
                    Receber
                  </VBtn>
                </td>
              </tr>
            </tbody>
          </VTable>

          <div class="text-overline mb-2">
            Divisão (splits)
          </div>
          <VTable density="compact">
            <thead>
              <tr>
                <th>Beneficiário</th>
                <th>%</th>
                <th>Valor</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="sp in detail.splits"
                :key="sp.id"
              >
                <td>
                  {{ beneficiaryTypeLabels[sp.beneficiaryType] }}
                  <span
                    v-if="sp.beneficiaryId"
                    class="text-disabled"
                  >· {{ finance.employeeName(sp.beneficiaryId) }}</span>
                </td>
                <td>{{ formatPercent(sp.percentage) }}</td>
                <td>{{ formatBRL(sp.amount) }}</td>
                <td>
                  <StatusChip
                    :value="sp.status"
                    :map="splitStatusMeta"
                  />
                  <div
                    v-if="splitPartial(sp.payableId)"
                    class="text-caption text-medium-emphasis mt-1"
                  >
                    Pago {{ formatBRL(splitPartial(sp.payableId)!.paidAmount) }} · resta {{ formatBRL(payableOutstanding(splitPartial(sp.payableId)!)) }} · vence {{ formatDate(splitPartial(sp.payableId)!.dueDate) }}
                  </div>
                </td>
                <td class="text-end">
                  <VBtn
                    v-if="app.canManageFinance && sp.status === 'pending' && sp.payableId"
                    size="x-small"
                    color="primary"
                    variant="tonal"
                    @click="paySplit(sp.payableId)"
                  >
                    {{ splitPartial(sp.payableId) ? 'Pagar restante' : 'Pagar repasse' }}
                  </VBtn>
                </td>
              </tr>
            </tbody>
          </VTable>
        </VCardText>
        <VDivider />
        <VCardText class="d-flex justify-end">
          <VBtn
            variant="outlined"
            color="default"
            @click="dialog = false"
          >
            Fechar
          </VBtn>
        </VCardText>
      </VCard>
    </VDialog>

    <SettleDialog
      v-model="settleOpen"
      :kind="settleTarget?.kind ?? 'receipt'"
      :title="settleTarget?.kind === 'payment' ? 'Pagar repasse' : 'Receber parcela da comissão'"
      :description="settleTarget?.description"
      :remaining="settleTarget?.remaining ?? 0"
      :default-account="settleTarget?.account || 'Conta MeMude'"
      :default-method="settleTarget?.method || 'pix'"
      :accounts="accountNames"
      :loading="settleLoading"
      :ask-next-due="settleTarget?.kind === 'payment'"
      :current-due-date="settleTarget?.dueDate"
      @confirm="confirmSettle"
    />
  </div>
</template>
