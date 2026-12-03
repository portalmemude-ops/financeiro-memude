<script setup lang="ts">
const { state } = useNotify()

const color = computed(() => ({ success: 'success', error: 'error', info: 'primary' })[state.value.tone])
const icon = computed(() => ({ success: 'ri-checkbox-circle-line', error: 'ri-error-warning-line', info: 'ri-information-line' })[state.value.tone])
</script>

<template>
  <VSnackbar
    v-model="state.open"
    :color="color"
    :timeout="state.tone === 'error' ? 8000 : 4000"
    location="bottom end"
    role="status"
    aria-live="polite"
  >
    <div class="d-flex align-center gap-2">
      <VIcon
        :icon="icon"
        size="18"
      />
      <span>{{ state.text }}</span>
    </div>
    <template #actions>
      <VBtn
        variant="text"
        size="small"
        @click="state.open = false"
      >
        Fechar
      </VBtn>
    </template>
  </VSnackbar>
</template>
