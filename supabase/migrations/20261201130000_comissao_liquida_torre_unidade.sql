-- Comissão líquida e Torre/Unidade vindas do MeMude Core.
-- commissions.total_amount continua sendo a comissão BRUTA; net_amount é a líquida (bruta - imposto da NF).
-- As parcelas e o Contas a Receber das vendas do Core passam a usar o valor líquido (o que entra no caixa).
alter table public.commissions
  add column if not exists tax_amount numeric(14,2),
  add column if not exists net_amount numeric(14,2);

comment on column public.commissions.total_amount is 'Comissão bruta.';
comment on column public.commissions.tax_amount is 'Imposto da NF sobre a comissão (Core: valor_imposto).';
comment on column public.commissions.net_amount is 'Comissão líquida = bruta - imposto. Valor que entra no caixa.';

alter table public.sales
  add column if not exists tower text,
  add column if not exists unit_number text;

comment on column public.sales.tower is 'Torre/bloco da unidade vendida (Core: vendas.torre).';
comment on column public.sales.unit_number is 'Unidade/apartamento vendido (Core: vendas.unidade).';

-- Preenche a comissão líquida das vendas já sincronizadas a partir do último payload do Core.
update public.commissions c
   set tax_amount = round((s.core_payload->>'valor_imposto')::numeric, 2),
       net_amount = round((s.core_payload->>'valor_comissao_liquida')::numeric, 2)
  from public.sales s
 where s.id = c.sale_id
   and c.source = 'memude_core'
   and nullif(s.core_payload->>'valor_comissao_liquida', '') is not null;
