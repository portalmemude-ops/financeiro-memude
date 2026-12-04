-- ===========================================================================
-- Auditoria de 03/12/2026 — segurança e regras financeiras no banco.
--
-- NÃO altera valores, datas nem status de nenhum lançamento existente. Todas
-- as regras novas foram conferidas contra a produção antes (0 violações).
--
--  1. Corretor só enxerga o que é dele (vendas, comissões, repasses). Contas a
--     pagar/receber, caixa, notas, clientes e anexos ficam fora do alcance.
--  2. Venda histórica do Core (antes de 31/10/2026) nunca gera título no
--     financeiro, mesmo que a sincronização tente: o banco recusa.
--     Venda do Core excluída aqui entra na lista de ignoradas automaticamente.
--  3. Sincronização não duplica parcela nem título de comissão (índices únicos).
--  4. Admin não promove ninguém a super_admin nem remove o super_admin.
--  5. Valores em centavos fixos (numeric(18,2)) e checagens que faltavam.
--  6. Contas a pagar com status coerente com o valor pago (como já existe em
--     contas a receber).
--  7. Baixas, estornos e transferências usam o dia de Fortaleza: uma baixa às
--     22h não cai mais no dia seguinte.
--  8. Lançamento de caixa sem conta herda a conta do título (Conta MeMude).
--  9. Permissões padrão mais fechadas (sem TRUNCATE para anon/authenticated).
-- 10. Quem ativar a verificação em duas etapas só acessa os dados com o código.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Escopo do corretor
-- ---------------------------------------------------------------------------
create or replace function private.is_broker(target_company uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_company_role(target_company, array['broker']);
$$;

create or replace function private.my_employee_ids(target_company uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select e.id
    from public.employees e
   where e.company_id = target_company
     and e.user_id = (select auth.uid());
$$;

revoke all on function private.is_broker(uuid), private.my_employee_ids(uuid) from public, anon;
grant execute on function private.is_broker(uuid), private.my_employee_ids(uuid) to authenticated;

-- Políticas RESTRITIVAS: somam-se às atuais (AND). Para quem não é corretor
-- nada muda; para o corretor, a leitura passa a ser só do que é dele.
do $$
declare t text;
begin
  foreach t in array array['receivables', 'transactions', 'settlements', 'invoices', 'attachments', 'clients']
  loop
    execute format('drop policy if exists %I on public.%I', t || '_no_broker', t);
    execute format(
      'create policy %I on public.%I as restrictive for select to authenticated using (not private.is_broker(company_id))',
      t || '_no_broker', t
    );
  end loop;
end $$;

drop policy if exists payables_broker_scope on public.payables;
create policy payables_broker_scope on public.payables as restrictive for select to authenticated
  using (not private.is_broker(company_id) or employee_id in (select private.my_employee_ids(company_id)));

drop policy if exists employees_broker_scope on public.employees;
create policy employees_broker_scope on public.employees as restrictive for select to authenticated
  using (not private.is_broker(company_id) or id in (select private.my_employee_ids(company_id)));

drop policy if exists sales_broker_scope on public.sales;
create policy sales_broker_scope on public.sales as restrictive for select to authenticated
  using (not private.is_broker(company_id) or broker_id in (select private.my_employee_ids(company_id)));

drop policy if exists commissions_broker_scope on public.commissions;
create policy commissions_broker_scope on public.commissions as restrictive for select to authenticated
  using (
    not private.is_broker(company_id)
    or exists (
      select 1 from public.sales s
       where s.id = commissions.sale_id
         and s.broker_id in (select private.my_employee_ids(s.company_id))
    )
  );

drop policy if exists commission_installments_broker_scope on public.commission_installments;
create policy commission_installments_broker_scope on public.commission_installments as restrictive for select to authenticated
  using (
    exists (
      select 1
        from public.commissions c
        left join public.sales s on s.id = c.sale_id
       where c.id = commission_installments.commission_id
         and (not private.is_broker(c.company_id)
              or s.broker_id in (select private.my_employee_ids(c.company_id)))
    )
  );

drop policy if exists commission_splits_broker_scope on public.commission_splits;
create policy commission_splits_broker_scope on public.commission_splits as restrictive for select to authenticated
  using (
    exists (
      select 1
        from public.commissions c
       where c.id = commission_splits.commission_id
         and (not private.is_broker(c.company_id)
              or commission_splits.beneficiary_id in (select private.my_employee_ids(c.company_id)))
    )
  );

-- Anexos no Storage: corretor não baixa comprovantes financeiros.
drop policy if exists financial_attachments_no_broker on storage.objects;
create policy financial_attachments_no_broker on storage.objects as restrictive for select to authenticated
  using (
    -- CASE garante a ordem: a conversão para uuid só roda neste bucket.
    case
      when bucket_id <> 'financial-attachments' then true
      else not private.is_broker((storage.foldername(name))[1]::uuid)
    end
  );

-- ---------------------------------------------------------------------------
-- 2. Vendas históricas do Core ficam só no Core
-- ---------------------------------------------------------------------------
create or replace function private.block_historic_core_finance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_sale uuid;
begin
  if tg_table_name = 'receivables' then
    target_sale := new.sale_id;
  else
    select c.sale_id into target_sale from public.commissions c where c.id = new.commission_id;
  end if;

  if target_sale is not null and exists (
    select 1 from public.sales s
     where s.id = target_sale
       and s.source = 'memude_core'
       and s.sale_date < date '2026-10-31'
  ) then
    raise exception 'Venda historica do MeMude Core: o financeiro dela fica somente no Core'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

revoke all on function private.block_historic_core_finance() from public, anon, authenticated;

drop trigger if exists receivables_block_historic_core on public.receivables;
create trigger receivables_block_historic_core
  before insert or update of sale_id on public.receivables
  for each row execute function private.block_historic_core_finance();

drop trigger if exists commission_installments_block_historic_core on public.commission_installments;
create trigger commission_installments_block_historic_core
  before insert on public.commission_installments
  for each row execute function private.block_historic_core_finance();

drop trigger if exists commission_splits_block_historic_core on public.commission_splits;
create trigger commission_splits_block_historic_core
  before insert or update of payable_id on public.commission_splits
  for each row when (new.payable_id is not null)
  execute function private.block_historic_core_finance();

create or replace function private.ignore_deleted_core_sale()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.source = 'memude_core' and old.core_venda_id is not null then
    insert into public.integration_ignored_records(company_id, source, resource, core_id, reason)
    values (old.company_id, 'memude_core', 'vendas', old.core_venda_id, 'Venda excluida no financeiro')
    on conflict (company_id, source, resource, core_id) do nothing;
  end if;

  return old;
end;
$$;

revoke all on function private.ignore_deleted_core_sale() from public, anon, authenticated;

drop trigger if exists sales_ignore_deleted_core on public.sales;
create trigger sales_ignore_deleted_core
  after delete on public.sales
  for each row execute function private.ignore_deleted_core_sale();

-- ---------------------------------------------------------------------------
-- 3. Sincronização idempotente: uma parcela por número, um título por parcela
-- ---------------------------------------------------------------------------
create unique index if not exists commission_installments_commission_number_uidx
  on public.commission_installments(commission_id, installment_number);
create unique index if not exists receivables_commission_installment_uidx
  on public.receivables(commission_installment_id)
  where commission_installment_id is not null;

-- ---------------------------------------------------------------------------
-- 4. Papel super_admin só é concedido, alterado ou removido por super_admin
-- ---------------------------------------------------------------------------
drop policy if exists members_role_guard_insert on public.company_members;
create policy members_role_guard_insert on public.company_members as restrictive for insert to authenticated
  with check (role <> 'super_admin' or private.has_company_role(company_id, array['super_admin']));

drop policy if exists members_role_guard_update on public.company_members;
create policy members_role_guard_update on public.company_members as restrictive for update to authenticated
  using (role <> 'super_admin' or private.has_company_role(company_id, array['super_admin']))
  with check (role <> 'super_admin' or private.has_company_role(company_id, array['super_admin']));

drop policy if exists members_role_guard_delete on public.company_members;
create policy members_role_guard_delete on public.company_members as restrictive for delete to authenticated
  using (role <> 'super_admin' or private.has_company_role(company_id, array['super_admin']));

-- ---------------------------------------------------------------------------
-- 5. Dinheiro sempre com 2 casas e sem valores negativos
-- ---------------------------------------------------------------------------
alter table public.payables alter column amount type numeric(18,2);
alter table public.receivables alter column amount type numeric(18,2);
alter table public.transactions alter column amount type numeric(18,2);
alter table public.commission_installments alter column amount type numeric(18,2);
alter table public.commission_splits alter column amount type numeric(18,2);
alter table public.commissions alter column total_amount type numeric(18,2);
alter table public.sales alter column sale_value type numeric(18,2);
alter table public.employees alter column salary type numeric(18,2);

alter table public.commissions drop constraint if exists commissions_amounts_valid;
alter table public.commissions add constraint commissions_amounts_valid check (
  total_amount >= 0
  and coalesce(tax_amount, 0) >= 0
  and (net_amount is null or (net_amount >= 0 and net_amount <= total_amount))
);

alter table public.commission_installments drop constraint if exists commission_installments_amount_positive;
alter table public.commission_installments add constraint commission_installments_amount_positive check (amount > 0);

alter table public.sales validate constraint sales_value_positive;

-- ---------------------------------------------------------------------------
-- 6. Status de contas a pagar coerente com o valor pago
-- ---------------------------------------------------------------------------
alter table public.payables drop constraint if exists payables_cash_status_consistency;
alter table public.payables add constraint payables_cash_status_consistency check (
  (status in ('open', 'overdue') and paid_amount = 0)
  or (status = 'partial' and paid_amount > 0 and paid_amount < amount)
  or (status = 'paid' and paid_amount = amount)
  or (status = 'cancelled' and paid_amount = 0)
);

-- ---------------------------------------------------------------------------
-- 7. Dia de Fortaleza nas baixas, estornos e transferências
--
-- As funções gravam `settle_at::date` como data do caixa. Com o banco em UTC,
-- uma baixa às 22h de Fortaleza (01h UTC) caía no dia seguinte. O fuso passa a
-- valer só dentro destas funções; o resto do banco continua em UTC.
-- ---------------------------------------------------------------------------
alter function public.settle_payable(uuid, numeric, timestamptz, text, text, text, uuid) set timezone = 'America/Fortaleza';
alter function public.settle_receivable(uuid, numeric, timestamptz, text, text, text, uuid, text) set timezone = 'America/Fortaleza';
alter function public.reverse_payable_settlement(uuid, timestamptz, text, uuid) set timezone = 'America/Fortaleza';
alter function public.reverse_receivable_settlement(uuid, timestamptz, text, uuid) set timezone = 'America/Fortaleza';
alter function public.reopen_payable(uuid, text) set timezone = 'America/Fortaleza';
alter function public.reopen_receivable(uuid, text) set timezone = 'America/Fortaleza';
alter function public.save_receivable_entry(uuid, jsonb, jsonb, jsonb) set timezone = 'America/Fortaleza';
alter function public.register_account_transfer(uuid, text, text, numeric, date, text) set timezone = 'America/Fortaleza';

-- ---------------------------------------------------------------------------
-- 8. Caixa sem conta herda a conta do título
--
-- O botão "Dar baixa" não mandava a conta, então a baixa entrava no caixa como
-- "Sem conta informada". A tela foi corrigida; esta regra cobre qualquer outro
-- caminho que esqueça a conta.
-- ---------------------------------------------------------------------------
create or replace function private.fill_transaction_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if nullif(trim(new.account), '') is null then
    if new.payable_id is not null then
      select nullif(trim(p.account), '') into new.account from public.payables p where p.id = new.payable_id;
    elsif new.receivable_id is not null then
      select nullif(trim(r.account), '') into new.account from public.receivables r where r.id = new.receivable_id;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function private.fill_transaction_account() from public, anon, authenticated;

drop trigger if exists transactions_fill_account on public.transactions;
create trigger transactions_fill_account
  before insert on public.transactions
  for each row execute function private.fill_transaction_account();

-- ---------------------------------------------------------------------------
-- 9. Permissões padrão
-- ---------------------------------------------------------------------------
alter default privileges for role postgres in schema public
  revoke truncate, references, trigger on tables from anon, authenticated;
alter default privileges for role postgres
  revoke execute on functions from public;

revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
revoke all on table public.integration_ignored_records, public.import_planilha_caixa from anon, authenticated;

revoke execute on function public.register_account_transfer(uuid, text, text, numeric, date, text) from public, anon;
revoke execute on function public.delete_account_transfer(uuid) from public, anon;
revoke execute on function public.sync_transaction_in_result() from public, anon, authenticated;
revoke execute on function public.sync_in_result_from_chart_account() from public, anon, authenticated;
grant execute on function public.register_account_transfer(uuid, text, text, numeric, date, text) to authenticated;
grant execute on function public.delete_account_transfer(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 10. Verificação em duas etapas (opcional) valendo também no banco
--
-- Quem NÃO ativou continua como sempre (só senha). Quem ativou só lê ou grava
-- depois de digitar o código (sessão aal2): sem isso, a senha sozinha ainda
-- abriria os dados pela API, contornando a tela.
-- ---------------------------------------------------------------------------
create or replace function private.mfa_satisfied()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
      or not exists (
        select 1 from auth.mfa_factors f
         where f.user_id = (select auth.uid())
           and f.status = 'verified'
      );
$$;

revoke all on function private.mfa_satisfied() from public, anon;
grant execute on function private.mfa_satisfied() to authenticated;

do $$
declare t record;
begin
  for t in
    select c.relname
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relkind = 'r'
       and c.relrowsecurity
  loop
    execute format('drop policy if exists %I on public.%I', t.relname || '_mfa', t.relname);
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated using (private.mfa_satisfied()) with check (private.mfa_satisfied())',
      t.relname || '_mfa', t.relname
    );
  end loop;
end $$;

drop policy if exists financial_attachments_mfa on storage.objects;
create policy financial_attachments_mfa on storage.objects as restrictive for all to authenticated
  using (bucket_id <> 'financial-attachments' or private.mfa_satisfied())
  with check (bucket_id <> 'financial-attachments' or private.mfa_satisfied());
