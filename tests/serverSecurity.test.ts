import assert from 'node:assert/strict'
import type { PeerCertificate } from 'node:tls'
import {
  bodySizeProblem,
  buildContentSecurityPolicy,
  certificateMatchesCnpj,
  deriveWebhookEventId,
  detectFileType,
  isSafeLegacyPath,
  isSameOriginRequest,
  isUuid,
  safeEqual,
  sefinServerIdentity,
} from '../server/utils/hardening'

let checks = 0

const check = (fn: () => void) => {
  fn()
  checks++
}

// ---- comparação de segredo ---------------------------------------------------
check(() => assert.equal(safeEqual('segredo-123', 'segredo-123'), true, 'iguais'))
check(() => assert.equal(safeEqual('segredo-123', 'segredo-124'), false, 'diferentes'))
check(() => assert.equal(safeEqual('curto', 'bem-mais-comprido'), false, 'tamanhos diferentes não lançam erro'))
check(() => assert.equal(safeEqual('', ''), false, 'segredo vazio nunca autoriza'))
check(() => assert.equal(safeEqual(undefined, 'x'), false, 'sem segredo enviado'))
check(() => assert.equal(safeEqual('x', undefined), false, 'sem segredo configurado'))

// ---- checagem de origem (CSRF) ------------------------------------------------
const base = { method: 'POST', path: '/api/storage/upload', host: 'financas.memudecore.com.br', hasCookie: true, appUrl: 'https://financas.memudecore.com.br' }

check(() => assert.equal(isSameOriginRequest({ ...base, origin: 'https://financas.memudecore.com.br' }), true, 'mesmo site'))
check(() => assert.equal(isSameOriginRequest({ ...base, origin: 'https://evil.example' }), false, 'outro site'))
check(() => assert.equal(isSameOriginRequest({ ...base, origin: 'https://core.memudecore.com.br' }), false, 'subdomínio irmão não vale'))
check(() => assert.equal(isSameOriginRequest({ ...base, origin: 'null' }), false, 'Origin null'))
check(() => assert.equal(isSameOriginRequest({ ...base, referer: 'https://financas.memudecore.com.br/contas-a-pagar' }), true, 'sem Origin, Referer do site'))
check(() => assert.equal(isSameOriginRequest({ ...base, referer: 'https://evil.example/x' }), false, 'sem Origin, Referer de fora'))
check(() => assert.equal(isSameOriginRequest({ ...base, secFetchSite: 'cross-site' }), false, 'sem cabeçalhos, mas o navegador diz cross-site'))
check(() => assert.equal(isSameOriginRequest({ ...base }), true, 'cliente fora do navegador sem Origin'))
check(() => assert.equal(isSameOriginRequest({ ...base, host: 'interno:3000', origin: 'https://financas.memudecore.com.br' }), true, 'APP_URL vale mesmo com Host interno'))
check(() => assert.equal(isSameOriginRequest({ ...base, method: 'GET', origin: 'https://evil.example' }), true, 'GET não é checado'))
check(() => assert.equal(isSameOriginRequest({ ...base, hasCookie: false, origin: 'https://evil.example' }), true, 'sem cookie não há sessão a forjar'))
check(() => assert.equal(isSameOriginRequest({ ...base, path: '/api/integrations/core/webhook', origin: 'https://evil.example' }), true, 'webhook assinado é isento'))
check(() => assert.equal(isSameOriginRequest({ ...base, path: '/api/integrations/core/webhook/../sync', origin: 'https://evil.example' }), false, 'isenção é só do caminho exato'))
check(() => assert.equal(isSameOriginRequest({ ...base, method: 'DELETE', origin: 'http://localhost:3000' }), false, 'localhost bloqueado em produção'))
check(() => assert.equal(isSameOriginRequest({ ...base, method: 'DELETE', origin: 'http://localhost:3000', dev: true }), true, 'localhost liberado em dev'))

// ---- tipo de arquivo pelos bytes ------------------------------------------------
const bytes = (...values: number[]) => new Uint8Array([...values, 0, 0, 0, 0])

check(() => assert.deepEqual(detectFileType(new TextEncoder().encode('%PDF-1.7\n')), { mime: 'application/pdf', extension: 'pdf' }))
check(() => assert.deepEqual(detectFileType(bytes(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)), { mime: 'image/png', extension: 'png' }))
check(() => assert.deepEqual(detectFileType(bytes(0xFF, 0xD8, 0xFF, 0xE0)), { mime: 'image/jpeg', extension: 'jpg' }))
check(() => assert.deepEqual(detectFileType(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ')), { mime: 'image/webp', extension: 'webp' }))
check(() => assert.equal(detectFileType(new TextEncoder().encode('<html><script>')), null, 'HTML disfarçado'))
check(() => assert.equal(detectFileType(new TextEncoder().encode('RIFF\0\0\0\0WAVE')), null, 'RIFF que não é WEBP'))
check(() => assert.equal(detectFileType(new Uint8Array([0x25, 0x50])), null, 'arquivo curto demais'))

// ---- tamanho declarado ------------------------------------------------------------
check(() => assert.equal(bodySizeProblem('1024', 2048), null))
check(() => assert.equal(bodySizeProblem('4096', 2048), 'too_large'))
check(() => assert.equal(bodySizeProblem(undefined, 2048), 'missing'))
check(() => assert.equal(bodySizeProblem('12abc', 2048), 'missing', 'valor inválido conta como ausente'))

// ---- caminho de anexo legado ------------------------------------------------------
const company = '5f82f8ea-a7dd-4e8f-b3a4-6b418740d0c6'
const entity = '0b6c1a52-3f43-4c1f-9d0e-1c2b3a4d5e6f'
const file = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d'

check(() => assert.equal(isSafeLegacyPath(`${company}/payable/${entity}/${file}.pdf`, company), true, 'formato do envio antigo'))
check(() => assert.equal(isSafeLegacyPath(`${company}/receivable/undefined/${file}.jpeg`, company), true, 'registro ainda não salvo'))
check(() => assert.equal(isSafeLegacyPath(`${company}/payable/${entity}/../${file}.pdf`, company), false, 'subida de pasta'))
check(() => assert.equal(isSafeLegacyPath(`${company}/payable/${entity}/${file}.pdf\\x`, company), false, 'barra invertida'))
check(() => assert.equal(isSafeLegacyPath(`/${company}/payable/${entity}/${file}.pdf`, company), false, 'caminho absoluto'))
check(() => assert.equal(isSafeLegacyPath(`${entity}/payable/${entity}/${file}.pdf`, company), false, 'pasta de outra empresa'))
check(() => assert.equal(isSafeLegacyPath(`${company}/toString/${entity}/${file}.pdf`, company), false, 'tipo fora da lista'))
check(() => assert.equal(isSafeLegacyPath(`${company}/payable/${entity}/qualquer.pdf`, company), false, 'nome livre não vale'))
check(() => assert.equal(isSafeLegacyPath(`${company}/payable/${entity}/${file}.pdf`, 'nao-uuid'), false, 'empresa inválida'))

// ---- webhook: id determinístico ------------------------------------------------------
const idA = deriveWebhookEventId('1764766800', '{"entity_type":"vendas"}')

check(() => assert.equal(isUuid(idA), true, 'formato UUID (a coluna event_id é uuid)'))
check(() => assert.equal(idA[14], '8', 'versão 8 (personalizado)'))
check(() => assert.equal(deriveWebhookEventId('1764766800', '{"entity_type":"vendas"}'), idA, 'mesmo envio, mesmo id (replay é descartado)'))
check(() => assert.notEqual(deriveWebhookEventId('1764766801', '{"entity_type":"vendas"}'), idA, 'outro carimbo, outro id'))
check(() => assert.notEqual(deriveWebhookEventId('1764766800', '{"entity_type":"leads"}'), idA, 'outro corpo, outro id'))

// ---- CSP ---------------------------------------------------------------------------
const csp = buildContentSecurityPolicy()
const directives = new Map(csp.split(';').map(part => part.trim().split(/\s+/)).map(([name, ...values]) => [name, values]))

check(() => assert.deepEqual(directives.get('default-src'), ['\'self\'']))
check(() => assert.deepEqual(directives.get('script-src'), ['\'self\'', '\'unsafe-inline\''], 'sem unsafe-eval em produção'))
check(() => assert.ok(directives.get('style-src')?.includes('https://fonts.googleapis.com')))
check(() => assert.ok(directives.get('font-src')?.includes('https://fonts.gstatic.com')))
check(() => assert.ok(directives.get('connect-src')?.includes('https://*.supabase.co')))
check(() => assert.ok(directives.get('connect-src')?.includes('wss://*.supabase.co')))
check(() => assert.deepEqual(directives.get('frame-ancestors'), ['\'none\'']))
check(() => assert.deepEqual(directives.get('object-src'), ['\'none\'']))
check(() => assert.deepEqual(directives.get('base-uri'), ['\'self\'']))
check(() => assert.ok(directives.get('form-action')?.includes('https://accounts.google.com')))
check(() => assert.ok(directives.get('worker-src')?.includes('blob:')))
check(() => assert.ok(directives.get('img-src')?.includes('https:')))
check(() => assert.ok(buildContentSecurityPolicy({ dev: true }).includes('\'unsafe-eval\''), 'HMR do Vite em dev'))

// ---- certificado A1 x CNPJ ----------------------------------------------------------------
check(() => assert.equal(certificateMatchesCnpj('32198745000110', '32.198.745/0001-10'), true, 'mesmo CNPJ, com máscara'))
check(() => assert.equal(certificateMatchesCnpj('32198745000110', '11.222.333/0001-81'), false, 'CNPJ de outra empresa'))
check(() => assert.equal(certificateMatchesCnpj(undefined, '32.198.745/0001-10'), false, 'certificado sem documento'))
check(() => assert.equal(certificateMatchesCnpj('12345678901', '12345678901'), false, 'e-CPF não emite pela empresa'))

// ---- TLS da SEFIN ------------------------------------------------------------------------------
const certFor = (name: string) => ({ subject: { CN: name }, subjectaltname: `DNS:${name}` }) as unknown as PeerCertificate

check(() => assert.equal(sefinServerIdentity('iss.fortaleza.ce.gov.br', certFor('noticias.sefin.fortaleza.ce.gov.br')), undefined, 'certificado conhecido da SEFIN'))
check(() => assert.ok(sefinServerIdentity('iss.fortaleza.ce.gov.br', certFor('atacante.example')) instanceof Error, 'certificado qualquer é recusado'))
check(() => assert.ok(sefinServerIdentity('sefin.nfse.gov.br', certFor('noticias.sefin.fortaleza.ce.gov.br')) instanceof Error, 'outro host segue a checagem padrão'))
check(() => assert.equal(sefinServerIdentity('sefin.nfse.gov.br', certFor('sefin.nfse.gov.br')), undefined, 'checagem padrão continua aceitando o nome certo'))

console.log(`serverSecurity: ${checks} verificações ok`)
