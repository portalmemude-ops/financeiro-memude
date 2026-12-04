-- ===========================================================================
-- Preenche a conta dos lançamentos de caixa que entraram sem conta.
--
-- Desde 24/09/2026 o botão "Dar baixa" de Contas a Pagar (e o recebimento sem
-- conta escolhida) gravava o movimento sem conta. Em 03/12/2026 eram 71
-- lançamentos (64 saídas, 7 entradas) aparecendo em "Sem conta informada" na
-- tela Contas e Saldos, separados da "Conta MeMude".
--
-- Só muda a CLASSIFICAÇÃO (coluna account). Valor, data, status e vínculos
-- continuam iguais, e o saldo total da empresa não se altera. Segue o mesmo
-- critério da migração 20260831171204 (caixa de conta única): usa a conta do
-- próprio título e, na falta dela, a Conta MeMude.
-- ===========================================================================
update public.transactions t
   set account = coalesce(
         (select nullif(trim(p.account), '') from public.payables p where p.id = t.payable_id),
         (select nullif(trim(r.account), '') from public.receivables r where r.id = t.receivable_id),
         'Conta MeMude'
       )
 where nullif(trim(t.account), '') is null
   and t.company_id = '5f82f8ea-a7dd-4e8f-b3a4-6b418740d0c6'::uuid;

update public.settlements s
   set account = coalesce(
         (select nullif(trim(p.account), '') from public.payables p where p.id = s.payable_id),
         (select nullif(trim(r.account), '') from public.receivables r where r.id = s.receivable_id),
         'Conta MeMude'
       )
 where nullif(trim(s.account), '') is null
   and s.company_id = '5f82f8ea-a7dd-4e8f-b3a4-6b418740d0c6'::uuid;
