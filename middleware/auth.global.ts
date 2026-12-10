// ============================================================================
// Proteção de rota: usuários não autenticados só acessam login/register.
// O estado de autenticação vem da sessão do Supabase (useSupabaseUser),
// restaurada do cookie tanto no SSR quanto no cliente.
// ============================================================================

const publicPages = new Set(['/login', '/register', '/aceitar-convite', '/esqueci-senha', '/redefinir-senha'])

// Abertas também com sessão: quem chega pelo link de convite ou de nova senha
// já está conectado e precisa ficar na tela para definir a senha.
const linkLandingPages = new Set(['/aceitar-convite', '/redefinir-senha'])

export default defineNuxtRouteMiddleware(async to => {
  const user = useSupabaseUser()

  if (!user.value && !publicPages.has(to.path))
    return navigateTo('/login')

  if (!user.value)
    return

  // Verificação em duas etapas ativada e código ainda não digitado nesta
  // sessão: só a tela de login (etapa do código) fica acessível.
  const nuxtApp = useNuxtApp()
  const pending = await pendingMfaFactor().catch(() => null)
  if (pending) {
    if (to.path === '/login')
      return
    const target = to.path === '/redefinir-senha' ? '/login?next=/redefinir-senha' : '/login'

    return nuxtApp.runWithContext(() => navigateTo(target))
  }

  if (publicPages.has(to.path) && !linkLandingPages.has(to.path))
    return nuxtApp.runWithContext(() => navigateTo('/dashboard'))
})
