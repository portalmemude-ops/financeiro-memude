// ============================================================================
// Menu lateral: um único mapa de rotas → permissões, usado pelo menu e pela
// guarda de rotas, para que o que aparece e o que abre nunca divirjam.
// Organizado pelo dia a dia da operação financeira (igual ao padrão do Connect:
// itens frequentes soltos, o resto em grupos recolhíveis, sem títulos de seção).
// ============================================================================

export type NavAccess = 'all' | 'finance' | 'manager' | 'superAdmin' | 'realEstate' | 'broker'

export interface NavLink {
  title: string
  icon: string
  to: string
  access: NavAccess[]
}

export interface NavGroup {
  title: string
  icon: string
  children: NavLink[]
}

export type NavEntry = NavLink | NavGroup

export const isNavGroup = (entry: NavEntry): entry is NavGroup => 'children' in entry

export const navigation: NavEntry[] = [
  { title: 'Painel', icon: 'lucide-layout-dashboard', to: '/dashboard', access: ['finance'] },
  { title: 'Portal do corretor', icon: 'lucide-user-round-check', to: '/portal-corretor', access: ['broker', 'realEstate'] },
  { title: 'Contas a pagar', icon: 'lucide-circle-arrow-up', to: '/contas-a-pagar', access: ['finance'] },
  { title: 'Contas a receber', icon: 'lucide-circle-arrow-down', to: '/contas-a-receber', access: ['finance'] },
  { title: 'Fluxo de caixa', icon: 'lucide-chart-line', to: '/fluxo-de-caixa', access: ['finance'] },
  { title: 'Contas e saldos', icon: 'lucide-landmark', to: '/contas-bancarias', access: ['finance'] },
  {
    title: 'Comercial',
    icon: 'lucide-house',
    children: [
      { title: 'Vendas', icon: 'lucide-handshake', to: '/vendas', access: ['realEstate'] },
      { title: 'Comissões', icon: 'lucide-hand-coins', to: '/comissoes', access: ['realEstate', 'manager'] },
      { title: 'Empreendimentos', icon: 'lucide-building-2', to: '/empreendimentos', access: ['realEstate', 'manager'] },
      { title: 'Funil de vendas', icon: 'lucide-filter', to: '/funil', access: ['realEstate'] },
    ],
  },
  {
    title: 'Fiscal e relatórios',
    icon: 'lucide-chart-column',
    children: [
      { title: 'Notas fiscais', icon: 'lucide-file-text', to: '/notas-fiscais', access: ['finance'] },
      { title: 'Relatórios', icon: 'lucide-chart-pie', to: '/relatorios', access: ['finance'] },
      { title: 'Consolidado', icon: 'lucide-layers', to: '/dashboard-consolidado', access: ['superAdmin'] },
    ],
  },
  {
    title: 'Cadastros',
    icon: 'lucide-folder-open',
    children: [
      { title: 'Clientes', icon: 'lucide-users', to: '/clientes', access: ['finance'] },
      { title: 'Fornecedores', icon: 'lucide-store', to: '/fornecedores', access: ['finance'] },
      { title: 'Colaboradores', icon: 'lucide-id-card', to: '/colaboradores', access: ['finance'] },
      { title: 'Plano de contas', icon: 'lucide-list-tree', to: '/plano-de-contas', access: ['finance'] },
      { title: 'Centros de custo', icon: 'lucide-tag', to: '/centros-de-custo', access: ['finance'] },
    ],
  },
  {
    title: 'Administração',
    icon: 'lucide-settings',
    children: [
      { title: 'Configurações', icon: 'lucide-sliders-horizontal', to: '/configuracoes', access: ['finance'] },
      { title: 'Importador', icon: 'lucide-cloud-upload', to: '/importador', access: ['manager'] },
      { title: 'Auditoria', icon: 'lucide-history', to: '/auditoria', access: ['manager'] },
      { title: 'Integração Core', icon: 'lucide-refresh-ccw', to: '/integracao-core', access: ['superAdmin'] },
    ],
  },
]

export interface NavContext {
  isBroker: boolean
  isReadOnly: boolean
  canManageFinance: boolean
  isSuperAdmin: boolean
  isRealEstate: boolean
}

/**
 * Um item aparece quando TODAS as exigências da lista valem:
 * finance = qualquer perfil que não seja corretor; manager = pode gravar no
 * financeiro; superAdmin; realEstate = empresa imobiliária; broker = corretor
 * (ou gestor, que também acompanha o portal).
 */
export function canAccess(access: NavAccess[], ctx: NavContext): boolean {
  const rules: Record<NavAccess, boolean> = {
    all: true,
    finance: !ctx.isBroker,
    manager: ctx.canManageFinance,
    superAdmin: ctx.isSuperAdmin,
    realEstate: ctx.isRealEstate,
    broker: ctx.isBroker || ctx.canManageFinance,
  }

  return access.every(rule => rules[rule])
}

/** Menu já filtrado pelo perfil; grupo com um item só vira item solto. */
export function visibleNavigation(ctx: NavContext): NavEntry[] {
  return navigation.flatMap<NavEntry>(entry => {
    if (!isNavGroup(entry))
      return canAccess(entry.access, ctx) ? [entry] : []
    const children = entry.children.filter(child => canAccess(child.access, ctx))
    if (children.length === 0)
      return []

    return children.length === 1 ? [children[0]] : [{ ...entry, children }]
  })
}

/** Regra de acesso de uma rota (para a guarda de rotas). */
export function routeAccess(path: string): NavAccess[] | undefined {
  for (const entry of navigation) {
    const links = isNavGroup(entry) ? entry.children : [entry]
    const match = links.find(link => link.to === path)
    if (match)
      return match.access
  }

  return undefined
}
