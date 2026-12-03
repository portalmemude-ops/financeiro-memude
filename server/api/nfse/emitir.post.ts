import { getNfseConfig } from '../../utils/nfse/config'
import { assertCertificateForCompany, isCertificateConfigured } from '../../utils/nfse/certificate'
import type { EmitirNfsePayload, EmitirNfseResult } from '../../utils/nfse/types'
import { emitirNfse } from '../../utils/nfse/ginfes/client'
import { emitirRequestSchema, parseBody } from '../../utils/nfse/schemas'
import { enforceRateLimit, logServerError, requireAuthenticatedUser, requireCompanyRole } from '../../utils/security'

// Só notas pendentes ou que falharam podem ser (re)enviadas à SEFIN.
const ISSUABLE_STATUSES = ['pending', 'error']

interface StoredInvoice {
  id: string
  status: string
  rps_series: string | null
  service_code: string | null
  service_description: string
  amount: number | string
  iss_rate: number | string
  taker_name: string
  taker_document: string
  taker_email: string | null
}

export default defineEventHandler(async (event): Promise<EmitirNfseResult> => {
  await requireAuthenticatedUser(event)

  const body = await parseBody(event, emitirRequestSchema)
  const { user, client, company } = await requireCompanyRole(event, body.companyId, ['super_admin', 'admin', 'financial'])
  const db = client as any

  enforceRateLimit(event, user.id, 5)

  const cfg = getNfseConfig()
  if (!cfg.enabled)
    throw createError({ statusCode: 503, message: 'Emissão fiscal desabilitada por segurança.' })
  if (!isCertificateConfigured())
    throw createError({ statusCode: 503, message: 'Certificado fiscal não configurado.' })
  if (cfg.provider === 'nacional')
    throw createError({ statusCode: 503, message: 'NFS-e Nacional ainda não habilitada.' })
  if (!company.cnpj || !company.municipal_registration)
    throw createError({ statusCode: 422, message: 'CNPJ ou inscrição municipal da empresa não configurados.' })

  // O certificado A1 precisa ser do próprio CNPJ da empresa.
  assertCertificateForCompany(company.cnpj)

  // Reserva a nota de forma atômica: um único UPDATE condicional. Dois cliques
  // (ou duas abas) não conseguem emitir a mesma nota duas vezes.
  const { data: claimed, error: claimError } = await db
    .from('invoices')
    .update({ status: 'processing', error_message: null, environment: cfg.ambiente, updated_at: new Date().toISOString() })
    .eq('id', body.invoiceId)
    .eq('company_id', body.companyId)
    .in('status', ISSUABLE_STATUSES)
    .select('id, status, rps_series, service_code, service_description, amount, iss_rate, taker_name, taker_document, taker_email')
    .maybeSingle()

  if (claimError) {
    logServerError('nfse emitir', claimError)
    throw createError({ statusCode: 500, message: 'Não foi possível reservar a nota para emissão. Tente novamente.' })
  }
  if (!claimed) {
    const { data: existing } = await db.from('invoices').select('status').eq('id', body.invoiceId).eq('company_id', body.companyId).maybeSingle()
    if (!existing)
      throw createError({ statusCode: 404, message: 'Nota fiscal persistida não encontrada.' })
    if (existing.status === 'issued')
      throw createError({ statusCode: 409, message: 'A nota já foi emitida.' })
    throw createError({ statusCode: 409, message: 'A nota já está em processamento ou não pode mais ser emitida.' })
  }

  const stored = claimed as StoredInvoice

  const markError = (message: string) => db.from('invoices').update({
    status: 'error',
    error_message: message,
    updated_at: new Date().toISOString(),
  }).eq('id', body.invoiceId).eq('company_id', body.companyId)

  // Tomador, valor, alíquota, série e descrição vêm da nota gravada, não do
  // corpo da requisição. Do corpo só sai o que a tabela ainda não guarda
  // (endereço do tomador, CTISS, CNAE, retenção, deduções, competência).
  const request = body.invoice
  const rpsSeries = stored.rps_series || '1'

  const { data: rpsNumber, error: rpsError } = await db.rpc('next_rps_number', {
    target_company: body.companyId,
    target_environment: cfg.ambiente,
    target_series: rpsSeries,
  })

  if (rpsError) {
    logServerError('nfse rps', rpsError)
    await markError('Não foi possível reservar o número do RPS.')
    throw createError({ statusCode: 409, message: 'Não foi possível reservar o número do RPS. Tente novamente.' })
  }

  const municipio = request.municipioIbge || company.city_ibge || cfg.municipioIbge

  const payload: EmitirNfsePayload = {
    prestador: {
      cnpj: company.cnpj,
      inscricaoMunicipal: company.municipal_registration,
      razaoSocial: company.name,
      nomeFantasia: company.trade_name ?? undefined,
      cnaeCode: request.cnaeCode || company.main_cnae || undefined,
      optanteSimplesNacional: company.tax_regime === 'simples_nacional',
      cityIbge: company.city_ibge || cfg.municipioIbge,
    },
    tomador: {
      razaoSocial: stored.taker_name,
      documento: stored.taker_document.replace(/\D/g, ''),
      inscricaoMunicipal: request.taker.inscricaoMunicipal,
      email: stored.taker_email ?? undefined,
      endereco: request.taker.address,
    },
    servico: {
      itemListaServico: stored.service_code || request.lc116Item,
      codigoTributacaoMunicipio: request.ctiss,
      cnaeCode: request.cnaeCode || company.main_cnae || undefined,
      discriminacao: stored.service_description,
      valorServicos: Number(stored.amount),
      valorDeducoes: request.deductionsAmount,
      aliquota: Number(stored.iss_rate),
      issRetido: request.issRetido,
      codigoMunicipio: municipio,
      exigibilidadeIss: 1,
    },
    rps: {
      numero: String(rpsNumber),
      serie: rpsSeries,
      tipo: request.rpsType,
      dataEmissao: request.dataEmissao || new Date().toISOString(),
      competencia: request.competencia,
      naturezaOperacao: 1,
    },
  }

  try {
    await db.from('invoices').update({
      rps_number: rpsNumber,
      rps_series: rpsSeries,
      updated_at: new Date().toISOString(),
    }).eq('id', body.invoiceId).eq('company_id', body.companyId)

    const result = await emitirNfse(payload, cfg)

    await db.from('invoices').update({
      status: result.success ? 'issued' : 'error',
      nfse_number: result.invoiceNumber,
      verification_code: result.verificationCode,
      protocol: result.protocol,
      issued_at: result.issuedAt,
      xml_response: result.xmlBase64,
      error_message: result.errors?.map(error => error.message).join(' · ') || null,
      updated_at: new Date().toISOString(),
    }).eq('id', body.invoiceId).eq('company_id', body.companyId)

    return result
  }
  catch (error) {
    const message = (error as Error).message

    await markError(message)
    setResponseStatus(event, 502)

    return {
      success: false,
      status: 'error',
      errors: [{ code: 'FALHA_EMISSAO', message }],
      environment: cfg.ambiente,
    }
  }
})
