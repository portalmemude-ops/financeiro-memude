<script setup lang="ts">
definePageMeta({ layout: 'blank' })
useHead({ title: 'Esqueci a senha' })

const supabase = useSupabaseClient()

const email = ref('')
const loading = ref(false)
const error = ref('')
const sent = ref(false)

// O link padrão do Supabase (fluxo PKCE) só abre no navegador que pediu.
const sameBrowser = ref(false)

function friendlyError(caught: { message?: string; status?: number }) {
  if (caught.status === 429 || /rate limit|security purposes/i.test(caught.message ?? ''))
    return 'Muitos pedidos seguidos. Aguarde alguns minutos e tente de novo.'

  return 'Não foi possível enviar o link agora. Tente de novo em instantes.'
}

async function onSubmit() {
  error.value = ''

  const address = email.value.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s.@]+(?:\.[^\s.@]+)+$/.test(address)) {
    error.value = 'Digite um e-mail válido.'

    return
  }

  loading.value = true
  try {
    // O servidor envia o e-mail da MeMude; sem a chave do Resend ele devolve
    // fallback e o link sai pelo e-mail padrão do Supabase.
    const result = await $fetch<{ sent?: boolean; fallback?: boolean }>('/api/auth/recuperar-senha', {
      method: 'POST',
      body: { email: address },
    })

    if (result.fallback) {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(address, {
        redirectTo: `${window.location.origin}/redefinir-senha`,
      })

      if (resetError)
        throw resetError
    }
    sameBrowser.value = Boolean(result.fallback)
    sent.value = true
  }
  catch (caught) {
    error.value = friendlyError(caught as { message?: string; status?: number })
  }
  finally {
    loading.value = false
  }
}
</script>

<template>
  <AuthCard>
    <h1 class="auth-card__title">
      Esqueci a senha
    </h1>

    <template v-if="!sent">
      <p class="auth-card__subtitle">
        Informe o e-mail do seu acesso. Vamos enviar um link para você criar uma senha nova.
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
          v-model="email"
          label="E-mail"
          type="email"
          autocomplete="username"
          placeholder="nome@empresa.com.br"
          autofocus
          class="mb-6"
        />
        <VBtn
          block
          size="large"
          color="secondary"
          type="submit"
          :loading="loading"
        >
          Enviar link
        </VBtn>
      </VForm>
    </template>

    <template v-else>
      <VAlert
        type="success"
        variant="tonal"
        class="my-6"
      >
        Se <strong>{{ email.trim().toLowerCase() }}</strong> tiver acesso ao Financeiro, o link chega em alguns minutos.
        <template v-if="sameBrowser">
          Abra o link <strong>neste mesmo navegador</strong>.
        </template>
        Confira também a caixa de spam.
      </VAlert>
      <VBtn
        block
        variant="tonal"
        @click="sent = false"
      >
        Enviar de novo
      </VBtn>
    </template>

    <p class="auth-card__footer">
      Lembrou a senha?
      <NuxtLink to="/login">
        Voltar para o login
      </NuxtLink>
    </p>
  </AuthCard>
</template>
