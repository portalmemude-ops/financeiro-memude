# MeMude Financeiro

Sistema financeiro do Portal MeMude (imobiliária em Fortaleza): Nuxt 3, Vue 3,
Vuetify 3, Pinia e Supabase, com a identidade visual do MeMude Connect.

## O que faz

- Contas a pagar e a receber, baixas (com data, conta e forma), estornos e
  reaberturas com histórico preservado.
- Caixa por conta, transferências e ajustes de saldo (fora do DRE).
- Fluxo de caixa realizado e projetado, DRE, balancete, inadimplência e
  centros de custo.
- Plano de contas, centros de custo, fornecedores, colaboradores e clientes.
- Vendas, comissões e repasses espelhados do MeMude Core (fonte oficial de
  corretores, empreendimentos, leads e vendas).
- NFS-e de Fortaleza, desligada até haver certificado A1.
- Anexos privados no Supabase Storage (Google Drive opcional).
- Auditoria de todas as alterações e verificação em duas etapas opcional.

## Desenvolvimento

```powershell
pnpm install
pnpm dev
pnpm verify
```

`pnpm verify` roda lint, tipos, testes e build. Copie `.env.example` para
`.env` e preencha a URL e a chave pública do Supabase. **O `.env` local aponta
para a produção**: não crie, baixe, estorne nem exclua nada ao testar.

## Produção

- endereço: `https://financas.memudecore.com.br`;
- imagem: `ghcr.io/portalmemude-ops/financeiro-memude`;
- hospedagem: VPS Hostinger, Gerenciador Docker, projeto `financas-memude`;
- saúde: `GET /api/health`.

Passo a passo em [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
