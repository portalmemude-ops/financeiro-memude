<script setup lang="ts">
import { useFinanceStore } from '@/stores/finance'
import { useAppStore } from '@/stores/app'
import { useDb } from '@/composables/useDb'
import type { Client } from '@/types/finance'

const finance = useFinanceStore()
const app = useAppStore()
const db = useDb()
const notify = useNotify()

useHead({ title: 'Clientes' })

const search = ref('')

const filtered = computed(() => finance.companyClients.filter(c =>
  !search.value
  || c.name.toLowerCase().includes(search.value.toLowerCase())
  || (c.document ?? '').includes(search.value)
  || (c.email ?? '').toLowerCase().includes(search.value.toLowerCase()),
))

const headers = [
  { title: 'Nome', key: 'name' },
  { title: 'Documento', key: 'document' },
  { title: 'E-mail', key: 'email' },
  { title: 'Telefone', key: 'phone' },
  { title: 'Cidade', key: 'city' },
]

const dialog = ref(false)
const formRef = ref()
const loading = ref(false)
const form = ref<Partial<Client>>({})

function openNew() {
  form.value = {}
  dialog.value = true
}

// Atalho do "+" do cabeçalho: ?novo=1 abre o cadastro e some da URL.
const route = useRoute()

watch(() => route.query.novo, novo => {
  if (!novo)
    return
  if (app.canManageFinance)
    openNew()
  navigateTo({ query: { ...route.query, novo: undefined } }, { replace: true })
}, { immediate: true })

async function save() {
  const { valid } = await formRef.value.validate()
  if (!valid)
    return
  loading.value = true
  try {
    const saved = await db.createClient(form.value)

    // entra na lista na hora, sem recarregar a página
    finance.clients.unshift(saved)
    notify.success('Cliente cadastrado.')
    dialog.value = false
  }
  catch (err) {
    notify.error(err, 'Não foi possível cadastrar o cliente.')
  }
  finally {
    loading.value = false
  }
}
</script>

<template>
  <div>
    <AppPageHeader
      title="Clientes"
      subtitle="Cadastro de clientes / tomadores"
      icon="lucide-user-round"
    >
      <template #actions>
        <VBtn
          v-if="app.canManageFinance"
          prepend-icon="lucide-plus"
          @click="openNew"
        >
          Novo cliente
        </VBtn>
      </template>
    </AppPageHeader>

    <VCard>
      <VCardText>
        <VTextField
          v-model="search"
          placeholder="Buscar por nome, documento ou e-mail"
          aria-label="Buscar por nome, documento ou e-mail"
          prepend-inner-icon="lucide-search"
          density="compact"
          style="max-inline-size: 360px;"
          clearable
        />
      </VCardText>
      <VDivider />
      <VDataTable
        :headers="headers"
        :items="filtered"
        :items-per-page="10"
        item-value="id"
        class="text-no-wrap"
      >
        <template #item.name="{ item }">
          <span class="font-weight-medium">{{ item.name }}</span>
        </template>
        <template #item.document="{ item }">
          {{ item.document ? formatDocument(item.document) : '—' }}
        </template>
        <template #item.email="{ item }">
          {{ item.email || '—' }}
        </template>
        <template #item.phone="{ item }">
          {{ item.phone ? formatPhone(item.phone) : '—' }}
        </template>
        <template #item.city="{ item }">
          {{ item.city || '—' }}
        </template>
        <template #no-data>
          <div class="text-center py-8 text-disabled">
            Nenhum cliente cadastrado
          </div>
        </template>
      </VDataTable>
    </VCard>

    <VDialog
      v-model="dialog"
      max-width="560"
      persistent
    >
      <VCard>
        <VCardItem>
          <VCardTitle>Novo cliente</VCardTitle>
        </VCardItem>
        <VCardText>
          <VForm
            ref="formRef"
            @submit.prevent="save"
          >
            <VRow>
              <VCol cols="12">
                <VTextField
                  v-model="form.name"
                  label="Nome / Razão social"
                  :rules="[requiredRule]"
                />
              </VCol>
              <VCol
                cols="12"
                md="6"
              >
                <VTextField
                  v-model="form.document"
                  label="CPF / CNPJ"
                  :rules="[optionalDocumentRule]"
                />
              </VCol>
              <VCol
                cols="12"
                md="6"
              >
                <VTextField
                  v-model="form.phone"
                  label="Telefone"
                />
              </VCol>
              <VCol
                cols="12"
                md="6"
              >
                <VTextField
                  v-model="form.email"
                  label="E-mail"
                  type="email"
                />
              </VCol>
              <VCol
                cols="12"
                md="6"
              >
                <VTextField
                  v-model="form.city"
                  label="Cidade"
                />
              </VCol>
            </VRow>
          </VForm>
        </VCardText>
        <VCardText class="d-flex justify-end gap-3 pt-0">
          <VBtn
            variant="outlined"
            color="default"
            @click="dialog = false"
          >
            Cancelar
          </VBtn>
          <VBtn
            :loading="loading"
            @click="save"
          >
            Salvar
          </VBtn>
        </VCardText>
      </VCard>
    </VDialog>
  </div>
</template>
