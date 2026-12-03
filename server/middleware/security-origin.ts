import { isSameOriginRequest } from '../utils/hardening'

// ============================================================================
// Proteção contra CSRF: POST/PUT/PATCH/DELETE com cookie de sessão só passam se
// o Origin (ou o Referer) for o próprio site ou o endereço fixo NUXT_APP_URL.
// O webhook do Core (assinado por HMAC) é isento. Regras em utils/hardening.ts.
// Roda depois de security-headers.ts (ordem alfabética), então o 403 já sai
// com os cabeçalhos de segurança.
// ============================================================================

const isDev = process.env.NODE_ENV !== 'production'

export default defineEventHandler(event => {
  const allowed = isSameOriginRequest({
    method: event.method,
    path: event.path,
    host: getHeader(event, 'host'),
    origin: getHeader(event, 'origin'),
    referer: getHeader(event, 'referer'),
    secFetchSite: getHeader(event, 'sec-fetch-site'),
    hasCookie: Boolean(getHeader(event, 'cookie')),
    appUrl: String(useRuntimeConfig(event).appUrl || ''),
    dev: isDev,
  })

  if (!allowed)
    throw createError({ statusCode: 403, statusMessage: 'Origem não permitida', message: 'Requisição bloqueada: origem não reconhecida. Recarregue a página e tente novamente.' })
})
