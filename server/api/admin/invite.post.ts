import { z } from 'zod'
import { parseBody } from '../../utils/nfse/schemas'
import { enforceRateLimit, logServerError, requireAuthenticatedUser, requireCompanyRole } from '../../utils/security'
import { serviceRoleClient } from '../../utils/service-client'

const inviteSchema = z.object({
  companyId: z.uuid(),
  email: z.email().max(254),
  fullName: z.string().trim().min(2).max(150),
  role: z.enum(['admin', 'financial', 'broker', 'accountant', 'viewer']),
}).strict()

export default defineEventHandler(async event => {
  await requireAuthenticatedUser(event)

  const body = await parseBody(event, inviteSchema)
  const { user, role } = await requireCompanyRole(event, body.companyId, ['super_admin', 'admin'])

  enforceRateLimit(event, user.id, 10, 60 * 60 * 1000)

  if (role === 'admin' && body.role === 'admin')
    throw createError({ statusCode: 403, message: 'Somente superadministradores podem convidar outro administrador.' })

  const serviceRole = serviceRoleClient(event)

  // Endereço fixo da aplicação (NUXT_APP_URL), nunca o Host da requisição.
  const appUrl = String(useRuntimeConfig(event).appUrl || '').replace(/\/+$/, '')
  const redirectTo = `${appUrl}/aceitar-convite`
  const normalizedEmail = body.email.trim().toLowerCase()

  const { error: authorizationError } = await serviceRole.from('auth_invitations').upsert({
    email: normalizedEmail,
    requested_by: user.id,
    expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
  })

  if (authorizationError) {
    logServerError('convite', authorizationError)
    throw createError({ statusCode: 500, message: 'Não foi possível autorizar o convite.' })
  }

  const { data, error } = await serviceRole.auth.admin.inviteUserByEmail(normalizedEmail, {
    data: { full_name: body.fullName },
    redirectTo,
  })

  if (error) {
    await serviceRole.from('auth_invitations').delete().eq('email', normalizedEmail)
    throw createError({ statusCode: 422, message: error.message })
  }
  if (!data.user)
    throw createError({ statusCode: 500, message: 'O provedor não retornou o usuário convidado.' })

  const { error: membershipError } = await serviceRole.from('company_members').upsert({
    user_id: data.user.id,
    company_id: body.companyId,
    role: body.role,
  })

  if (membershipError) {
    logServerError('convite', membershipError)
    await serviceRole.auth.admin.deleteUser(data.user.id)
    throw createError({ statusCode: 500, message: 'Convite criado, mas o vínculo com a empresa falhou. Tente novamente.' })
  }

  return { invited: true, userId: data.user.id }
})
