import assert from 'node:assert/strict'
import { recoveryEmail } from '../server/utils/emails/recuperar-senha'

const link = 'https://financas.memudecore.com.br/redefinir-senha?token_hash=abc123&type=recovery'
const mail = recoveryEmail({ email: 'sergio@exemplo.com.br', link })

assert.equal(mail.subject, 'Crie sua nova senha · MeMude Financeiro', 'assunto em pt-BR')
assert.ok(mail.html.includes('lang="pt-BR"'), 'HTML marcado como pt-BR')
assert.ok(mail.html.includes('href="https://financas.memudecore.com.br/redefinir-senha?token_hash=abc123&amp;type=recovery"'), 'botão aponta para o link, com & escapado')
assert.ok(mail.html.includes('#D61F5F') && mail.html.includes('#3F2E8C'), 'cores da identidade MeMude')
assert.ok(mail.html.includes('sergio@exemplo.com.br'), 'mostra o e-mail do acesso')
assert.ok(mail.text.includes(link), 'versão texto traz o link sem escape')

const hostile = recoveryEmail({ email: '"><script>alert(1)</script>@x.com', link: 'https://x"onmouseover="y' })

assert.ok(!hostile.html.includes('<script>'), 'e-mail com HTML não vira código')
assert.ok(!hostile.html.includes('"onmouseover="'), 'link não sai do atributo href')

console.log('recoveryEmail: ok')
