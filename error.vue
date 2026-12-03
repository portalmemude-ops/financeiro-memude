<script setup lang="ts">
import type { NuxtError } from 'nuxt/app'
import logoUrl from '@images/memude-logotipo.svg?url'

defineOptions({ inheritAttrs: false })

const props = defineProps<{ error: NuxtError }>()

const is404 = computed(() => props.error?.statusCode === 404 || props.error?.message?.includes('404'))

// Detalhe técnico só em desenvolvimento; em produção a mensagem é genérica.
const content = computed(() => {
  if (is404.value)
    return { title: 'Página não encontrada', description: 'O endereço não existe ou mudou de lugar.' }
  if (import.meta.dev)
    return { title: props.error?.statusMessage || 'Erro', description: props.error?.message }

  return { title: 'Não foi possível abrir esta página', description: 'Tente de novo em instantes. Se continuar, avise o administrador.' }
})

const goHome = () => clearError({ redirect: '/' })
</script>

<template>
  <NuxtLayout name="blank">
    <main class="error-page">
      <img
        :src="logoUrl"
        alt="MeMude"
        class="error-page__logo"
      >
      <p class="error-page__code">
        {{ props.error?.statusCode || 'Erro' }}
      </p>
      <h1 class="error-page__title">
        {{ content.title }}
      </h1>
      <p class="error-page__text">
        {{ content.description }}
      </p>
      <VBtn
        color="secondary"
        size="large"
        @click="goHome"
      >
        Voltar ao início
      </VBtn>
    </main>
  </NuxtLayout>
</template>

<style lang="scss" scoped>
.error-page {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgb(var(--v-theme-background));
  gap: 8px;
  min-block-size: 100dvh;
  text-align: center;
}

.error-page__logo {
  block-size: 40px;
  margin-block-end: 24px;
}

.error-page__code {
  margin: 0;
  color: rgb(var(--v-theme-secondary));
  font-size: clamp(3rem, 8vw, 5rem);
  font-variant-numeric: tabular-nums;
  font-weight: 800;
  line-height: 1;
}

.error-page__title {
  margin: 0;
  font-size: 1.5rem;
  font-weight: 800;
  letter-spacing: -0.02em;
}

.error-page__text {
  margin: 0 0 16px;
  color: rgb(var(--v-theme-muted-foreground));
  max-inline-size: 28rem;
}
</style>
