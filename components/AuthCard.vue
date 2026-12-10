<script setup lang="ts">
import logoUrl from '@images/memude-logotipo.svg?url'
</script>

<template>
  <main class="auth-page">
    <VCard
      class="auth-card"
      max-width="420"
    >
      <div class="auth-card__brand">
        <img
          :src="logoUrl"
          alt="MeMude"
          class="auth-card__logo"
        >
        <span
          class="auth-card__divider"
          aria-hidden="true"
        />
        <span class="auth-card__label">Financeiro</span>
      </div>
      <slot />
    </VCard>
  </main>
</template>

<style lang="scss">
.auth-page {
  display: grid;
  min-block-size: 100dvh;
  padding: 16px;
  background: rgb(var(--v-theme-background));
  place-items: center;
}

.v-card.auth-card {
  padding: 32px 28px;
  border-radius: 22px !important;
  inline-size: 100%;
}

.auth-card__brand {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-block-end: 28px;
}

.auth-card__logo {
  display: block;
  block-size: 36px;
}

.auth-card__divider {
  background: rgb(var(--v-theme-divider));
  block-size: 22px;
  inline-size: 1px;
}

.auth-card__label {
  color: rgb(var(--v-theme-primary));
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.auth-card__title {
  margin: 0;
  font-size: 1.875rem;
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1.1;
}

.auth-card__subtitle {
  margin: 8px 0 24px;
  color: rgb(var(--v-theme-muted-foreground));
}

.auth-card__hint {
  margin: 12px 0 20px;
  color: rgb(var(--v-theme-muted-foreground));
  font-size: 0.8125rem;

  a {
    color: rgb(var(--v-theme-primary));
    font-weight: 600;
  }
}

.auth-card__footer {
  margin: 20px 0 0;
  color: rgb(var(--v-theme-muted-foreground));
  font-size: 0.875rem;
  text-align: center;

  a {
    color: rgb(var(--v-theme-primary));
    font-weight: 600;
  }
}
</style>
