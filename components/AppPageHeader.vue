<!--
  Cabeçalho de página do Connect: título de 24 px em negrito, subtítulo
  discreto e ações à direita, alinhadas pela base. No celular as ações
  descem para baixo do título e ocupam a largura toda.
-->
<script setup lang="ts">
interface Props {
  title: string
  subtitle?: string

  /** Mantido por compatibilidade; o padrão do Connect não usa ícone no título. */
  icon?: string
}
defineProps<Props>()
</script>

<template>
  <header class="page-header">
    <div class="page-header__copy">
      <h1 class="page-header__title">
        {{ title }}
      </h1>
      <p
        v-if="subtitle"
        class="page-header__subtitle"
      >
        {{ subtitle }}
      </p>
    </div>
    <div
      v-if="$slots.actions"
      class="page-header__actions"
    >
      <slot name="actions" />
    </div>
  </header>
</template>

<style lang="scss" scoped>
.page-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px 16px;
  margin-block-end: 20px;
}

.page-header__copy {
  min-inline-size: 0;
}

.page-header__title {
  margin: 0;
  color: rgb(var(--v-theme-on-background));
  font-size: 1.5rem;
  font-weight: 700;
  letter-spacing: -0.025em;
  line-height: 2rem;
  overflow-wrap: anywhere;
}

.page-header__subtitle {
  margin: 2px 0 0;
  color: rgb(var(--v-theme-muted-foreground));
  font-size: 0.875rem;
  line-height: 1.25rem;
}

.page-header__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

@media (max-width: 599.98px) {
  .page-header {
    align-items: stretch;
    flex-direction: column;
    margin-block-end: 16px;
  }

  .page-header__actions {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr));
  }

  .page-header__actions :deep(.v-btn) {
    inline-size: 100%;
  }
}
</style>
