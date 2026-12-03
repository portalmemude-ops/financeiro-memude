<script setup lang="ts">
import { useAppStore } from '@/stores/app'

// Botão "+" global (cabeçalho): atalhos que abrem a tela certa. Não grava
// nada direto no banco; o cadastro passa pela tela, com as mesmas regras,
// auditoria e atualização da lista.
const app = useAppStore()

const options = [
  { to: '/contas-a-pagar?novo=1', label: 'Nova conta a pagar', icon: 'ri-arrow-up-circle-line' },
  { to: '/contas-a-receber?novo=1', label: 'Nova conta a receber', icon: 'ri-arrow-down-circle-line' },
  { to: '/fornecedores?novo=1', label: 'Novo fornecedor', icon: 'ri-store-2-line' },
  { to: '/colaboradores?novo=1', label: 'Novo colaborador', icon: 'ri-team-line' },
  { to: '/clientes?novo=1', label: 'Novo cliente', icon: 'ri-user-3-line' },
]
</script>

<template>
  <div v-if="app.canManageFinance">
    <VBtn
      icon
      color="primary"
      variant="tonal"
      size="small"
      aria-label="Adicionar"
    >
      <VIcon icon="ri-add-line" />
      <VTooltip
        activator="parent"
        location="bottom"
      >
        Adicionar
      </VTooltip>
      <VMenu
        activator="parent"
        location="bottom end"
        offset="10"
      >
        <VList
          width="240"
          density="comfortable"
        >
          <VListSubheader>Adicionar</VListSubheader>
          <VListItem
            v-for="o in options"
            :key="o.to"
            :to="o.to"
          >
            <template #prepend>
              <VIcon
                :icon="o.icon"
                class="me-2"
              />
            </template>
            <VListItemTitle>{{ o.label }}</VListItemTitle>
          </VListItem>
        </VList>
      </VMenu>
    </VBtn>
  </div>
</template>
