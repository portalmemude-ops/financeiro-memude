<!-- Chave Pix de quem vai receber, com botão de copiar. -->
<script setup lang="ts">
const props = defineProps<{ pixKey?: string; holder?: string }>()

const notify = useNotify()

async function copy() {
  try {
    await navigator.clipboard.writeText(props.pixKey ?? '')
    notify.success('Chave Pix copiada.')
  }
  catch {
    notify.error('Não foi possível copiar. Selecione a chave e copie manualmente.')
  }
}
</script>

<template>
  <VSheet
    border
    rounded="lg"
    class="pa-3 d-flex align-center gap-3"
  >
    <div class="flex-grow-1">
      <div class="text-caption text-medium-emphasis">
        Chave Pix{{ holder ? ` · ${holder}` : '' }}
      </div>
      <div
        v-if="pixKey"
        class="font-weight-medium text-break"
      >
        {{ pixKey }}
      </div>
      <div
        v-else
        class="text-medium-emphasis"
      >
        Não cadastrada. Informe em “Editar conta”.
      </div>
    </div>
    <IconBtn
      v-if="pixKey"
      aria-label="Copiar chave Pix"
      @click="copy"
    >
      <VIcon icon="lucide-copy" />
      <VTooltip activator="parent">
        Copiar chave Pix
      </VTooltip>
    </IconBtn>
  </VSheet>
</template>
