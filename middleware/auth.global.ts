// ============================================================================
// Proteção de rota: usuários não autenticados só acessam login/register.
// O estado de autenticação vem da sessão do Supabase (useSupabaseUser),
// restaurada do cookie tanto no SSR quanto no cliente.
// ============================================================================

const publicPages = new Set(['/login', '/register', '/aceitar-convite'])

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
  if (pending)
    return to.path === '/login' ? undefined : nuxtApp.runWithContext(() => navigateTo('/login'))

  if (publicPages.has(to.path) && to.path !== '/aceitar-convite')
    return nuxtApp.runWithContext(() => navigateTo('/dashboard'))
})
