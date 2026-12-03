<!--
  Campo de dinheiro no formato brasileiro: aceita "1.234,56", "1234,5" ou
  "1234.56" e devolve sempre um número com 2 casas (ou null quando vazio).
-->
<script setup lang="ts">
defineOptions({ inheritAttrs: false })

const props = defineProps<{
  modelValue?: number | null
  label?: string
  required?: boolean

  /** Valor máximo permitido (ex.: o restante de uma conta). */
  max?: number
  allowZero?: boolean
}>()

const emit = defineEmits<{ 'update:modelValue': [value: number | null] }>()

const format = (value?: number | null) =>
  value == null || Number.isNaN(value) ? '' : value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const text = ref(format(props.modelValue))
const focused = ref(false)

watch(() => props.modelValue, value => {
  if (!focused.value)
    text.value = format(value)
})

function onInput(value: string) {
  text.value = value
  emit('update:modelValue', parseMoneyInput(value))
}

function onBlur() {
  focused.value = false
  text.value = format(parseMoneyInput(text.value))
}

const rules = computed(() => [
  (v: string) => !props.required || parseMoneyInput(v) != null || 'Informe o valor',
  (v: string) => {
    const n = parseMoneyInput(v)
    if (n == null)
      return true
    if (n < 0 || (!props.allowZero && n === 0))
      return 'O valor deve ser maior que zero'

    return props.max == null || n <= props.max || `No máximo ${formatBRL(props.max)}`
  },
])
</script>

<template>
  <VTextField
    v-bind="$attrs"
    :model-value="text"
    :label="label"
    prefix="R$"
    inputmode="decimal"
    autocomplete="off"
    class="money-field"
    :rules="rules"
    @update:model-value="onInput"
    @focus="focused = true"
    @blur="onBlur"
  />
</template>

<style scoped>
.money-field :deep(input) {
  font-variant-numeric: tabular-nums;
}
</style>
