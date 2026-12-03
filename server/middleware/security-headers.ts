import { buildContentSecurityPolicy } from '../utils/hardening'

const isDev = process.env.NODE_ENV !== 'production'
const contentSecurityPolicy = buildContentSecurityPolicy({ dev: isDev })

export default defineEventHandler(event => {
  setResponseHeaders(event, {
    'Content-Security-Policy': contentSecurityPolicy,
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  })

  // Respostas da API carregam dados financeiros: nada de cache no navegador ou proxy.
  if (event.path.startsWith('/api/'))
    setResponseHeader(event, 'Cache-Control', 'no-store')

  if (!isDev)
    setResponseHeader(event, 'Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
})
