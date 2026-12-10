// E-mail de "Esqueci a senha" na identidade do MeMude (a mesma do Connect).
// Função pura, sem dependências do Nuxt, para ser testada isoladamente.

const LOGO_URL = 'https://www.memude.com.br/wp-content/uploads/2026/08/logo-portal-memude-email.png'
const FONT = '\'Plus Jakarta Sans\',Arial,Helvetica,sans-serif'

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function recoveryEmail(input: { email: string; link: string }) {
  const email = escapeHtml(input.email)
  const link = escapeHtml(input.link)

  const subject = 'Crie sua nova senha · MeMude Financeiro'

  const text = [
    'Crie sua nova senha',
    '',
    `Recebemos um pedido para redefinir a senha do acesso ${input.email} ao MeMude Financeiro.`,
    'Abra o endereço abaixo para escolher uma senha nova, com pelo menos 12 caracteres:',
    '',
    input.link,
    '',
    'O link só funciona uma vez e expira em pouco tempo.',
    'Não pediu uma senha nova? Ignore este e-mail: sua senha atual continua valendo.',
    '',
    'Portal MeMude · Fortaleza, CE',
  ].join('\n')

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${subject}</title>
</head>
<body style="margin:0;padding:0;background:#F5F3FA;">
<div style="display:none;max-height:0;overflow:hidden;">Use o botão abaixo para criar uma senha nova no MeMude Financeiro.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F5F3FA;">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;background:#FFFFFF;border-radius:16px;border:1px solid #ECE8F5;">
<tr><td style="padding:32px 32px 8px 32px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="vertical-align:middle;"><img src="${LOGO_URL}" width="98" height="46" alt="Portal MeMude" style="display:block;border:0;"></td>
<td style="vertical-align:middle;padding-left:12px;"><span style="display:inline-block;border-left:1px solid #E4E0EE;padding-left:12px;font-family:${FONT};font-size:11px;font-weight:700;letter-spacing:2px;color:#3F2E8C;">FINANCEIRO</span></td>
</tr></table>
</td></tr>
<tr><td style="padding:24px 32px 0 32px;font-family:${FONT};">
<h1 style="margin:0 0 12px 0;font-size:26px;line-height:1.2;font-weight:800;color:#1E1640;">Crie sua nova senha</h1>
<p style="margin:0 0 24px 0;font-size:15px;line-height:1.6;color:#5B5675;">Recebemos um pedido para redefinir a senha do acesso <strong style="color:#1E1640;">${email}</strong> ao MeMude Financeiro. Clique no botão para escolher uma senha nova, com pelo menos 12 caracteres.</p>
</td></tr>
<tr><td align="left" style="padding:0 32px 24px 32px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td align="center" bgcolor="#D61F5F" style="border-radius:999px;"><a href="${link}" target="_blank" style="display:inline-block;padding:14px 32px;font-family:${FONT};font-size:15px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:999px;">Criar nova senha</a></td>
</tr></table>
</td></tr>
<tr><td style="padding:0 32px 24px 32px;font-family:${FONT};">
<div style="background:#F5F3FA;border-radius:12px;padding:14px 16px;font-size:13px;line-height:1.6;color:#5B5675;">O link só funciona <strong style="color:#1E1640;">uma vez</strong> e expira em pouco tempo. Se expirar, peça outro na tela de login.</div>
</td></tr>
<tr><td style="padding:0 32px 32px 32px;font-family:${FONT};font-size:12px;line-height:1.6;color:#8A85A3;">
O botão não funcionou? Copie este endereço no navegador:<br>
<a href="${link}" style="color:#3F2E8C;word-break:break-all;">${link}</a>
</td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">
<tr><td style="padding:20px 32px 0 32px;font-family:${FONT};font-size:12px;line-height:1.6;color:#8A85A3;text-align:center;">
Não pediu uma senha nova? Ignore este e-mail: sua senha atual continua valendo.<br>
Portal MeMude · Fortaleza, CE
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`

  return { subject, html, text }
}
