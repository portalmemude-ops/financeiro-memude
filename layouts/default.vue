<script lang="ts" setup>
import { useDisplay } from 'vuetify'
import logoUrl from '@images/memude-logotipo.svg?url'
import AppNav from '@/layouts/components/AppNav.vue'
import CashBalanceBadge from '@/layouts/components/CashBalanceBadge.vue'
import CompanySelector from '@/layouts/components/CompanySelector.vue'
import NavbarNotifications from '@/layouts/components/NavbarNotifications.vue'
import NavbarThemeSwitcher from '@/layouts/components/NavbarThemeSwitcher.vue'
import QuickAddMenu from '@/layouts/components/QuickAddMenu.vue'
import UserProfile from '@/layouts/components/UserProfile.vue'
import { useAppStore } from '@/stores/app'

// Moldura igual à do MeMude Connect: cabeçalho branco de 64 px com o logotipo
// e "| FINANCEIRO", menu lateral de 240 px e conteúdo sobre o fundo lilás.
// No celular o menu vira uma gaveta de 288 px aberta pelo botão de menu.

const app = useAppStore()
const { mdAndUp } = useDisplay()
const config = useRuntimeConfig()
const drawer = ref(false)

const isDesktop = computed(() => mdAndUp.value)
const homePath = computed(() => app.isBroker ? '/portal-corretor' : '/dashboard')
</script>

<template>
  <VLayout class="app-shell">
    <VAppBar
      height="64"
      flat
      class="app-shell__bar"
    >
      <div class="app-shell__bar-inner">
        <IconBtn
          v-if="!isDesktop"
          aria-label="Abrir menu"
          @click="drawer = true"
        >
          <VIcon icon="lucide-menu" />
        </IconBtn>

        <NuxtLink
          :to="homePath"
          class="app-brand"
          aria-label="MeMude Financeiro, ir para o início"
        >
          <img
            :src="logoUrl"
            alt="MeMude"
            class="app-brand__logo"
          >
          <span
            class="app-brand__divider"
            aria-hidden="true"
          />
          <span class="app-brand__label">Financeiro</span>
        </NuxtLink>

        <CompanySelector class="ms-2 d-none d-md-flex" />
        <CashBalanceBadge
          v-if="!app.isBroker"
          class="ms-2 d-none d-lg-flex"
        />

        <VSpacer />

        <div class="app-shell__actions">
          <QuickAddMenu v-if="app.canManageFinance" />
          <VBtn
            :href="config.public.coreAppUrl"
            target="_blank"
            rel="noopener noreferrer"
            variant="outlined"
            size="small"
            prepend-icon="lucide-external-link"
            class="d-none d-sm-inline-flex"
          >
            MeMude Connect
          </VBtn>
          <NavbarThemeSwitcher />
          <NavbarNotifications />
          <UserProfile />
        </div>
      </div>
    </VAppBar>

    <VNavigationDrawer
      :model-value="isDesktop || drawer"
      :permanent="isDesktop"
      :temporary="!isDesktop"
      :width="isDesktop ? 240 : 288"
      class="app-shell__drawer"
      @update:model-value="drawer = $event"
    >
      <div
        v-if="!isDesktop"
        class="app-shell__drawer-head"
      >
        <img
          :src="logoUrl"
          alt="MeMude"
          class="app-brand__logo"
        >
        <span
          class="app-brand__divider"
          aria-hidden="true"
        />
        <span class="app-brand__label">Financeiro</span>
      </div>
      <CompanySelector
        v-if="!isDesktop"
        class="mx-3 mt-3"
      />
      <AppNav @navigate="drawer = false" />
    </VNavigationDrawer>

    <VMain class="app-shell__main">
      <div class="app-shell__page">
        <slot />
      </div>
    </VMain>
  </VLayout>
</template>

<style lang="scss">
.app-shell {
  min-block-size: 100dvh;
}

.app-shell .app-shell__bar.v-app-bar {
  border-block-end: 1px solid rgb(var(--v-theme-border-soft));
  background: rgb(var(--v-theme-surface));
  color: rgb(var(--v-theme-on-surface));
}

.app-shell__bar-inner {
  display: flex;
  align-items: center;
  block-size: 100%;
  gap: 8px;
  inline-size: 100%;
  padding-inline: 16px;

  @media (min-width: 600px) {
    padding-inline: 24px;
  }

  @media (min-width: 1280px) {
    padding-inline: 32px;
  }
}

.app-shell__actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.app-brand {
  display: flex;
  align-items: center;
  gap: 12px;
  text-decoration: none;
}

.app-brand__logo {
  display: block;
  block-size: 32px;
  inline-size: auto;
}

.app-brand__divider {
  background: rgb(var(--v-theme-divider));
  block-size: 20px;
  inline-size: 1px;
}

.app-brand__label {
  color: rgb(var(--v-theme-primary));
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.app-shell .app-shell__drawer.v-navigation-drawer {
  border-inline-end: 1px solid rgb(var(--v-theme-border-soft));
  background: rgb(var(--v-theme-surface));
}

.app-shell__drawer-head {
  display: flex;
  align-items: center;
  border-block-end: 1px solid rgb(var(--v-theme-border-soft));
  block-size: 64px;
  gap: 12px;
  padding-inline: 24px;
}

.app-shell__main {
  background: rgb(var(--v-theme-background));
}

.app-shell__page {
  padding: 16px;
  margin-inline: auto;
  max-inline-size: 1600px;

  @media (min-width: 600px) {
    padding: 24px;
  }
}

@media (max-width: 599.98px) {
  .app-brand__logo {
    block-size: 28px;
  }

  // No celular o cabeçalho mostra só o símbolo do logo (como no Connect).
  .app-shell__bar .app-brand__divider,
  .app-shell__bar .app-brand__label {
    display: none;
  }

  .app-shell__bar-inner {
    gap: 4px;
    padding-inline: 8px;
  }

  .app-shell__actions {
    gap: 0;
  }
}
</style>
