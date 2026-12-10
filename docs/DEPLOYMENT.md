# Deploy do MeMude Financeiro

## Como a versão chega ao ar

1. O PR é aprovado e o merge é feito na `main`.
2. O GitHub Actions (`.github/workflows/publish-ghcr.yml`) roda lint, tipos,
   testes e build. Se tudo passar, publica a imagem
   `ghcr.io/portalmemude-ops/financeiro-memude` com as marcas `latest` e
   `sha-<commit>` (esta última serve para voltar a uma versão exata).
3. Na Hostinger: **hPanel → VPS → Gerenciador Docker → projeto
   `financas-memude` → Implantar**. O container baixa a imagem `latest` e
   reinicia.
4. Conferir em <https://financas.memudecore.com.br/api/health> (resposta 200)
   e seguir o roteiro de validação abaixo.

Para voltar à versão anterior: no projeto da Hostinger, trocar a imagem para
`ghcr.io/portalmemude-ops/financeiro-memude:sha-<commit anterior>` e implantar.

## Arquitetura

- Aplicação: Nuxt 3 (SSR) em container Node 22, usuário sem privilégios.
- Produção: `https://financas.memudecore.com.br`.
- Supabase do Financeiro: `syeidxevgupqziwirwdz` (`sa-east-1`).
- Supabase do Core: `oxybasvtphosdmlmrfnb`.
- Integração: aviso assinado do Core em `/api/integrations/core/webhook` e
  cópia feita pelo próprio container (`server/plugins/core-sync-worker.ts`),
  que também cria contas a receber e repasses das vendas a partir de
  31/10/2026. O botão "Sincronizar agora" usa esse mesmo caminho. A Edge
  Function `core-sync` continua publicada como alternativa, com a mesma trava.

## Variáveis

No GitHub (**Settings → Secrets and variables → Actions → Variables**):
`SUPABASE_URL` e `SUPABASE_KEY` (chave pública `sb_publishable_...`).

No projeto `financas-memude` da Hostinger (nunca em arquivo versionado):

- `NUXT_PUBLIC_SUPABASE_URL`, `NUXT_PUBLIC_SUPABASE_KEY`
- `NUXT_SUPABASE_SECRET_KEY` (chave secreta; convites, anexos e integração)
- `NUXT_APP_URL=https://financas.memudecore.com.br` (links de convite, retorno
  do Google e checagem de origem)
- `NUXT_RESEND_API_KEY` (chave do Resend só de envio, domínio memude.com.br) e,
  se quiser outro remetente, `NUXT_EMAIL_FROM` (padrão:
  `MeMude Financeiro <nao-responda@memude.com.br>`). Sem a chave, o "Esqueci a
  senha" usa o e-mail padrão do Supabase, em inglês.
- Integração com o Core e NFS-e: ver `.env.example`.

O quadro **Ambiente** da Hostinger só preenche as variáveis do YAML: o container
recebe apenas o que estiver listado em `environment:` no `docker-compose.yml`.
Toda variável nova precisa entrar nos dois lugares (no quadro, o valor; no YAML,
a linha `NOME: "${NOME:-}"`), senão o app não a enxerga.

## Mudanças de banco (migrations)

As migrations em `supabase/migrations/` só são aplicadas na produção **depois
que o PR correspondente for aprovado**, na ordem do nome do arquivo. Cada uma
é aplicada uma única vez e passa a constar em
`supabase_migrations.schema_migrations`. Os nomes dos arquivos seguem as
versões registradas na produção (alinhados em 03/12/2026).

As migrations de carga de dados da planilha (agosto a outubro de 2026) estão
no repositório só como registro (`select 1`): o SQL original, com valores e
nomes reais, fica apenas no histórico do banco.

Funções novas criadas por migration precisam de `grant execute ... to
authenticated` explícito: desde 03/12/2026 as funções não nascem executáveis
por todos.

## Edge Function `core-sync`

Mudanças em `supabase/functions/core-sync/` não vão com a imagem Docker. Depois
de aprovar o PR:

```powershell
supabase functions deploy core-sync --project-ref syeidxevgupqziwirwdz
```

## Verificação após o deploy

1. `GET /api/health` responde 200.
2. Entrar com um usuário real e abrir o Painel, Contas a Pagar e Contas a
   Receber: listas e totais iguais aos de antes do deploy.
3. **Integração Core**: os quatro recursos sem erro.
4. Conferir os logs do container no Gerenciador Docker.
5. Nunca criar venda, conta ou baixa de teste na produção.

## Operação da integração

Alterações em `corretores`, `empreendimentos`, `leads` e `vendas` no Core
geram um aviso. O aviso só é gravado em `integration_events` (status
`pending`); a cada minuto o container verifica se é hora de copiar:

- espera `CORE_SYNC_DELAY_MINUTES` (padrão 5) depois do primeiro aviso, para o
  lote terminar de chegar;
- copia no máximo uma vez a cada `CORE_SYNC_MIN_INTERVAL_MINUTES` (padrão 15);
- nunca roda duas cópias ao mesmo tempo (trava em `integration_sync_state`).

Vendas com data anterior a **31/10/2026** ficam só no Core: a sincronização
não cria contas a receber nem repasses para elas, e o banco recusa se alguém
tentar. Venda do Core excluída no Financeiro entra automaticamente em
`integration_ignored_records` e não volta.

Para desligar a cópia automática: `CORE_SYNC_WORKER=off`. Em `nuxt dev` ela fica
desligada, a menos que `CORE_SYNC_WORKER=on`.
