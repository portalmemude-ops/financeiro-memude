// ============================================================================
// Verificação em duas etapas (TOTP do Supabase), OPCIONAL por usuário.
//
// Quem não ativa continua entrando só com a senha, como sempre. Quem ativa
// passa a digitar o código de 6 dígitos do aplicativo autenticador (Google
// Authenticator, Microsoft Authenticator, 1Password...) depois da senha.
// Nenhuma conta, senha ou configuração de login existente é alterada.
// ============================================================================

export interface MfaFactor {
  id: string
  friendlyName?: string
  status: 'verified' | 'unverified'
  createdAt?: string
}

export interface MfaEnrollment {
  factorId: string
  qrCode: string
  secret: string
}

type AuthClient = ReturnType<typeof useSupabaseClient>['auth']

// O cliente é pego ANTES de qualquer await: depois dele o Nuxt perde o
// contexto e useSupabaseClient() falharia.
const authClient = (): AuthClient => useSupabaseClient().auth

/** Fatores TOTP do usuário logado. */
export async function listTotpFactors(auth: AuthClient = authClient()): Promise<MfaFactor[]> {
  const { data, error } = await auth.mfa.listFactors()
  if (error)
    throw error

  return (data?.totp ?? []).map(f => ({ id: f.id, friendlyName: f.friendly_name, status: f.status as MfaFactor['status'], createdAt: f.created_at }))
}

/** Inicia a ativação: devolve o QR Code (imagem) e a chave para digitar à mão. */
export async function startTotpEnrollment(): Promise<MfaEnrollment> {
  const auth = authClient()

  // Cadastro pela metade (QR lido mas código não confirmado) atrapalha uma
  // nova tentativa: remove os não verificados antes de começar.
  for (const factor of await listTotpFactors(auth)) {
    if (factor.status !== 'verified')
      await auth.mfa.unenroll({ factorId: factor.id })
  }

  const { data, error } = await auth.mfa.enroll({ factorType: 'totp', friendlyName: `MeMude Financeiro ${new Date().toLocaleDateString('pt-BR')}` })
  if (error)
    throw error

  return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret }
}

/** Confirma um código do aplicativo para o fator informado (ativação ou login). */
export async function verifyTotp(factorId: string, code: string) {
  const { error } = await authClient().mfa.challengeAndVerify({ factorId, code: code.replace(/\D/g, '') })
  if (error)
    throw new Error('Código inválido ou expirado. Confira o horário do celular e tente o código atual.')
}

/** Desativa a verificação (exige sessão já confirmada com código). */
export async function removeTotp(factorId: string) {
  const { error } = await authClient().mfa.unenroll({ factorId })
  if (error)
    throw error
}

/**
 * Se o usuário ativou a verificação e esta sessão ainda não digitou o código,
 * devolve o fator a confirmar; senão, null.
 */
export async function pendingMfaFactor(): Promise<string | null> {
  const auth = authClient()
  const { data, error } = await auth.mfa.getAuthenticatorAssuranceLevel()
  if (error || !data || data.nextLevel !== 'aal2' || data.currentLevel === 'aal2')
    return null
  const verified = (await listTotpFactors(auth)).find(f => f.status === 'verified')

  return verified?.id ?? null
}
