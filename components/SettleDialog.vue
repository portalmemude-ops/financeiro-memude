<!--
  Janela única de baixa (pagamento ou recebimento): valor, data e hora, conta
  e forma. Usada em Contas a Pagar e nas Comissões, para que todo dinheiro
  que entra ou sai do caixa tenha os mesmos dados.
-->
<script setup lang="ts">
export interface SettleConfirm {
  amount: number
  settledAt: string
  method: string
  account: string
  notes?: string
}

const props = withDefaults(defineProps<{
  modelValue: boolean
  kind?: 'payment' | 'receipt'
  title?: string
  description?: string

  /** Quanto ainda falta pagar/receber (limite do valor). */
  remaining: number
  defaultAccount?: string
  defaultMethod?: string
  accounts?: string[]
  loading?: boolean
}>(), {
  kind: 'payment',
  title: undefined,
  description: '',
  defaultAccount: 'Conta MeMude',
  defaultMethod: 'pix',
  accounts: () => [],
  loading: false,
})

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  'confirm': [value: SettleConfirm]
}>()

const methodItems = Object.entries(receiptMethodLabels).map(([value, title]) => ({ title, value }))

const formRef = ref()
const amount = ref<number | null>(null)
const when = ref('')
const method = ref('pix')
const account = ref('')
const notes = ref('')

const accountItems = computed(() => [...new Set([props.defaultAccount, ...props.accounts].filter(Boolean))].sort())
const isPayment = computed(() => props.kind === 'payment')
const heading = computed(() => props.title ?? (isPayment.value ? 'Registrar pagamento' : 'Registrar recebimento'))
const partial = computed(() => amount.value != null && amount.value < props.remaining)

watch(() => props.modelValue, open => {
  if (!open)
    return
  amount.value = props.remaining
  when.value = localDateTimeInput()
  method.value = props.defaultMethod || 'pix'
  account.value = props.defaultAccount || accountItems.value[0] || ''
  notes.value = ''
}, { immediate: true })

async function confirm() {
  const { valid } = await formRef.value.validate()
  if (!valid || amount.value == null)
    return
  emit('confirm', {
    amount: amount.value,
    settledAt: localInputToISO(when.value),
    method: method.value,
    account: account.value.trim(),
    notes: notes.value.trim() || undefined,
  })
}
</script>

<template>
  <VDialog
    :model-value="modelValue"
    max-width="520"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <VCard>
      <VCardItem>
        <VCardTitle>{{ heading }}</VCardTitle>
        <VCardSubtitle v-if="description">
          {{ description }}
        </VCardSubtitle>
      </VCardItem>
      <VCardText>
        <VForm
          ref="formRef"
          @submit.prevent="confirm"
        >
          <VRow>
            <VCol
              cols="12"
              sm="6"
            >
              <MoneyField
                v-model="amount"
                :label="isPayment ? 'Valor pago' : 'Valor recebido'"
                :max="remaining"
                required
                autofocus
              />
            </VCol>
            <VCol
              cols="12"
              sm="6"
            >
              <VTextField
                v-model="when"
                :label="isPayment ? 'Data do pagamento' : 'Data do recebimento'"
                type="datetime-local"
                :rules="[(v: string) => !!v || 'Informe a data']"
              />
            </VCol>
            <VCol
              cols="12"
              sm="6"
            >
              <VCombobox
                v-model="account"
                :items="accountItems"
                label="Conta"
                :rules="[(v: string) => !!v?.trim() || 'Informe a conta']"
              />
            </VCol>
            <VCol
              cols="12"
              sm="6"
            >
              <VSelect
                v-model="method"
                :items="methodItems"
                label="Forma"
              />
            </VCol>
            <VCol cols="12">
              <slot name="extra" />
            </VCol>
          </VRow>
          <VAlert
            v-if="partial"
            type="info"
            variant="tonal"
            density="compact"
            class="mt-2"
          >
            Baixa parcial: ficam {{ formatBRL(subtractMoney(remaining, amount ?? 0)) }} em aberto.
          </VAlert>
        </VForm>
      </VCardText>
      <VCardActions class="px-6 pb-5">
        <VSpacer />
        <VBtn
          variant="outlined"
          color="default"
          @click="emit('update:modelValue', false)"
        >
          Cancelar
        </VBtn>
        <VBtn
          color="primary"
          :loading="loading"
          :disabled="loading"
          @click="confirm"
        >
          {{ isPayment ? 'Confirmar pagamento' : 'Confirmar recebimento' }}
        </VBtn>
      </VCardActions>
    </VCard>
  </VDialog>
</template>
