<script setup lang="ts">
import logoUrl from '@images/memude-logotipo.svg?url'
import { useAuthStore } from '@/stores/auth'

// Entrada no padrão do MeMude Connect. Depois da senha, quem ativou a
// verificação em duas etapas digita o código do aplicativo autenticador.
// As chamadas de login do Supabase são as mesmas de antes.

definePageMeta({ layout: 'blank' })
useHead({ title: 'Entrar' })

const auth = useAuthStore()

const form = ref({ email: '', password: '' })
const error = ref<string | null>(null)
const loading = ref(false)
const isPasswordVisible = ref(false)

const mfaFactorId = ref<string | null>(null)
const mfaCode = ref('')

async function enterApp() {
  await navigateTo('/dashboard', { external: true })
}

async function onSubmit() {
  error.value = null
  loading.value = true
  try {
    await auth.login(form.value.email, form.value.password)
    mfaFactorId.value = await pendingMfaFactor()
    if (!mfaFactorId.value)
      await enterApp()
  }
  catch (e) {
    error.value = (e as Error).message === 'Invalid login credentials'
      ? 'E-mail ou senha inválidos.'
      : (e as Error).message || 'Não foi possível entrar.'
  }
  finally {
    loading.value = false
  }
}

async function onVerify() {
  if (!mfaFactorId.value)
    return
  error.value = null
  loading.value = true
  try {
    await verifyTotp(mfaFactorId.value, mfaCode.value)
    await enterApp()
  }
  catch (e) {
    error.value = (e as Error).message
    mfaCode.value = ''
  }
  finally {
    loading.value = false
  }
}

// Chegou aqui já com senha conferida (ex.: recarregou a página na etapa do código).
onMounted(async () => {
  if (useSupabaseUser().value)
    mfaFactorId.value = await pendingMfaFactor().catch(() => null)
})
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

      <template v-if="!mfaFactorId">
        <h1 class="auth-card__title">
          Entrar
        </h1>
        <p class="auth-card__subtitle">
          Acesse a gestão financeira do Portal MeMude.
        </p>

        <VForm @submit.prevent="onSubmit">
          <VAlert
            v-if="error"
            type="error"
            density="compact"
            class="mb-4"
            :text="error"
          />
          <VTextField
            v-model="form.email"
            label="E-mail"
            type="email"
            autocomplete="username"
            placeholder="nome@empresa.com.br"
            class="mb-4"
          />
          <VTextField
            v-model="form.password"
            label="Senha"
            :type="isPasswordVisible ? 'text' : 'password'"
            autocomplete="current-password"
            :append-inner-icon="isPasswordVisible ? 'lucide-eye-off' : 'lucide-eye'"
            @click:append-inner="isPasswordVisible = !isPasswordVisible"
          />
          <p class="auth-card__hint">
            Esqueceu a senha? Fale com o administrador.
          </p>
          <VBtn
            block
            size="large"
            color="secondary"
            type="submit"
            :loading="loading"
          >
            Entrar
          </VBtn>
        </VForm>

        <p class="auth-card__footer">
          Precisa de acesso?
          <NuxtLink to="/register">
            Entenda como receber um convite
          </NuxtLink>
        </p>
      </template>

      <template v-else>
        <h1 class="auth-card__title">
          Código de verificação
        </h1>
        <p class="auth-card__subtitle">
          Abra o aplicativo autenticador no celular e digite o código de 6 dígitos do MeMude Financeiro.
        </p>
        <VForm @submit.prevent="onVerify">
          <VAlert
            v-if="error"
            type="error"
            density="compact"
            class="mb-4"
            :text="error"
          />
          <VTextField
            v-model="mfaCode"
            label="Código"
            inputmode="numeric"
            autocomplete="one-time-code"
            maxlength="7"
            autofocus
            class="mb-6"
          />
          <VBtn
            block
            size="large"
            color="secondary"
            type="submit"
            :loading="loading"
            :disabled="mfaCode.replace(/\D/g, '').length !== 6"
          >
            Confirmar
          </VBtn>
        </VForm>
        <p class="auth-card__footer">
          Sem acesso ao celular?
          <a
            href="#"
            @click.prevent="auth.logout()"
          >Sair e falar com o administrador</a>
        </p>
      </template>
    </VCard>
  </main>
</template>

<style lang="scss" scoped>
.auth-page {
  display: grid;
  min-block-size: 100dvh;
  padding: 16px;
  background: rgb(var(--v-theme-background));
  place-items: center;
}

.auth-card {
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
