<script setup lang="ts">
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'

const appStore = useAppStore()
const auth = useAuthStore()

const initials = computed(() =>
  appStore.currentUser.fullName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0])
    .join('')
    .toUpperCase(),
)
</script>

<template>
  <VMenu
    width="240"
    location="bottom end"
  >
    <template #activator="{ props }">
      <IconBtn
        v-bind="props"
        aria-label="Abrir menu da conta"
      >
        <VAvatar
          size="32"
          class="user-avatar"
        >
          <span>{{ initials || '?' }}</span>
        </VAvatar>
      </IconBtn>
    </template>

    <VList density="comfortable">
      <VListItem>
        <VListItemTitle class="font-weight-bold">
          {{ appStore.currentUser.fullName }}
        </VListItemTitle>
        <VListItemSubtitle>{{ roleLabels[appStore.currentRole] }}</VListItemSubtitle>
      </VListItem>
      <VDivider class="my-1" />
      <VListItem
        to="/minha-conta"
        prepend-icon="lucide-shield-check"
        title="Minha conta e segurança"
      />
      <VListItem
        v-if="!appStore.isBroker"
        to="/notificacoes"
        prepend-icon="lucide-bell"
        title="Notificações"
      />
      <VListItem
        prepend-icon="lucide-log-out"
        title="Sair"
        @click="auth.logout()"
      />
    </VList>
  </VMenu>
</template>

<style scoped>
.user-avatar {
  background: rgb(var(--v-theme-accent));
  color: rgb(var(--v-theme-primary));
  font-size: 12px;
  font-weight: 800;
}
</style>
