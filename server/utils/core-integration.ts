import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { Buffer } from 'node:buffer'
import type { H3Event } from 'h3'
import { type SupabaseClient, createClient } from '@supabase/supabase-js'
import { commissionValues, coreCommissionStatus, coreSaleBuyer, saleParts } from '../../utils/coreSaleMapping'
import { type IncrementalCursor, incrementalSince, nextIncrementalCursor } from '../../utils/coreSyncSchedule'
import { syncSaleFinance } from './core-sale-finance'
import { requireCompanyRole } from './security'
import { safeEqual } from './hardening'
import { serviceRoleClient } from './service-client'

export const PORTAL_MEMUDE_COMPANY_ID = '5f82f8ea-a7dd-4e8f-b3a4-6b418740d0c6'
const PAGE_SIZE = 500
const WEBHOOK_TOLERANCE_SECONDS = 300

type Resource = 'corretores' | 'empreendimentos' | 'leads' | 'vendas'
type SyncCounts = Record<Resource, number>

/** Recursos baixados só pelo que mudou (com cópia completa uma vez por dia). */
type IncrementalResource = 'empreendimentos' | 'leads'
const INCREMENTAL_RESOURCES: IncrementalResource[] = ['empreendimentos', 'leads']

export interface SyncCoreOptions {

  /** Início já registrado pela trava (server/utils/core-sync-scheduler.ts). */
  startedAt?: string

  /** Pedido manual: baixa tudo, sem usar o "desde". */
  full?: boolean
}
type CoreSource = SupabaseClient | { apiUrl: string; apiSecret: string }

interface CoreCorretor {
  id: string
  profile_id: string
  creci: string
  cpf: string | null
  status: string | null
  whatsapp: string
  email: string | null
  telefone: string | null
  observacoes: string | null
  deleted_at: string | null
  updated_at: string | null
  profiles?: { first_name?: string | null; last_name?: string | null } | null
}

interface CoreDevelopment {
  id: string
  nome: string
  endereco: string | null
  descricao: string | null
  ativo: boolean | null
  tipo_imovel: string | null
  updated_at: string | null
}

interface CoreLead {
  id: string
  nome: string
  telefone: string
  email: string | null
  empreendimento_id: string | null
  corretor_designado_id: string | null
  observacoes: string | null
  origem: string | null
  status: string | null
  deleted_at: string | null
  updated_at: string | null
}

interface CoreSale {
  id: string
  lead_id: string
  empreendimento_id: string
  corretor_id: string | null
  valor_imovel: number
  comissao_percentual: number
  imposto_percentual?: number | null
  valor_comissao_bruta: number | null
  valor_imposto: number | null
  valor_comissao_liquida: number | null
  valor_corretor: number | null
  valor_memude: number | null
  status: string
  data_venda: string
  data_pagamento: string | null
  observacoes: string | null
  torre?: string | null
  unidade?: string | null
  updated_at: string | null
}

async function coreClient(event: H3Event | undefined) {
  const { data, error } = await serviceRoleClient(event).rpc('get_core_sync_config')
  if (!error && data?.secret)
    return { apiUrl: data.url, apiSecret: data.secret }
  const config = useRuntimeConfig(event)
  if (config.coreApiUrl && config.coreApiSecret)
    return { apiUrl: config.coreApiUrl, apiSecret: config.coreApiSecret }

  if (!config.coreSupabaseUrl || !config.coreSupabaseServiceRoleKey)
    throw createError({ statusCode: 503, message: 'Integração com o MeMude Core ainda não configurada.' })

  return createClient(config.coreSupabaseUrl, config.coreSupabaseServiceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

function isApiSource(source: CoreSource): source is { apiUrl: string; apiSecret: string } {
  return 'apiUrl' in source
}

async function fetchAll<T>(source: CoreSource, table: Resource, select: string, since: string | null = null): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE_SIZE) {
    let page: T[]
    if (isApiSource(source)) {
      // `since` só vai quando existe. Enquanto o Core não o suportar, ele é ignorado e vem tudo.
      const body = JSON.stringify(since ? { resource: table, offset: from, since } : { resource: table, offset: from })
      const timestamp = Math.floor(Date.now() / 1000).toString()

      const response = await fetch(source.apiUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-memude-timestamp': timestamp,
          'x-memude-signature': `sha256=${createHmac('sha256', source.apiSecret).update(`${timestamp}.${body}`).digest('hex')}`,
        },
        body,
        signal: AbortSignal.timeout(30_000),
      })

      const payload = await response.json() as { data?: T[]; error?: string }
      if (!response.ok)
        throw new Error(`Falha ao consultar ${table} no Core: ${payload.error ?? response.statusText}`)
      page = payload.data ?? []
    }
    else {
      let query = source.from(table).select(select)
      if (since)
        query = query.gte('updated_at', since)
      const { data, error } = await query.order('id').range(from, from + PAGE_SIZE - 1)
      if (error)
        throw new Error(`Falha ao consultar ${table} no Core: ${error.message}`)
      page = (data ?? []) as T[]
    }

    rows.push(...page)
    if (page.length < PAGE_SIZE)
      return rows
  }
}

function saleStatus(status: string) {
  if (['cancelada', 'cancelado', 'canceled', 'cancelled'].includes(status))
    return 'cancelled'

  return 'completed'
}

function sourceHash(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

async function markSync(finance: SupabaseClient, resource: Resource, patch: Record<string, unknown>) {
  const { error } = await finance
    .from('integration_sync_state')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('company_id', PORTAL_MEMUDE_COMPANY_ID)
    .eq('source', 'memude_core')
    .eq('resource', resource)

  if (error)
    throw new Error(`Falha ao registrar sincronização de ${resource}: ${error.message}`)
}

async function syncEmployees(core: CoreSource, finance: SupabaseClient) {
  const rows = await fetchAll<CoreCorretor>(
    core,
    'corretores',
    'id,profile_id,creci,cpf,status,whatsapp,email,telefone,observacoes,deleted_at,updated_at,profiles(first_name,last_name)',
  )

  const payload = rows.map(row => ({
    company_id: PORTAL_MEMUDE_COMPANY_ID,
    core_corretor_id: row.id,
    full_name: `${row.profiles?.first_name ?? ''} ${row.profiles?.last_name ?? ''}`.trim() || `Corretor ${row.creci}`,
    email: row.email,
    phone: row.telefone || row.whatsapp,
    document: row.cpf,
    employment_type: 'commission_only',
    status: row.deleted_at || !['ativo', 'active'].includes(String(row.status).toLowerCase()) ? 'inactive' : 'active',
    role_title: `Corretor CRECI ${row.creci}`,
    source: 'memude_core',
    source_updated_at: row.updated_at,
  }))

  if (payload.length) {
    const { error } = await finance.from('employees').upsert(payload, { onConflict: 'company_id,core_corretor_id' })
    if (error)
      throw new Error(`Falha ao sincronizar corretores: ${error.message}`)
  }

  return rows.length
}

async function syncDevelopments(core: CoreSource, finance: SupabaseClient, since: string | null) {
  const rows = await fetchAll<CoreDevelopment>(
    core,
    'empreendimentos',
    'id,nome,endereco,descricao,ativo,tipo_imovel,updated_at',
    since,
  )

  const payload = rows.map(row => ({
    company_id: PORTAL_MEMUDE_COMPANY_ID,
    core_empreendimento_id: row.id,
    name: row.nome,
    address: row.endereco,
    type: 'launch',
    is_active: row.ativo !== false,
    notes: [row.tipo_imovel, row.descricao].filter(Boolean).join(' — ') || null,
    source: 'memude_core',
    source_updated_at: row.updated_at,
  }))

  if (payload.length) {
    const { error } = await finance.from('developments').upsert(payload, { onConflict: 'company_id,core_empreendimento_id' })
    if (error)
      throw new Error(`Falha ao sincronizar empreendimentos: ${error.message}`)
  }

  return rows.length
}

async function syncClients(core: CoreSource, finance: SupabaseClient, since: string | null) {
  const rows = await fetchAll<CoreLead>(
    core,
    'leads',
    'id,nome,telefone,email,empreendimento_id,corretor_designado_id,observacoes,origem,status,deleted_at,updated_at',
    since,
  )

  const payload = rows.map(row => ({
    company_id: PORTAL_MEMUDE_COMPANY_ID,
    core_lead_id: row.id,
    name: row.nome,
    email: row.email,
    phone: row.telefone,
    notes: [row.origem && `Origem: ${row.origem}`, row.status && `Status Core: ${row.status}`, row.observacoes].filter(Boolean).join(' — ') || null,
    is_active: !row.deleted_at,
    source: 'memude_core',
    source_updated_at: row.updated_at,
  }))

  if (payload.length) {
    const { error } = await finance.from('clients').upsert(payload, { onConflict: 'company_id,core_lead_id' })
    if (error)
      throw new Error(`Falha ao sincronizar leads: ${error.message}`)
  }

  return rows.length
}

async function idMap(finance: SupabaseClient, table: 'employees' | 'developments' | 'sales', externalColumn: string) {
  const result = new Map<string, string>()
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await finance.from(table).select(`id,${externalColumn}`)
      .eq('company_id', PORTAL_MEMUDE_COMPANY_ID).order('id').range(offset, offset + PAGE_SIZE - 1)

    if (error)
      throw new Error(`Falha ao resolver refer�ncias de ${table}: ${error.message}`)
    const rows = (data ?? []) as unknown as Array<Record<string, unknown>>
    for (const row of rows)
      result.set(String(row[externalColumn]), String(row.id))
    if (rows.length < PAGE_SIZE)
      return result
  }
}

// Nome de cada registro do Core já espelhado aqui (empreendimento, corretor).
async function nameMap(finance: SupabaseClient, table: 'employees' | 'developments', externalColumn: string, nameColumn: string) {
  const result = new Map<string, string>()
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await finance.from(table).select(`${externalColumn},${nameColumn}`)
      .eq('company_id', PORTAL_MEMUDE_COMPANY_ID).not(externalColumn, 'is', null).order('id').range(offset, offset + PAGE_SIZE - 1)

    if (error)
      throw new Error(`Falha ao consultar nomes de ${table}: ${error.message}`)
    const rows = (data ?? []) as unknown as Array<Record<string, unknown>>
    for (const row of rows)
      result.set(String(row[externalColumn]), String(row[nameColumn] ?? ''))
    if (rows.length < PAGE_SIZE)
      return result
  }
}

// Comprador de cada venda: lido dos clientes já espelhados aqui no Financeiro
// (a etapa de leads roda antes). Antes, a lista inteira de leads era baixada
// do Core uma segunda vez só para isso.
async function saleBuyers(finance: SupabaseClient, leadIds: string[]) {
  const result = new Map<string, { nome: string | null; telefone: string | null; email: string | null }>()
  const unique = [...new Set(leadIds.filter(Boolean))]
  for (let offset = 0; offset < unique.length; offset += 100) {
    const { data, error } = await finance.from('clients').select('core_lead_id,name,phone,email')
      .eq('company_id', PORTAL_MEMUDE_COMPANY_ID).in('core_lead_id', unique.slice(offset, offset + 100))

    if (error)
      throw new Error(`Falha ao consultar compradores das vendas: ${error.message}`)
    for (const row of (data ?? []) as Array<Record<string, string | null>>)
      result.set(String(row.core_lead_id), { nome: row.name, telefone: row.phone, email: row.email })
  }

  return result
}

// Vendas excluídas só no Financeiro (integration_ignored_records) não são recriadas,
// igual ao que a função core-sync já faz.
async function ignoredSaleIds(finance: SupabaseClient) {
  const { data, error } = await finance.from('integration_ignored_records').select('core_id')
    .eq('company_id', PORTAL_MEMUDE_COMPANY_ID).eq('source', 'memude_core').eq('resource', 'vendas')

  if (error)
    throw new Error(`Falha ao consultar vendas ignoradas: ${error.message}`)

  return new Set(((data ?? []) as Array<{ core_id: string }>).map(row => String(row.core_id)))
}

async function syncSales(core: CoreSource, finance: SupabaseClient) {
  const ignored = await ignoredSaleIds(finance)

  const exported = await fetchAll<CoreSale>(
    core,
    'vendas',
    'id,lead_id,empreendimento_id,corretor_id,valor_imovel,comissao_percentual,imposto_percentual,valor_comissao_bruta,valor_imposto,valor_comissao_liquida,is_venda_direta,comprovantes,valor_corretor,valor_memude,status,data_venda,data_pagamento,observacoes,torre,unidade,updated_at',
  )

  const rows = exported.filter(row => !ignored.has(row.id))

  const developments = await idMap(finance, 'developments', 'core_empreendimento_id')
  const employees = await idMap(finance, 'employees', 'core_corretor_id')
  const buyerMap = await saleBuyers(finance, rows.map(row => row.lead_id))

  const payload = rows.map(row => ({
    company_id: PORTAL_MEMUDE_COMPANY_ID,
    core_venda_id: row.id,
    core_lead_id: row.lead_id,
    tower: saleParts(row).tower,
    unit_number: saleParts(row).unit,
    ...coreSaleBuyer(buyerMap.get(row.lead_id)),
    core_payload: row,
    development_id: developments.get(row.empreendimento_id) ?? null,
    broker_id: row.corretor_id ? employees.get(row.corretor_id) ?? null : null,
    sale_value: row.valor_imovel,
    sale_date: row.data_venda,
    status: saleStatus(String(row.status).toLowerCase()),
    notes: row.observacoes,
    source: 'memude_core',
    source_updated_at: row.updated_at,
    sync_hash: sourceHash(row),
  }))

  if (payload.length) {
    const { error } = await finance.from('sales').upsert(payload, { onConflict: 'company_id,core_venda_id' })
    if (error)
      throw new Error(`Falha ao sincronizar vendas: ${error.message}`)
  }

  const sales = await idMap(finance, 'sales', 'core_venda_id')

  const commissions = rows.map(row => ({
    company_id: PORTAL_MEMUDE_COMPANY_ID,
    core_venda_id: row.id,
    sale_id: sales.get(row.id) ?? null,

    // Bruta, imposto e líquida pela mesma regra da função core-sync (2 casas).
    total_amount: commissionValues(row).gross,
    tax_amount: commissionValues(row).tax,
    net_amount: commissionValues(row).net,
    receipt_type: 'launch_passthrough',
    status: coreCommissionStatus(row.status),
    notes: 'Comissão sincronizada automaticamente do MeMude Core.',
    source: 'memude_core',
    source_updated_at: row.updated_at,
  }))

  if (commissions.length) {
    const { error } = await finance.from('commissions').upsert(commissions, { onConflict: 'company_id,core_venda_id' })
    if (error)
      throw new Error(`Falha ao sincronizar comissões: ${error.message}`)
  }

  // Contas a receber, repasse e divisão das vendas a partir de 31/10/2026.
  await syncSaleFinance(finance, rows, {
    companyId: PORTAL_MEMUDE_COMPANY_ID,
    saleIds: sales,
    employeeIds: employees,
    buyerNames: new Map([...buyerMap].map(([id, buyer]) => [id, buyer.nome])),
    developmentNames: await nameMap(finance, 'developments', 'core_empreendimento_id', 'name'),
    brokerNames: await nameMap(finance, 'employees', 'core_corretor_id', 'full_name'),
  })

  return rows.length
}

async function incrementalCursors(finance: SupabaseClient) {
  const { data, error } = await finance
    .from('integration_sync_state')
    .select('resource,cursor')
    .eq('company_id', PORTAL_MEMUDE_COMPANY_ID)
    .eq('source', 'memude_core')
    .in('resource', INCREMENTAL_RESOURCES)

  if (error)
    throw new Error(`Falha ao consultar o ponto de partida da sincronização: ${error.message}`)

  const cursors = {} as Record<IncrementalResource, IncrementalCursor>
  for (const row of (data ?? []) as Array<{ resource: IncrementalResource; cursor: IncrementalCursor | null }>)
    cursors[row.resource] = row.cursor ?? {}

  return cursors
}

/**
 * Copia corretores, empreendimentos, leads e vendas do Core para o Financeiro.
 * Não deve ser chamada direto por webhooks: use runCoreSync (core-sync-scheduler),
 * que junta os avisos e garante uma cópia por vez.
 */
export async function syncCore(event?: H3Event, options: SyncCoreOptions = {}) {
  const core = await coreClient(event)
  const finance = serviceRoleClient(event) as unknown as SupabaseClient
  const started = options.startedAt ?? new Date().toISOString()
  const resources: Resource[] = ['corretores', 'empreendimentos', 'leads', 'vendas']
  for (const resource of resources)
    await markSync(finance, resource, { last_started_at: started, last_error: null })

  const counts = {} as SyncCounts
  try {
    const cursors = await incrementalCursors(finance)
    const since = {} as Record<IncrementalResource, string | null>
    for (const resource of INCREMENTAL_RESOURCES)
      since[resource] = incrementalSince(cursors[resource], Date.parse(started), options.full)

    counts.corretores = await syncEmployees(core, finance)
    counts.empreendimentos = await syncDevelopments(core, finance, since.empreendimentos)
    counts.leads = await syncClients(core, finance, since.leads)
    counts.vendas = await syncSales(core, finance)

    const completed = new Date().toISOString()
    for (const resource of resources) {
      const cursor = (INCREMENTAL_RESOURCES as Resource[]).includes(resource)
        ? { cursor: nextIncrementalCursor(cursors[resource as IncrementalResource], started, since[resource as IncrementalResource]) }
        : {}

      await markSync(finance, resource, { last_completed_at: completed, last_success_at: completed, records_processed: counts[resource], last_error: null, ...cursor })
    }

    return { startedAt: started, completedAt: completed, counts, since }
  }
  catch (error) {
    const message = error instanceof Error ? error.message : 'Falha desconhecida na sincronização.'
    for (const resource of resources)
      await markSync(finance, resource, { last_completed_at: new Date().toISOString(), last_error: message })
    throw createError({ statusCode: 502, message })
  }
}

/**
 * Sincronização manual: segredo estático (chamada servidor a servidor) ou
 * super_admin do Portal MeMude, o mesmo perfil que o front libera para a tela
 * /integracao-core (middleware/route-guard.global.ts).
 */
export async function authorizeCoreSync(event: H3Event) {
  const config = useRuntimeConfig(event)
  const supplied = getHeader(event, 'x-integration-secret') || getHeader(event, 'authorization')?.replace(/^Bearer\s+/i, '')
  if (config.integrationSyncSecret && safeEqual(supplied, config.integrationSyncSecret))
    return

  await requireCompanyRole(event, PORTAL_MEMUDE_COMPANY_ID, ['super_admin'])
}

export function verifyCoreWebhook(event: H3Event, rawBody: string) {
  const config = useRuntimeConfig(event)
  const timestamp = getHeader(event, 'x-memude-timestamp') ?? ''
  const signature = getHeader(event, 'x-memude-signature')?.replace(/^sha256=/, '') ?? ''
  const timestampSeconds = Number(timestamp)
  if (!config.coreWebhookSecret || !Number.isFinite(timestampSeconds) || Math.abs(Date.now() / 1000 - timestampSeconds) > WEBHOOK_TOLERANCE_SECONDS)
    return false
  const expected = createHmac('sha256', config.coreWebhookSecret).update(`${timestamp}.${rawBody}`).digest('hex')
  const left = Buffer.from(signature)
  const right = Buffer.from(expected)

  return left.length === right.length && timingSafeEqual(left, right)
}
