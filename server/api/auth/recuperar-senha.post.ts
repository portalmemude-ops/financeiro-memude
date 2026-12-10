import { z } from 'zod'
import { parseBody } from '../../utils/nfse/schemas'
import { clientIp, enforceRateLimit, logServerError } from '../../utils/security'
import { serviceRoleClient } from '../../utils/service-client'
import { emailEnabled, sendEmail } from '../../utils/email'
import { recoveryEmail } from '../../utils/emails/recuperar-senha'

const bodySchema = z.object({ email: z.email().max(254) }).strict()

// "Esqueci a senha" com e-mail próprio (identidade MeMude, pt-BR). A resposta
// é a mesma exista ou não a conta, para não revelar quem tem acesso. Sem a
// chave do Resend, o cliente usa o envio padrão do Supabase ({ fallback: true }).
export default defineEventHandler(async event => {
  enforceRateLimit(event, `ip:${clientIp(event)}`, 5, 15 * 60 * 1000)

  const { email: rawEmail } = await parseBody(event, bodySchema)
  const email = rawEmail.trim().toLowerCase()

  enforceRateLimit(event, `email:${email}`, 3, 60 * 60 * 1000)

  if (!emailEnabled(event))
    return { fallback: true }

  const appUrl = String(useRuntimeConfig(event).appUrl || '').replace(/\/+$/, '')

  const { data, error } = await serviceRoleClient(event).auth.admin.generateLink({
    type: 'recovery',
    email,
    options: { redirectTo: `${appUrl}/redefinir-senha` },
  })

  if (error || !data?.properties?.hashed_token) {
    if (error?.status !== 404)
      logServerError('recuperar-senha', error ?? 'link sem token')

    return { sent: true }
  }

  const link = `${appUrl}/redefinir-senha?token_hash=${encodeURIComponent(data.properties.hashed_token)}&type=recovery`

  try {
    await sendEmail(event, { to: email, ...recoveryEmail({ email, link }) })
  }
  catch (sendError) {
    logServerError('recuperar-senha', sendError)
    throw createError({ statusCode: 502, message: 'Não foi possível enviar o e-mail agora. Tente de novo em instantes.' })
  }

  return { sent: true }
})
