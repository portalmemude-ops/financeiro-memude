<script setup lang="ts">
import { useTheme } from 'vuetify'

// Alterna claro/escuro e guarda a escolha num cookie, lido pelo plugin do
// Vuetify já na renderização do servidor (a página não pisca ao carregar).
const theme = useTheme()
const saved = useCookie<'light' | 'dark'>('memude-theme', { maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' })
const isDark = computed(() => theme.global.current.value.dark)

function toggle() {
  const next = isDark.value ? 'light' : 'dark'

  theme.global.name.value = next
  saved.value = next
}
</script>

<template>
  <IconBtn
    :aria-label="isDark ? 'Usar tema claro' : 'Usar tema escuro'"
    @click="toggle"
  >
    <VIcon
      :icon="isDark ? 'lucide-sun' : 'lucide-moon'"
      size="20"
    />
    <VTooltip activator="parent">
      {{ isDark ? 'Tema claro' : 'Tema escuro' }}
    </VTooltip>
  </IconBtn>
</template>
