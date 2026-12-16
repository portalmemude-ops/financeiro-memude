<!--
  Divisão da comissão: quanto de cada recebimento da construtora foi para o
  corretor e quanto ficou para a imobiliária, e o que cada lado ainda tem a
  receber. Usado nos detalhes da venda (Vendas) e da comissão (Comissões).
-->
<script setup lang="ts">
import { useFinanceStore } from '@/stores/finance'
import type { CommissionSplit } from '@/types/finance'

const props = withDefaults(defineProps<{
  commissionId: string

  /** Mostra o botão de pagar repasse (tela de Comissões). */
  canPay?: boolean
}>(), {
  canPay: false,
})

const emit = defineEmits<{
  pay: [payableId: string]
}>()

const finance = useFinanceStore()

const typeOrder: Record<string, number> = { broker: 0, manager: 1, captador: 2, brokerage: 9 }

const splits = computed(() => [...finance.splitsOf(props.commissionId)]
  .sort((a, b) => (typeOrder[a.beneficiaryType] ?? 5) - (typeOrder[b.beneficiaryType] ?? 5)))

const allocations = computed(() => finance.allocationsOf(props.commissionId))

function splitLabel(sp: CommissionSplit) {
  const name = sp.beneficiaryId ? finance.employeeName(sp.beneficiaryId) : ''

  return name && name !== '—'
    ? `${beneficiaryTypeLabels[sp.beneficiaryType] ?? sp.beneficiaryType} · ${name}`
    : beneficiaryTypeLabels[sp.beneficiaryType] ?? sp.beneficiaryType
}

/** Um recebimento (ou estorno) da construtora, com a parte de cada lado. */
const receipts = computed(() => {
  const bySettlement = new Map<string, { at: string; total: number; parts: Record<string, number> }>()
  for (const a of allocations.value) {
    const row = bySettlement.get(a.settlementId) ?? { at: a.allocatedAt, total: 0, parts: {} }

    row.total = roundMoney(row.total + Number(a.amount))
    row.parts[a.splitId] = roundMoney((row.parts[a.splitId] ?? 0) + Number(a.amount))
    bySettlement.set(a.settlementId, row)
  }

  return [...bySettlement.entries()]
    .map(([id, row]) => ({ id, ...row, reversal: row.total < 0 }))
    .sort((a, b) => a.at.localeCompare(b.at))
})

const receivedBySplit = computed(() => {
  const map: Record<string, number> = {}
  for (const a of allocations.value)
    map[a.splitId] = roundMoney((map[a.splitId] ?? 0) + Number(a.amount))

  return map
})

const totalReceived = computed(() => receipts.value.reduce((s, r) => roundMoney(s + r.total), 0))

function payableOf(sp: CommissionSplit) {
  return sp.payableId ? finance.payables.find(p => p.id === sp.payableId) : undefined
}

function splitStatus(sp: CommissionSplit, received: number, missing: number, payableStatus: string | undefined, paid: number) {
  if (sp.status === 'not_applicable')
    return { label: 'N/A', color: 'default' }

  if (sp.beneficiaryType === 'brokerage') {
    if (sp.status === 'paid' || missing === 0)
      return { label: 'Recebido', color: 'success' }

    return received > 0 ? { label: 'Recebido em parte', color: 'info' } : { label: 'A receber', color: 'warning' }
  }

  if (payableStatus) {
    if (payableStatus === 'paid')
      return { label: 'Pago', color: 'success' }

    return paid > 0 ? { label: 'Pago em parte', color: 'info' } : { label: 'A pagar', color: 'warning' }
  }

  return sp.status === 'paid' ? { label: 'Pago', color: 'success' } : { label: 'Pendente', color: 'warning' }
}

const rows = computed(() => splits.value.map(sp => {
  const received = receivedBySplit.value[sp.id] ?? 0
  const missing = Math.max(roundMoney(sp.amount - received), 0)
  const payable = payableOf(sp)
  const paid = payable ? Number(payable.paidAmount ?? 0) : 0
  const toTransfer = payable ? Math.max(roundMoney(received - paid), 0) : 0

  const status = splitStatus(sp, received, missing, payable?.status, paid)

  return { sp, received, missing, payable, paid, toTransfer, status }
}))
</script>

<template>
  <div>
    <div class="text-overline mb-1">
      Recebimentos da construtora
    </div>
    <VTable
      v-if="receipts.length"
      density="compact"
      class="mb-5"
    >
      <thead>
        <tr>
          <th>Data</th>
          <th class="text-end">
            Recebido
          </th>
          <th
            v-for="sp in splits"
            :key="sp.id"
            class="text-end"
          >
            {{ beneficiaryTypeLabels[sp.beneficiaryType] ?? sp.beneficiaryType }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="r in receipts"
          :key="r.id"
          :class="{ 'text-error': r.reversal }"
        >
          <td>
            {{ formatDate(r.at) }}
            <span
              v-if="r.reversal"
              class="text-caption"
            >· estorno</span>
          </td>
          <td class="text-end">
            {{ formatBRL(r.total) }}
          </td>
          <td
            v-for="sp in splits"
            :key="sp.id"
            class="text-end"
          >
            {{ formatBRL(r.parts[sp.id] ?? 0) }}
          </td>
        </tr>
        <tr
          v-if="receipts.length > 1"
          class="font-weight-medium"
        >
          <td>Total</td>
          <td class="text-end">
            {{ formatBRL(totalReceived) }}
          </td>
          <td
            v-for="row in rows"
            :key="row.sp.id"
            class="text-end"
          >
            {{ formatBRL(row.received) }}
          </td>
        </tr>
      </tbody>
    </VTable>
    <p
      v-else
      class="text-body-2 text-medium-emphasis mb-5"
    >
      Nenhum recebimento da construtora ainda.
    </p>

    <div class="text-overline mb-1">
      Divisão
    </div>
    <VTable density="compact">
      <thead>
        <tr>
          <th>Beneficiário</th>
          <th class="text-end">
            %
          </th>
          <th class="text-end">
            Total
          </th>
          <th class="text-end">
            Recebido
          </th>
          <th class="text-end">
            Falta receber
          </th>
          <th>Situação</th>
          <th v-if="canPay" />
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="row in rows"
          :key="row.sp.id"
        >
          <td>
            {{ splitLabel(row.sp) }}
            <div
              v-if="row.payable && row.received > 0"
              class="text-caption text-medium-emphasis"
            >
              Pago ao corretor {{ formatBRL(row.paid) }}<template v-if="row.toTransfer > 0">
                · a repassar {{ formatBRL(row.toTransfer) }}
              </template>
            </div>
          </td>
          <td class="text-end">
            {{ formatPercent(row.sp.percentage) }}
          </td>
          <td class="text-end">
            {{ formatBRL(row.sp.amount) }}
          </td>
          <td class="text-end">
            {{ formatBRL(row.received) }}
          </td>
          <td class="text-end">
            {{ formatBRL(row.missing) }}
          </td>
          <td>
            <VChip
              size="small"
              label
              :color="row.status.color"
            >
              {{ row.status.label }}
            </VChip>
          </td>
          <td
            v-if="canPay"
            class="text-end"
          >
            <VBtn
              v-if="row.payable && row.payable.status !== 'paid' && row.payable.status !== 'cancelled'"
              size="x-small"
              color="primary"
              variant="tonal"
              @click="emit('pay', row.payable.id)"
            >
              {{ row.paid > 0 ? 'Pagar restante' : 'Pagar repasse' }}
            </VBtn>
          </td>
        </tr>
      </tbody>
    </VTable>
  </div>
</template>
