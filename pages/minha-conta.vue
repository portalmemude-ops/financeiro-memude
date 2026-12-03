<script setup lang="ts">
import { useAppStore } from '@/stores/app'

useHead({ title: 'Minha conta' })

const app = useAppStore()
const notify = useNotify()

const loading = ref(true)
const factors = ref<MfaFactor[]>([])
const enrollment = ref<MfaEnrollment | null>(null)
const code = ref('')
const busy = ref(false)
const confirmRemove = ref(false)

const activeFactor = computed(() => factors.value.find(f => f.status === 'verified'))

async function refresh() {
  loading.value = true
  try {
    factors.value = await listTotpFactors()
  }
  catch (error) {
    notify.error(error, 'Não foi possível consultar a verificação em duas etapas.')
  }
  finally {
    loading.value = false
  }
}

async function start() {
  busy.value = true
  try {
    enrollment.value = await startTotpEnrollment()
    code.value = ''
  }
  catch (error) {
    notify.error(error, 'Não foi possível iniciar a ativação. Tente novamente em instantes.')
  }
  finally {
    busy.value = false
  }
}

async function confirm() {
  if (!enrollment.value || code.value.replace(/\D/g, '').length !== 6)
    return
  busy.value = true
  try {
    await verifyTotp(enrollment.value.factorId, code.value)
    enrollment.value = null
    notify.success('Verificação em duas etapas ativada. Nos próximos acessos o código será pedido depois da senha.')
    await refresh()
  }
  catch (error) {
    notify.error(error)
  }
  finally {
    busy.value = false
  }
}

async function remove() {
  if (!activeFactor.value)
    return
  busy.value = true
  try {
    await removeTotp(activeFactor.value.id)
    notify.success('Verificação em duas etapas desativada.')
    await refresh()
  }
  catch (error) {
    notify.error(error, 'Não foi possível desativar. Saia, entre de novo com o código e tente outra vez.')
  }
  finally {
    busy.value = false
  }
}

async function copySecret() {
  if (!enrollment.value)
    return
  try {
    await navigator.clipboard.writeText(enrollment.value.secret)
    notify.info('Chave copiada.')
  }
  catch {
    notify.info('Não foi possível copiar; selecione a chave e copie manualmente.')
  }
}

onMounted(refresh)
</script>

<template>
  <div class="account-page">
    <AppPageHeader
      title="Minha conta"
      subtitle="Seus dados de acesso e a verificação em duas etapas"
    />

    <VRow>
      <VCol
        cols="12"
        md="5"
      >
        <VCard>
          <VCardItem>
            <VCardTitle>Dados de acesso</VCardTitle>
          </VCardItem>
          <VCardText>
            <dl class="account-data">
              <dt>Nome</dt>
              <dd>{{ app.currentUser.fullName || '—' }}</dd>
              <dt>E-mail</dt>
              <dd>{{ app.currentUser.email || '—' }}</dd>
              <dt>Perfil</dt>
              <dd>{{ roleLabels[app.currentRole] }}</dd>
              <dt>Empresa</dt>
              <dd>{{ app.currentCompany.tradeName || '—' }}</dd>
            </dl>
            <p class="text-body-2 text-muted mt-4 mb-0">
              Para trocar e-mail, senha ou perfil, fale com o administrador do sistema.
            </p>
          </VCardText>
        </VCard>
      </VCol>

      <VCol
        cols="12"
        md="7"
      >
        <VCard>
          <VCardItem>
            <VCardTitle>Verificação em duas etapas</VCardTitle>
            <VCardSubtitle>Opcional. Protege sua conta mesmo se a senha vazar.</VCardSubtitle>
            <template #append>
              <VChip
                v-if="!loading"
                :color="activeFactor ? 'success' : 'default'"
                variant="tonal"
              >
                {{ activeFactor ? 'Ativada' : 'Desativada' }}
              </VChip>
            </template>
          </VCardItem>

          <VCardText v-if="loading">
            <VSkeletonLoader type="paragraph" />
          </VCardText>

          <VCardText v-else-if="activeFactor">
            <p>
              A cada acesso, depois da senha, o MeMude Financeiro pede o código de 6 dígitos do seu aplicativo autenticador.
            </p>
            <p class="text-body-2 text-muted">
              Ativada em {{ formatDate(activeFactor.createdAt) }}.
            </p>
            <VBtn
              variant="outlined"
              color="error"
              :loading="busy"
              prepend-icon="lucide-shield-off"
              @click="confirmRemove = true"
            >
              Desativar
            </VBtn>
          </VCardText>

          <VCardText v-else-if="enrollment">
            <ol class="mfa-steps">
              <li>Abra o aplicativo autenticador no celular (Google Authenticator, Microsoft Authenticator ou outro).</li>
              <li>Toque em adicionar conta e leia o QR Code abaixo.</li>
              <li>Digite o código de 6 dígitos que aparecer no aplicativo.</li>
            </ol>
            <div class="mfa-enroll">
              <img
                :src="enrollment.qrCode"
                alt="QR Code para o aplicativo autenticador"
                class="mfa-enroll__qr"
                width="176"
                height="176"
              >
              <div class="mfa-enroll__form">
                <p class="text-body-2 text-muted mb-1">
                  Não consegue ler? Digite esta chave no aplicativo:
                </p>
                <div class="d-flex align-center gap-2 mb-4">
                  <code class="mfa-enroll__secret">{{ enrollment.secret }}</code>
                  <IconBtn
                    size="small"
                    aria-label="Copiar chave"
                    @click="copySecret"
                  >
                    <VIcon
                      icon="lucide-copy"
                      size="16"
                    />
                  </IconBtn>
                </div>
                <VForm @submit.prevent="confirm">
                  <VTextField
                    v-model="code"
                    label="Código de 6 dígitos"
                    inputmode="numeric"
                    autocomplete="one-time-code"
                    maxlength="7"
                    autofocus
                  />
                  <div class="d-flex flex-wrap gap-2 mt-4">
                    <VBtn
                      type="submit"
                      :loading="busy"
                      :disabled="code.replace(/\D/g, '').length !== 6"
                    >
                      Confirmar e ativar
                    </VBtn>
                    <VBtn
                      variant="outlined"
                      color="default"
                      @click="enrollment = null"
                    >
                      Cancelar
                    </VBtn>
                  </div>
                </VForm>
              </div>
            </div>
          </VCardText>

          <VCardText v-else>
            <p>
              Com a verificação ativada, além da senha você digita um código que muda a cada 30 segundos no seu celular. Ninguém entra só com a senha.
            </p>
            <VBtn
              :loading="busy"
              prepend-icon="lucide-shield-check"
              @click="start"
            >
              Ativar verificação em duas etapas
            </VBtn>
          </VCardText>
        </VCard>
      </VCol>
    </VRow>

    <ConfirmDialog
      v-model="confirmRemove"
      title="Desativar verificação em duas etapas"
      message="Sua conta volta a entrar só com a senha. Deseja continuar?"
      confirm-text="Desativar"
      confirm-color="error"
      @confirm="remove"
    />
  </div>
</template>

<style lang="scss" scoped>
.account-data {
  display: grid;
  gap: 8px 16px;
  grid-template-columns: 6rem minmax(0, 1fr);
  margin: 0;

  dt {
    color: rgb(var(--v-theme-muted-foreground));
    font-weight: 600;
  }

  dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
}

.mfa-steps {
  margin-block: 0 16px;
  padding-inline-start: 1.25rem;

  li {
    margin-block-end: 4px;
  }
}

.mfa-enroll {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 24px;
}

.mfa-enroll__qr {
  padding: 8px;
  border: 1px solid rgb(var(--v-theme-grey-200));
  border-radius: 16px;
  background: #fff;
}

.mfa-enroll__form {
  flex: 1 1 240px;
  min-inline-size: 0;
}

.mfa-enroll__secret {
  padding: 6px 10px;
  border-radius: 10px;
  background: rgb(var(--v-theme-accent));
  color: rgb(var(--v-theme-primary));
  font-size: 0.8125rem;
  overflow-wrap: anywhere;
}
</style>
