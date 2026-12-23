-- ---------------------------------------------------------------------------
-- Chave Pix no cadastro do colaborador/corretor
--
-- A tela já tinha o campo, mas não havia coluna e o valor se perdia ao salvar.
-- A chave fica no cadastro da pessoa (não na conta), então vale para todas as
-- vendas dela. A sincronização com o MeMude Connect não envia esta coluna e,
-- por isso, não a apaga. As regras de acesso são as da própria tabela.
-- ---------------------------------------------------------------------------
alter table public.employees add column if not exists pix_key text;

comment on column public.employees.pix_key is
  'Chave Pix para pagamento de repasses e salários. Mantida no Financeiro; o Core não a sobrescreve.';
