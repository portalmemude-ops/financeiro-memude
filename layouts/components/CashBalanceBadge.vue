<script setup lang="ts">
import { useFinanceMetrics } from '@/composables/useFinanceMetrics'

// Saldo em caixa (realizado acumulado) da empresa atual, sempre visível no
// cabeçalho no formato de selo do Connect.
const m = useFinanceMetrics()
const positive = computed(() => m.cashBalance.value >= 0)
</script>

<template>
  <NuxtLink
    to="/contas-bancarias"
    class="cash-badge"
    :class="{ 'cash-badge--negative': !positive }"
    :title="`Saldo em caixa: ${formatBRL(m.cashBalance.value)}`"
  >
    <VIcon
      icon="lucide-wallet"
      size="16"
    />
    <span class="cash-badge__label">Saldo em caixa</span>
    <strong class="tabular-nums">{{ formatBRL(m.cashBalance.value) }}</strong>
  </NuxtLink>
</template>

<style lang="scss" scoped>
.cash-badge {
  display: inline-flex;
  align-items: center;
  border-radius: 9999px;
  background: rgb(var(--v-theme-surface));
  box-shadow: inset 0 0 0 1px rgb(var(--v-theme-grey-200));
  color: rgb(var(--v-theme-primary));
  font-size: 0.8125rem;
  gap: 6px;
  padding-block: 4px;
  padding-inline: 12px;
  text-decoration: none;
  white-space: nowrap;

  &:hover {
    background: rgb(var(--v-theme-accent));
  }
}

.cash-badge__label {
  color: rgb(var(--v-theme-muted-foreground));
  font-weight: 500;
}

.cash-badge--negative {
  background: rgb(var(--v-theme-error-bg));
  color: rgb(var(--v-theme-error));
}
</style>
