import type { H3Event } from 'h3'

// Envio de e-mail pelo Resend (o mesmo serviço do MeMude Connect). Sem
// RESEND_API_KEY, `emailEnabled` é falso e quem chama usa o envio padrão.

export function emailEnabled(event: H3Event) {
  return Boolean(useRuntimeConfig(event).resendApiKey)
}

export async function sendEmail(event: H3Event, message: { to: string; subject: string; html: string; text: string }) {
  const config = useRuntimeConfig(event)

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${config.resendApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from: config.emailFrom, ...message, to: [message.to] }),
    signal: AbortSignal.timeout(15_000),
  })

  if (!response.ok)
    throw new Error(`Resend ${response.status}: ${(await response.text()).slice(0, 300)}`)
}
