/** Endereço de um anexo guardado pelo sistema. */
export function attachmentUrl(id: string): string {
  return `/api/storage/attachments/${id}/download`
}

/** Abre tanto o anexo novo quanto link externo e caminho antigo do storage. */
export function attachmentHref(value: string | undefined, companyId: string): string {
  if (!value)
    return ''
  if (value.startsWith('http') || value.startsWith('/'))
    return value

  return `/api/storage/legacy/download?companyId=${encodeURIComponent(companyId)}&path=${encodeURIComponent(value)}`
}
