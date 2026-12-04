import { getNfseConfig } from '../../utils/nfse/config'
import { isCertificateConfigured, loadCertificate } from '../../utils/nfse/certificate'
import { isUuid } from '../../utils/hardening'
import { type CompanyRole, enforceRateLimit, requireAnyCompanyRole, requireCompanyRole } from '../../utils/security'

// Leitura da situação da integração: qualquer perfil que vê a tela de notas
// (corretor não vê). Emitir/cancelar continuam restritos a admin/financeiro.
const STATUS_ROLES: CompanyRole[] = ['super_admin', 'admin', 'financial', 'accountant', 'viewer']

export default defineEventHandler(async event => {
  const companyId = getQuery(event).companyId?.toString()
  if (companyId && !isUuid(companyId))
    throw createError({ statusCode: 400, message: 'Empresa inválida.' })

  // O front chama sem parâmetros; com companyId, a checagem é na empresa informada.
  const user = companyId
    ? (await requireCompanyRole(event, companyId, STATUS_ROLES)).user
    : await requireAnyCompanyRole(event, STATUS_ROLES)

  enforceRateLimit(event, user.id, 30)

  const cfg = getNfseConfig()
  const hasCert = isCertificateConfigured()
  let certificate: { present: boolean; notAfter?: string; daysToExpire?: number } = { present: false }

  if (hasCert) {
    try {
      const loaded = loadCertificate()

      certificate = {
        present: true,
        notAfter: loaded.notAfter,
        daysToExpire: Math.floor((new Date(loaded.notAfter).getTime() - Date.now()) / 86_400_000),
      }
    }
    catch {
      // Não expõe CN, documento do titular, senha, caminho ou erro do parser.
      certificate = { present: true }
    }
  }

  return {
    enabled: cfg.enabled,
    configured: cfg.enabled && hasCert && Boolean(certificate.notAfter),
    provider: cfg.provider,
    ambiente: cfg.ambiente,
    municipioIbge: cfg.municipioIbge,
    certificate,
  }
})
