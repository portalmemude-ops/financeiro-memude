import { Buffer } from 'node:buffer'
import type { H3Event } from 'h3'
import { bodySizeProblem } from './hardening'
import type { Database } from '@/types/database.types'
// eslint-disable-next-line import/extensions
import { serverSupabaseClient, serverSupabaseUser } from '#supabase/server'

export type CompanyRole = 'super_admin' | 'admin' | 'financial' | 'broker' | 'accountant' | 'viewer'

const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>()
const RATE_LIMIT_MAX_KEYS = 10_000

/**
 * Registra no log do servidor o detalhe de uma falha interna. A resposta ao
 * usuário leva só uma mensagem genérica em português (nada de erro do banco).
 */
export function logServerError(context: string, error: unknown) {
  const detail = error instanceof Error
    ? error.message
    : (error && typeof error === 'object' && 'message' in error ? String((error as { message: unknown }).message) : String(error))

  console.error(`[${context}] ${detail}`)
}

/**
 * Identidade do usuário logado, com o id sempre preenchido.
 *
 * Com as chaves novas do Supabase (publishable/secret + JWT assimétrico), o
 * `serverSupabaseUser` devolve os claims do token, onde o identificador vem em
 * `sub` e não em `id`. Ler `user.id` direto resultava em `undefined`, que ia
 * parar na consulta como `user_id=eq.undefined`: o PostgREST respondia 400 e o
 * app traduzia num 500 sem explicação — foi o que quebrou o envio de anexos.
 */
export async function requireAuthenticatedUser(event: H3Event) {
  const claims = await serverSupabaseUser(event) as unknown as (Record<string, unknown> & { id?: string; sub?: string }) | null
  const id = claims?.id || claims?.sub

  if (!claims || !id)
    throw createError({ statusCode: 401, statusMessage: 'Não autenticado', message: 'Faça login para continuar.' })

  return { ...claims, id }
}

/** IP do cliente (atrás do Traefik vem em X-Forwarded-For). Só para limitar taxa. */
export function clientIp(event: H3Event) {
  return getRequestIP(event, { xForwardedFor: true }) || 'desconhecido'
}

/**
 * Lê o corpo cru com teto de tamanho. Recusa pelo Content-Length antes de ler
 * e, quando ele não vem (envio "chunked"), corta a leitura ao passar do teto.
 */
export async function readRawBodyLimited(event: H3Event, maxBytes: number) {
  const tooLarge = () => createError({ statusCode: 413, message: 'Corpo da requisição grande demais.' })
  const problem = bodySizeProblem(getHeader(event, 'content-length'), maxBytes)
  if (problem === 'too_large')
    throw tooLarge()

  let raw: string | undefined
  if (problem === null) {
    raw = await readRawBody(event, 'utf8')
  }
  else {
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of event.node.req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)

      size += buffer.length
      if (size > maxBytes)
        throw tooLarge()
      chunks.push(buffer)
    }
    raw = Buffer.concat(chunks).toString('utf8')
  }

  if (raw && Buffer.byteLength(raw, 'utf8') > maxBytes)
    throw tooLarge()

  return raw ?? ''
}

export async function requireCompanyRole(event: H3Event, companyId: string, allowedRoles: CompanyRole[]) {
  const user = await requireAuthenticatedUser(event)
  const client = await serverSupabaseClient<Database>(event)

  const { data: membership, error: membershipError } = await client
    .from('company_members')
    .select('company_id, role')
    .eq('company_id', companyId)
    .eq('user_id', user.id)
    .maybeSingle()

  if (membershipError) {
    logServerError('autorização', membershipError)
    throw createError({ statusCode: 500, message: 'Não foi possível validar a autorização. Tente novamente.' })
  }
  if (!membership || !allowedRoles.includes(membership.role as CompanyRole))
    throw createError({ statusCode: 403, statusMessage: 'Acesso negado', message: 'Seu perfil não permite esta operação.' })

  const { data: company, error: companyError } = await client
    .from('companies')
    .select('*')
    .eq('id', companyId)
    .single()

  if (companyError || !company)
    throw createError({ statusCode: 404, message: 'Empresa não encontrada.' })

  return { user, client, company, role: membership.role as CompanyRole }
}

/**
 * Exige que o usuário tenha um dos perfis em ALGUMA empresa. Para rotas que não
 * recebem a empresa (ex.: /api/nfse/status, chamada sem parâmetros pelo front).
 */
export async function requireAnyCompanyRole(event: H3Event, allowedRoles: CompanyRole[]) {
  const user = await requireAuthenticatedUser(event)
  const client = await serverSupabaseClient<Database>(event)

  const { data, error } = await client
    .from('company_members')
    .select('company_id')
    .eq('user_id', user.id)
    .in('role', allowedRoles)
    .limit(1)

  if (error) {
    logServerError('autorização', error)
    throw createError({ statusCode: 500, message: 'Não foi possível validar a autorização. Tente novamente.' })
  }
  if (!data?.length)
    throw createError({ statusCode: 403, statusMessage: 'Acesso negado', message: 'Seu perfil não permite esta operação.' })

  return user
}

/**
 * Contenção por processo Nitro. Para múltiplas réplicas, a evolução prevista é
 * mover o contador para Redis sem alterar o contrato dos endpoints.
 */
export function enforceRateLimit(event: H3Event, subject: string, limit: number, windowMs = 60_000) {
  const now = Date.now()
  const route = event.path.split('?')[0]
  const key = `${route}:${subject}`
  const current = rateLimitBuckets.get(key)

  // Limpa janelas vencidas para o mapa não crescer sem limite.
  if (rateLimitBuckets.size > RATE_LIMIT_MAX_KEYS) {
    for (const [bucketKey, bucket] of rateLimitBuckets) {
      if (bucket.resetAt <= now)
        rateLimitBuckets.delete(bucketKey)
    }
  }

  if (!current || current.resetAt <= now) {
    rateLimitBuckets.set(key, { count: 1, resetAt: now + windowMs })

    return
  }

  if (current.count >= limit) {
    const retryAfter = Math.max(1, Math.ceil((current.resetAt - now) / 1000))

    setResponseHeader(event, 'Retry-After', retryAfter)
    throw createError({ statusCode: 429, statusMessage: 'Muitas requisições', message: 'Tente novamente em instantes.' })
  }

  current.count += 1
}
