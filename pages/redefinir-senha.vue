<script setup lang="ts">
definePageMeta({ layout: 'blank' })
useHead({ title: 'Criar nova senha' })

// Destino do link de "Esqueci a senha". Dois formatos:
// - e-mail da MeMude: ?token_hash=...&type=recovery, trocado aqui por uma
//   sessão (funciona em qualquer navegador);
// - e-mail padrão do Supabase: ?code=..., trocado pelo próprio cliente antes
//   da tela montar (só no navegador que fez o pedido).

const supabase = useSupabaseClient()
const user = useSupabaseUser()
const route = useRoute()
const router = useRouter()

const ready = ref(false)
const accountEmail = ref('')
const linkError = ref('')
const password = ref('')
const confirmation = ref('')
const isPasswordVisible = ref(false)
const loading = ref(false)
const error = ref('')
const done = ref(false)

onMounted(async () => {
  const tokenHash = typeof route.query.token_hash === 'string' ? route.query.token_hash : ''

  if (route.query.error || route.query.error_code) {
    linkError.value = 'Este link expirou ou já foi usado.'
  }
  else if (tokenHash && route.query.type === 'recovery') {
    const { data, error: verifyError } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' })
    if (verifyError)
      linkError.value = 'Este link expirou ou já foi usado.'
    else
      accountEmail.value = data.user?.email ?? ''
  }
  else if (user.value) {
    accountEmail.value = String(user.value.email ?? '')
  }

  if (Object.keys(route.query).length)
    router.replace({ query: {} })
  ready.value = true
})

async function onSubmit() {
  error.value = ''
  if (password.value.length < 12) {
    error.value = 'Use uma senha com pelo menos 12 caracteres.'

    return
  }
  if (password.value !== confirmation.value) {
    error.value = 'As senhas não coincidem.'

    return
  }

  loading.value = true
  try {
    const { error: updateError } = await supabase.auth.updateUser({ password: password.value })
    if (updateError)
      throw updateError
    done.value = true
    password.value = ''
    confirmation.value = ''
  }
  catch (caught) {
    error.value = /different from the old/i.test((caught as Error).message)
      ? 'A nova senha precisa ser diferente da anterior.'
      : (caught as Error).message || 'Não foi possível salvar a senha.'
  }
  finally {
    loading.value = false
  }
}

async function enterApp() {
  await navigateTo('/dashboard', { external: true })
}
</script>

<template>
  <AuthCard>
    <h1 class="auth-card__title">
      Criar nova senha
    </h1>

    <div
      v-if="!ready"
      class="d-flex justify-center py-8"
    >
      <VProgressCircular indeterminate />
    </div>

    <template v-else-if="done">
      <VAlert
        type="success"
        variant="tonal"
        class="my-6"
        text="Senha alterada. A partir de agora, entre com a senha nova."
      />
      <VBtn
        block
        size="large"
        color="secondary"
        @click="enterApp"
      >
        Entrar no Financeiro
      </VBtn>
    </template>

    <template v-else-if="!accountEmail">
      <VAlert
        type="warning"
        variant="tonal"
        class="my-6"
      >
        {{ linkError || 'Não foi possível validar o link.' }}
        Peça um link novo na tela de login.
      </VAlert>
      <VBtn
        block
        size="large"
        color="secondary"
        to="/esqueci-senha"
      >
        Pedir um link novo
      </VBtn>
    </template>

    <template v-else>
      <p class="auth-card__subtitle">
        Escolha uma senha nova para <strong>{{ accountEmail }}</strong>.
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
          v-model="password"
          label="Nova senha"
          :type="isPasswordVisible ? 'text' : 'password'"
          autocomplete="new-password"
          hint="Mínimo de 12 caracteres"
          persistent-hint
          :append-inner-icon="isPasswordVisible ? 'lucide-eye-off' : 'lucide-eye'"
          class="mb-4"
          @click:append-inner="isPasswordVisible = !isPasswordVisible"
        />
        <VTextField
          v-model="confirmation"
          label="Confirme a nova senha"
          :type="isPasswordVisible ? 'text' : 'password'"
          autocomplete="new-password"
          class="mb-6"
        />
        <VBtn
          block
          size="large"
          color="secondary"
          type="submit"
          :loading="loading"
        >
          Salvar nova senha
        </VBtn>
      </VForm>
    </template>

    <p class="auth-card__footer">
      <NuxtLink to="/login">
        Voltar para o login
      </NuxtLink>
    </p>
  </AuthCard>
</template>
