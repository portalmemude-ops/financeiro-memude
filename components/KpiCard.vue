<!--
  Cartão de indicador do Connect: rótulo pequeno em caixa alta, valor grande
  com números alinhados e um detalhe opcional embaixo. O ícone fica discreto
  no canto; a cor só aparece no valor quando ela tem significado (ex.: vencido).
-->
<script setup lang="ts">
interface Props {
  title: string
  value: string
  icon?: string
  color?: string
  subtitle?: string
  change?: number
  to?: string
}
const props = withDefaults(defineProps<Props>(), { color: 'primary', icon: undefined, subtitle: undefined, change: undefined, to: undefined })

const isPositive = computed(() => Number(props.change) >= 0)
const tone = computed(() => ['error', 'success', 'warning'].includes(props.color) ? props.color : undefined)
</script>

<template>
  <VCard
    class="kpi-card h-100"
    :to="to"
  >
    <VCardText class="pa-4">
      <div class="d-flex align-start justify-space-between gap-2">
        <p class="kpi-card__label">
          {{ title }}
        </p>
        <VIcon
          v-if="icon"
          :icon="icon"
          size="16"
          class="kpi-card__icon"
          :class="tone ? `text-${tone}` : ''"
        />
      </div>
      <p
        class="kpi-card__value tabular-nums"
        :class="tone ? `text-${tone}` : ''"
      >
        {{ value }}
      </p>
      <p
        v-if="subtitle || change !== undefined"
        class="kpi-card__detail"
      >
        <span
          v-if="change !== undefined"
          class="font-weight-medium me-1"
          :class="isPositive ? 'text-success' : 'text-error'"
        >
          <VIcon
            size="14"
            :icon="isPositive ? 'lucide-arrow-up-right' : 'lucide-arrow-down-right'"
          />
          {{ Math.abs(Number(change)) }}%
        </span>
        {{ subtitle }}
      </p>
    </VCardText>
  </VCard>
</template>

<style lang="scss" scoped>
.kpi-card__label {
  margin: 0;
  color: rgb(var(--v-theme-muted-foreground));
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  line-height: 1rem;
  text-transform: uppercase;
}

.kpi-card__icon {
  color: rgb(var(--v-theme-primary));
  opacity: 0.8;
}

.kpi-card__value {
  margin: 6px 0 0;
  color: rgb(var(--v-theme-on-surface));
  font-size: 1.5rem;
  font-weight: 700;
  letter-spacing: -0.01em;
  line-height: 2rem;
  overflow-wrap: anywhere;
}

.kpi-card__detail {
  margin: 2px 0 0;
  color: rgb(var(--v-theme-muted-foreground));
  font-size: 0.75rem;
  line-height: 1rem;
}
</style>
