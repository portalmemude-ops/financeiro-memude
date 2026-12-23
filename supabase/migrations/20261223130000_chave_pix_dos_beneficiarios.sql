-- ---------------------------------------------------------------------------
-- Chave Pix no cadastro de quem recebe: colaborador, corretor e fornecedor
--
-- As telas já tinham o campo, mas não havia coluna e o valor se perdia ao
-- salvar. A chave fica no cadastro (não na conta), então vale para todas as
-- contas daquele beneficiário. A sincronização com o MeMude Connect não envia
-- esta coluna e, por isso, não a apaga. As regras de acesso são as da tabela.
-- ---------------------------------------------------------------------------
alter table public.employees add column if not exists pix_key text;
alter table public.suppliers add column if not exists pix_key text;

comment on column public.employees.pix_key is
  'Chave Pix para pagamento de repasses e salários. Mantida no Financeiro; o Core não a sobrescreve.';
comment on column public.suppliers.pix_key is
  'Chave Pix para pagamento do fornecedor.';
