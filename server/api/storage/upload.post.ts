import { randomUUID } from 'node:crypto'
import { readMultipartFormData } from 'h3'
import { enforceRateLimit, logServerError, requireAuthenticatedUser, requireCompanyRole } from '../../utils/security'
import { bodySizeProblem, detectFileType, isUuid } from '../../utils/hardening'
import {
  ALLOWED_ATTACHMENT_TYPES,
  ATTACHMENT_BUCKET,
  ATTACHMENT_KINDS,
  ENTITY_TABLES,
  MAX_ATTACHMENT_BYTES,
  attachmentReference,
  decryptSecret,
  driveRequest,
  findOrCreateDriveFolder,
  getStorageSettings,
  googleToken,
  sha256,
} from '../../utils/storage'

// Folga para os campos de texto e os separadores do multipart.
const MULTIPART_OVERHEAD_BYTES = 64 * 1024
const TOO_LARGE_MESSAGE = 'Envie PDF, PNG ou JPEG com no máximo 10 MB.'

export default defineEventHandler(async event => {
  // Sessão e tamanho são checados ANTES de ler o corpo: quem não está logado
  // (ou manda um arquivo enorme) não chega a ocupar memória do servidor.
  const sessionUser = await requireAuthenticatedUser(event)

  enforceRateLimit(event, sessionUser.id, 60, 10 * 60 * 1000)

  const sizeProblem = bodySizeProblem(getHeader(event, 'content-length'), MAX_ATTACHMENT_BYTES + MULTIPART_OVERHEAD_BYTES)
  if (sizeProblem === 'missing')
    throw createError({ statusCode: 413, message: 'Não foi possível identificar o tamanho do arquivo. Tente enviar novamente.' })
  if (sizeProblem === 'too_large')
    throw createError({ statusCode: 413, message: TOO_LARGE_MESSAGE })

  const parts = await readMultipartFormData(event)
  const value = (name: string) => parts?.find(part => part.name === name)?.data.toString('utf8')
  const file = parts?.find(part => part.name === 'file' && part.filename)
  const companyId = value('companyId')
  const entityType = value('entityType') as keyof typeof ENTITY_TABLES
  const entityId = value('entityId')
  const kind = value('kind') || 'comprovante'
  if (!isUuid(companyId) || !isUuid(entityId) || !entityType || !Object.hasOwn(ENTITY_TABLES, entityType) || !file?.filename)
    throw createError({ statusCode: 400, message: 'Dados do anexo incompletos.' })
  if (!ATTACHMENT_KINDS.has(kind))
    throw createError({ statusCode: 400, message: 'Tipo de anexo inválido.' })
  if (file.data.length > MAX_ATTACHMENT_BYTES)
    throw createError({ statusCode: 413, message: TOO_LARGE_MESSAGE })

  // O tipo vem do conteúdo do arquivo, não do nome nem do que o navegador declarou.
  const detected = detectFileType(file.data)
  if (!detected || !ALLOWED_ATTACHMENT_TYPES.has(detected.mime))
    throw createError({ statusCode: 415, message: TOO_LARGE_MESSAGE })

  const { user } = await requireCompanyRole(event, companyId, ['super_admin', 'admin', 'financial'])
  const { service, settings } = await getStorageSettings(event, companyId)
  const { data: entity } = await service.from(ENTITY_TABLES[entityType]).select('id').eq('id', entityId).eq('company_id', companyId).maybeSingle()
  if (!entity)
    throw createError({ statusCode: 404, message: 'O registro vinculado ao anexo não foi encontrado.' })

  const originalName = file.filename.slice(0, 255)

  const common = {
    id: randomUUID(),
    company_id: companyId,
    entity_type: entityType,
    entity_id: entityId,
    kind,
    original_name: originalName,
    mime_type: detected.mime,
    size_bytes: file.data.length,
    sha256: sha256(file.data),
    uploaded_by: user.id,
  }

  let metadata: Record<string, unknown>
  let uploadedDriveFileId: string | undefined
  let uploadedInternalPath: string | undefined
  let driveAccessToken: string | undefined

  if (settings?.active_provider === 'google_drive') {
    const accessToken = await googleToken(decryptSecret(settings.google_refresh_token_ciphertext))

    driveAccessToken = accessToken

    const companyFolder = await findOrCreateDriveFolder(accessToken, companyId, settings.google_root_folder_id)
    const entityFolder = await findOrCreateDriveFolder(accessToken, entityType, companyFolder)
    const recordFolder = await findOrCreateDriveFolder(accessToken, entityId, entityFolder)
    const form = new FormData()
    const fileArrayBuffer = file.data.buffer.slice(file.data.byteOffset, file.data.byteOffset + file.data.byteLength) as ArrayBuffer

    form.append('metadata', new Blob([JSON.stringify({ name: originalName, parents: [recordFolder] })], { type: 'application/json' }))
    form.append('file', new Blob([fileArrayBuffer], { type: detected.mime }), originalName)

    const response = await driveRequest<{ id: string }>(
      accessToken,
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
      { method: 'POST', body: form },
    )

    const uploaded = await response.json()

    uploadedDriveFileId = uploaded.id
    metadata = { ...common, provider: 'google_drive', bucket_id: null, object_path: null, external_file_id: uploaded.id, external_parent_id: recordFolder }
  }
  else {
    const objectPath = `${companyId}/${String(entityType)}/${entityId}/${common.id}.${detected.extension}`
    const { error: uploadError } = await service.storage.from(ATTACHMENT_BUCKET).upload(objectPath, file.data, { contentType: detected.mime, upsert: false })
    if (uploadError) {
      logServerError('anexo', uploadError)
      throw createError({ statusCode: 500, message: 'Não foi possível armazenar o arquivo. Tente novamente.' })
    }

    uploadedInternalPath = objectPath
    metadata = { ...common, provider: 'internal', bucket_id: ATTACHMENT_BUCKET, object_path: objectPath }
  }
  const { data: attachment, error } = await service.from('attachments').insert(metadata).select('id, original_name, provider, created_at').single()
  if (error) {
    logServerError('anexo', error)
    if (uploadedInternalPath)
      await service.storage.from(ATTACHMENT_BUCKET).remove([uploadedInternalPath])
    if (uploadedDriveFileId && driveAccessToken) {
      try {
        await driveRequest(driveAccessToken, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(uploadedDriveFileId)}`, { method: 'DELETE' })
      }
      catch {
        // Metadata persistence is the primary error; remote cleanup is best effort.
      }
    }
    throw createError({ statusCode: 500, message: 'O arquivo foi enviado, mas seu registro não pôde ser criado.' })
  }

  return {
    reference: attachmentReference(attachment.id),
    attachment: {
      id: attachment.id as string,
      companyId,
      entityType,
      entityId,
      kind: kind as 'boleto' | 'comprovante' | 'nfse',
      originalName: attachment.original_name as string,
      createdAt: attachment.created_at as string,
    },
  }
})
