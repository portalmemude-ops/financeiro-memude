import { createHash, timingSafeEqual } from 'node:crypto'
import { type PeerCertificate, checkServerIdentity } from 'node:tls'

// ============================================================================
// Regras de segurança "puras" do servidor: sem h3, sem Nitro, sem Supabase.
// Ficam aqui para que os testes (tests/serverSecurity.test.ts) importem direto
// com o tsx, e as rotas/middlewares só repassem os dados da requisição.
// ============================================================================

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

/**
 * Compara segredos sem vazar tempo. Os dois lados passam por SHA-256 antes do
 * timingSafeEqual, então nem o tamanho do segredo influencia o tempo.
 */
export function safeEqual(supplied: string | undefined | null, expected: string | undefined | null) {
  if (!supplied || !expected)
    return false
  const left = createHash('sha256').update(supplied, 'utf8').digest()
  const right = createHash('sha256').update(expected, 'utf8').digest()

  return timingSafeEqual(left, right)
}

/** Mantém só os dígitos (CNPJ/CPF com ou sem máscara). */
export function onlyDigits(value: string | null | undefined) {
  return (value ?? '').replace(/\D/g, '')
}

/** O titular do certificado A1 (CN "...:CNPJ") precisa ser o CNPJ da empresa. */
export function certificateMatchesCnpj(holderDocument: string | null | undefined, companyCnpj: string | null | undefined) {
  const holder = onlyDigits(holderDocument)

  return holder.length === 14 && holder === onlyDigits(companyCnpj)
}

// ---- tamanho do corpo -------------------------------------------------------

export type BodySizeProblem = 'missing' | 'too_large' | null

/** Avalia o Content-Length antes de ler o corpo. */
export function bodySizeProblem(contentLength: string | null | undefined, maxBytes: number): BodySizeProblem {
  const raw = contentLength?.trim()
  if (!raw || !/^\d+$/.test(raw))
    return 'missing'

  return Number(raw) > maxBytes ? 'too_large' : null
}

// ---- tipo de arquivo pelos primeiros bytes -----------------------------------

export interface DetectedFileType {
  mime: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp'
  extension: 'pdf' | 'png' | 'jpg' | 'webp'
}

function startsWith(bytes: Uint8Array, signature: number[], offset = 0) {
  return bytes.length >= offset + signature.length && signature.every((byte, index) => bytes[offset + index] === byte)
}

/**
 * Identifica o arquivo pela assinatura (magic bytes), ignorando o nome e o
 * Content-Type declarados pelo navegador. Devolve null para tipos desconhecidos.
 */
export function detectFileType(bytes: Uint8Array): DetectedFileType | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2D])) // %PDF-
    return { mime: 'application/pdf', extension: 'pdf' }
  if (startsWith(bytes, [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))
    return { mime: 'image/png', extension: 'png' }
  if (startsWith(bytes, [0xFF, 0xD8, 0xFF]))
    return { mime: 'image/jpeg', extension: 'jpg' }
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) // RIFF....WEBP
    return { mime: 'image/webp', extension: 'webp' }

  return null
}

// ---- caminho de anexo legado --------------------------------------------------

const LEGACY_ENTITY_TYPES = 'payable|receivable|invoice|supplier|employee'

// <empresa>/<tipo>/<registro>/<uuid>.<extensão>, exatamente como o envio antigo
// gravava. "undefined" no registro cobre anexos antigos enviados antes de salvar.
const LEGACY_PATH_RE = new RegExp(
  `^([0-9a-f-]{36})/(?:${LEGACY_ENTITY_TYPES})/(?:[0-9a-f-]{36}|undefined)/[0-9a-f-]{36}\\.[\\p{L}\\p{N}_ -]{1,64}$`,
  'iu',
)

export function isSafeLegacyPath(path: string | undefined, companyId: string | undefined) {
  if (!path || !isUuid(companyId) || path.length > 300)
    return false
  const hasControlChar = [...path].some(char => char.charCodeAt(0) < 0x20)
  if (hasControlChar || path.includes('..') || path.includes('\\') || path.startsWith('/'))
    return false
  const match = LEGACY_PATH_RE.exec(path)

  return Boolean(match) && match![1].toLowerCase() === companyId.toLowerCase()
}

// ---- webhook ----------------------------------------------------------------

/**
 * Id estável para avisos do Core que chegam sem event_id. Mesmo carimbo de
 * tempo + mesmo corpo (ou seja, o mesmo envio repetido) geram o mesmo id, então
 * a trava única (source, event_id) da tabela integration_events descarta a
 * repetição. Formato UUID (versão 8, "personalizado") porque a coluna é uuid.
 */
export function deriveWebhookEventId(timestamp: string, rawBody: string) {
  const hex = createHash('sha256').update(`${timestamp}.${rawBody}`, 'utf8').digest('hex').slice(0, 32).split('')

  hex[12] = '8'
  hex[16] = ((Number.parseInt(hex[16], 16) & 0x3) | 0x8).toString(16)

  const value = hex.join('')

  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`
}

// ---- CSRF (checagem de origem) -------------------------------------------------

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/** Rotas chamadas servidor a servidor, com assinatura própria. */
export const ORIGIN_CHECK_EXEMPT_PATHS = new Set(['/api/integrations/core/webhook'])

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]'])

export interface OriginCheckInput {
  method: string
  path: string
  host?: string
  origin?: string
  referer?: string
  secFetchSite?: string
  hasCookie: boolean
  appUrl?: string
  dev?: boolean
}

function hostOf(url: string | undefined) {
  if (!url)
    return null
  try {
    return new URL(url).host.toLowerCase()
  }
  catch {
    return null
  }
}

/**
 * Decide se uma requisição que altera dados pode seguir. Retorna true quando:
 * - o método não altera dados, ou a rota é isenta (webhook assinado);
 * - não há cookie (sem sessão do navegador não há o que forjar);
 * - Origin (ou, na falta dele, Referer) aponta para o próprio host ou APP_URL.
 * Sem Origin e sem Referer (cliente fora do navegador) só bloqueia se o
 * navegador disser, via Sec-Fetch-Site, que a chamada veio de outro site.
 */
export function isSameOriginRequest(input: OriginCheckInput) {
  if (!STATE_CHANGING_METHODS.has(input.method.toUpperCase()))
    return true
  const path = input.path.split('?')[0]
  if (ORIGIN_CHECK_EXEMPT_PATHS.has(path))
    return true
  if (!input.hasCookie)
    return true

  const origin = input.origin?.trim()
  if (origin === 'null')
    return false
  const source = origin || input.referer?.trim()
  if (!source) {
    const site = input.secFetchSite?.toLowerCase()

    return !site || site === 'same-origin' || site === 'none'
  }

  const sourceHost = hostOf(source)
  if (!sourceHost)
    return false

  const allowed = new Set<string>()
  if (input.host)
    allowed.add(input.host.toLowerCase())
  const appHost = hostOf(input.appUrl)
  if (appHost)
    allowed.add(appHost)
  if (allowed.has(sourceHost))
    return true

  // Em desenvolvimento, qualquer porta de localhost vale (nuxt dev, preview, túnel local).
  if (input.dev) {
    const hostname = new URL(source).hostname.toLowerCase()

    return LOCAL_HOSTNAMES.has(hostname) || LOCAL_HOSTNAMES.has(`[${hostname}]`)
  }

  return false
}

// ---- Content-Security-Policy ------------------------------------------------

/**
 * CSP aplicada em todas as respostas. 'unsafe-inline' em script/style é exigido
 * pelo payload inline do Nuxt e pelos estilos inline do Vuetify; o ganho aqui é
 * travar a origem de scripts, conexões, frames e formulários.
 */
export function buildContentSecurityPolicy(options: { dev?: boolean } = {}) {
  const scriptSrc = ['\'self\'', '\'unsafe-inline\'']
  const connectSrc = ['\'self\'', 'https://*.supabase.co', 'wss://*.supabase.co']
  if (options.dev) {
    scriptSrc.push('\'unsafe-eval\'')
    connectSrc.push('ws:', 'wss:')
  }

  return [
    'default-src \'self\'',
    `script-src ${scriptSrc.join(' ')}`,
    'style-src \'self\' \'unsafe-inline\' https://fonts.googleapis.com',
    'font-src \'self\' data: https://fonts.gstatic.com',
    'img-src \'self\' data: blob: https:',
    `connect-src ${connectSrc.join(' ')}`,
    'frame-ancestors \'none\'',
    'base-uri \'self\'',
    'object-src \'none\'',
    'form-action \'self\' https://accounts.google.com',
    'worker-src \'self\' blob:',
  ].join('; ')
}

// ---- TLS do webservice da SEFIN Fortaleza ------------------------------------

/** Hosts da SEFIN Fortaleza para os quais a checagem de hostname pode ser relaxada. */
export const SEFIN_FORTALEZA_HOSTS = new Set([
  'iss.fortaleza.ce.gov.br',
  'isshomo.sefin.fortaleza.ce.gov.br',
])

/** Nomes que o certificado do servidor da SEFIN pode apresentar. */
export const SEFIN_FORTALEZA_CERT_NAMES = [
  'iss.fortaleza.ce.gov.br',
  'isshomo.sefin.fortaleza.ce.gov.br',
  'noticias.sefin.fortaleza.ce.gov.br',
]

/**
 * checkServerIdentity para NFSE_SKIP_SERVER_HOSTNAME_CHECK=1. Só relaxa para os
 * hosts da SEFIN Fortaleza e, mesmo assim, exige que o certificado seja válido
 * para um dos nomes conhecidos da SEFIN. Qualquer outro host segue a checagem
 * padrão do Node. A cadeia continua sendo validada pelo TLS normalmente.
 */
export function sefinServerIdentity(hostname: string, cert: PeerCertificate): Error | undefined {
  const standard = checkServerIdentity(hostname, cert)
  if (!standard || !SEFIN_FORTALEZA_HOSTS.has(hostname.toLowerCase()))
    return standard

  return SEFIN_FORTALEZA_CERT_NAMES.some(name => !checkServerIdentity(name, cert)) ? undefined : standard
}
