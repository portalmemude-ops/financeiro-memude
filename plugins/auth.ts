import { useAppStore } from '@/stores/app'
import { useFinanceStore } from '@/stores/finance'
import { useAuditStore } from '@/stores/audit'

// ============================================================================
// Hidratação: ao ter um usuário autenticado (Supabase), carrega TODOS os dados
// das empresas dele e popula os stores. Roda no boot e reage a login/logout.
// ============================================================================
export default defineNuxtPlugin(async nuxtApp => {
  const user = useSupabaseUser()
  const app = useAppStore()
  const finance = useFinanceStore()
  const audit = useAuditStore()

  async function hydrate() {
    // Quem ativou a verificação em duas etapas só carrega dados depois do
    // código: até lá o banco nega a leitura e a tela de login pede o código.
    // Depois de um await o Nuxt perde o contexto: tudo que usa composables
    // (Supabase, rota, navegação) roda dentro de runWithContext.
    if (await nuxtApp.runWithContext(() => pendingMfaFactor()).catch(() => null))
      return

    app.setHydrationState(true)
    try {
      const data = await nuxtApp.runWithContext(() => loadAppData())
      if (data) {
        app.hydrate(data)
        finance.hydrate(data.finance)

        // Nas telas de definir senha, a pessoa termina a senha antes de ir para "sem acesso".
        if (data.currentUser.roles.length === 0)
          await nuxtApp.runWithContext(() => ['/sem-acesso', '/aceitar-convite', '/redefinir-senha'].includes(useRoute().path) ? undefined : navigateTo('/sem-acesso'))
      }
      app.setHydrationState(false)
    }
    catch (e) {
      console.error('Falha ao carregar dados do Supabase:', e)
      app.setHydrationState(false, (e as Error).message || 'Não foi possível carregar os dados.')
    }
  }

  if (user.value)
    await hydrate()

  if (import.meta.client) {
    watch(user, async u => {
      if (u) {
        await hydrate()
      }
      else {
        app.reset()
        finance.reset()
        audit.reset()
      }
    })
  }
})
