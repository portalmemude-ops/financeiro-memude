<script setup lang="ts">
import type { Meta } from '@/utils/labels'

interface Props {
  value: string
  map: Record<string, Meta>
  size?: string
}
const props = withDefaults(defineProps<Props>(), { size: 'small' })

const meta = computed<Meta>(() => props.map[props.value] ?? { label: props.value, color: 'default' })
</script>

<template>
  <VChip
    :color="meta.color"
    :size="size"
    variant="tonal"
    class="status-chip"
  >
    {{ meta.label }}
  </VChip>
</template>
