import { canAccess, routeAccess } from '@/layouts/components/navigation'
import { useAppStore } from '@/stores/app'

// ============================================================================
// Guarda de rota por perfil e empresa. Usa o MESMO mapa do menu lateral
// (layouts/components/navigation.ts), então o que não aparece no menu também
// não abre pelo endereço. A autorização de verdade continua no banco (RLS) e
// nas rotas do servidor; isto evita telas que o perfil não deveria ver.
// ============================================================================

const openPaths = new Set(['/login', '/register', '/aceitar-convite', '/esqueci-senha', '/redefinir-senha', '/sem-acesso', '/minha-conta', '/notificacoes'])

export default defineNuxtRouteMiddleware(to => {
  if (openPaths.has(to.path))
    return

  const access = routeAccess(to.path)
  if (!access)
    return

  const app = useAppStore()

  const ctx = {
    isBroker: app.isBroker,
    isReadOnly: app.isReadOnly,
    canManageFinance: app.canManageFinance,
    isSuperAdmin: app.isSuperAdmin,
    isRealEstate: app.isRealEstate,
  }

  if (canAccess(access, ctx))
    return

  const home = app.isBroker ? '/portal-corretor' : '/dashboard'
  const homeAccess = routeAccess(home)
  if (home === to.path || (homeAccess && !canAccess(homeAccess, ctx)))
    return navigateTo('/sem-acesso')

  return navigateTo(home)
})
