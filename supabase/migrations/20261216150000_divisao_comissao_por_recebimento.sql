-- ---------------------------------------------------------------------------
-- Divisão da comissão registrada a cada recebimento
--
-- As construtoras costumam pagar a comissão em partes. Até aqui só existia o
-- total de cada lado (corretor / imobiliária): nada dizia quanto de cada
-- recebimento era de quem, a parte da imobiliária ficava "Pendente" para
-- sempre e o status da comissão só mudava quando a parcela era quitada.
--
-- 1. commission_split_allocations: para cada recebimento (e estorno) de uma
--    comissão, a parte de cada beneficiário, proporcional ao valor de cada
--    divisão, calculada pelo acumulado: a soma de cada recebimento fecha com o
--    valor recebido e, quando a comissão quita, cada parte fecha no seu total.
-- 2. Status recalculados sempre que o recebido muda:
--    - comissão: pendente / parcial / recebida;
--    - parte da imobiliária: "paid" (recebida) quando a comissão é toda
--      recebida, "pending" enquanto falta algo (volta se houver estorno).
-- 3. Carga dos recebimentos que já existem e acerto dos status atuais.
--
-- Só o banco escreve nesta tabela (gatilhos); a tela apenas lê.
-- ---------------------------------------------------------------------------

create table if not exists public.commission_split_allocations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  commission_id uuid not null references public.commissions(id) on delete cascade,
  split_id uuid not null references public.commission_splits(id) on delete cascade,
  settlement_id uuid not null references public.settlements(id) on delete cascade,
  amount numeric(14, 2) not null,
  allocated_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint commission_split_allocations_unique unique (settlement_id, split_id)
);

create index if not exists commission_split_allocations_commission_idx on public.commission_split_allocations(commission_id);
create index if not exists commission_split_allocations_split_idx on public.commission_split_allocations(split_id);

alter table public.commission_split_allocations enable row level security;

drop policy if exists commission_split_allocations_select on public.commission_split_allocations;
create policy commission_split_allocations_select on public.commission_split_allocations
  for select to authenticated
  using (private.is_company_member(company_id));

-- Corretor com login só vê a própria parte (mesma regra das divisões).
drop policy if exists commission_split_allocations_broker_scope on public.commission_split_allocations;
create policy commission_split_allocations_broker_scope on public.commission_split_allocations
  as restrictive for select to authenticated
  using (
    not private.is_broker(company_id)
    or exists (
      select 1
        from public.commission_splits cs
       where cs.id = commission_split_allocations.split_id
         and cs.beneficiary_id in (select private.my_employee_ids(company_id))
    )
  );

drop policy if exists commission_split_allocations_mfa on public.commission_split_allocations;
create policy commission_split_allocations_mfa on public.commission_split_allocations
  as restrictive for all to authenticated
  using (private.mfa_satisfied())
  with check (private.mfa_satisfied());

revoke all on table public.commission_split_allocations from anon, authenticated;
grant select on table public.commission_split_allocations to authenticated;

-- ---------------------------------------------------------------------------
-- Divide um recebimento (ou estorno) entre as partes da comissão
-- ---------------------------------------------------------------------------
create or replace function private.allocate_commission_settlement(target_settlement uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  st public.settlements;
  target_commission uuid;
  total numeric;
  received_before numeric;
  allocated numeric := 0;
  share numeric;
  split record;
  split_count integer;
  idx integer := 0;
begin
  select * into st from public.settlements where id = target_settlement;

  if st.id is null or st.receivable_id is null or st.type not in ('receipt', 'reversal') then
    return;
  end if;

  if exists (select 1 from public.commission_split_allocations a where a.settlement_id = st.id) then
    return;
  end if;

  select ci.commission_id
    into target_commission
    from public.receivables r
    join public.commission_installments ci on ci.id = r.commission_installment_id
   where r.id = st.receivable_id;

  if target_commission is null then
    return;
  end if;

  -- Estorno: devolve exatamente o que o recebimento original deu a cada parte.
  if st.type = 'reversal' then
    insert into public.commission_split_allocations(company_id, commission_id, split_id, settlement_id, amount, allocated_at)
    select st.company_id, a.commission_id, a.split_id, st.id, -a.amount, st.settled_at
      from public.commission_split_allocations a
     where a.settlement_id = st.reversal_of;

    return;
  end if;

  select coalesce(sum(cs.amount), 0), count(*)
    into total, split_count
    from public.commission_splits cs
   where cs.commission_id = target_commission
     and cs.amount > 0;

  if total <= 0 then
    return;
  end if;

  select coalesce(sum(a.amount), 0)
    into received_before
    from public.commission_split_allocations a
   where a.commission_id = target_commission;

  -- Divide pelo acumulado (o que cada parte deveria ter recebido até aqui menos
  -- o que já recebeu): quando a comissão quita, cada parte fecha no seu total.
  -- Imobiliária por último: fica com os centavos do arredondamento.
  for split in
    select cs.id,
           cs.amount,
           coalesce((select sum(a.amount) from public.commission_split_allocations a where a.split_id = cs.id), 0) as already
      from public.commission_splits cs
     where cs.commission_id = target_commission
       and cs.amount > 0
     order by (cs.beneficiary_type = 'brokerage'), cs.beneficiary_type, cs.id
  loop
    idx := idx + 1;
    if idx = split_count then
      share := st.amount - allocated;
    else
      share := round((received_before + st.amount) * split.amount / total, 2) - split.already;
    end if;
    allocated := allocated + share;

    insert into public.commission_split_allocations(company_id, commission_id, split_id, settlement_id, amount, allocated_at)
    values (st.company_id, target_commission, split.id, st.id, share, st.settled_at);
  end loop;
end;
$$;

revoke all on function private.allocate_commission_settlement(uuid) from public, anon, authenticated;

create or replace function private.allocate_commission_settlement_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.allocate_commission_settlement(new.id);

  return new;
end;
$$;

revoke all on function private.allocate_commission_settlement_trigger() from public, anon, authenticated;

drop trigger if exists settlements_allocate_commission on public.settlements;
create trigger settlements_allocate_commission
  after insert on public.settlements
  for each row
  when (new.receivable_id is not null and new.type in ('receipt', 'reversal'))
  execute function private.allocate_commission_settlement_trigger();

-- ---------------------------------------------------------------------------
-- Status da comissão e da parte da imobiliária a partir do que foi recebido
-- ---------------------------------------------------------------------------
create or replace function private.computed_commission_status(target_commission uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  expected numeric;
  received numeric;
begin
  select coalesce(sum(r.amount), 0), coalesce(sum(r.received_amount), 0)
    into expected, received
    from public.commission_installments ci
    join public.receivables r on r.id = ci.receivable_id
   where ci.commission_id = target_commission
     and r.status <> 'cancelled';

  if expected <= 0 then
    return null; -- sem título a receber: o status fica como está
  end if;

  return case
    when received >= expected then 'received'
    when received > 0 then 'partial'
    else 'pending'
  end;
end;
$$;

revoke all on function private.computed_commission_status(uuid) from public, anon, authenticated;

create or replace function private.refresh_commission_status(target_commission uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  computed text;
begin
  if target_commission is null then
    return;
  end if;

  computed := private.computed_commission_status(target_commission);
  if computed is null then
    return;
  end if;

  update public.commissions c
     set status = computed
   where c.id = target_commission
     and c.status <> 'cancelled'
     and c.status is distinct from computed;

  update public.commission_splits cs
     set status = case when computed = 'received' then 'paid' else 'pending' end
   where cs.commission_id = target_commission
     and cs.beneficiary_type = 'brokerage'
     and cs.status in ('pending', 'paid')
     and cs.status is distinct from case when computed = 'received' then 'paid' else 'pending' end;
end;
$$;

revoke all on function private.refresh_commission_status(uuid) from public, anon, authenticated;

create or replace function private.refresh_commission_status_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.refresh_commission_status(
    (select ci.commission_id from public.commission_installments ci where ci.id = new.commission_installment_id)
  );

  return new;
end;
$$;

revoke all on function private.refresh_commission_status_trigger() from public, anon, authenticated;

drop trigger if exists receivables_refresh_commission_status on public.receivables;
create trigger receivables_refresh_commission_status
  after insert or update of amount, received_amount, status on public.receivables
  for each row
  when (new.commission_installment_id is not null)
  execute function private.refresh_commission_status_trigger();

-- As rotinas antigas de recebimento/estorno ainda gravam o status da comissão
-- olhando só parcelas quitadas (um estorno parcial voltava para "pendente").
-- Este gatilho faz valer sempre o status calculado pelo valor recebido.
create or replace function private.commission_status_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  computed text;
begin
  if new.status = 'cancelled' then
    return new;
  end if;

  computed := private.computed_commission_status(new.id);
  if computed is not null then
    new.status := computed;
  end if;

  return new;
end;
$$;

revoke all on function private.commission_status_guard() from public, anon, authenticated;

drop trigger if exists commissions_status_guard on public.commissions;
create trigger commissions_status_guard
  before update of status on public.commissions
  for each row execute function private.commission_status_guard();

-- ---------------------------------------------------------------------------
-- Carga do que já existe
-- ---------------------------------------------------------------------------
do $$
declare
  st record;
  c record;
begin
  -- recebimentos primeiro, estornos depois (o estorno copia o original)
  for st in
    select s.id
      from public.settlements s
      join public.receivables r on r.id = s.receivable_id
     where r.commission_installment_id is not null
       and s.type in ('receipt', 'reversal')
     order by (s.type = 'reversal'), s.settled_at, s.created_at
  loop
    perform private.allocate_commission_settlement(st.id);
  end loop;

  for c in select id from public.commissions loop
    perform private.refresh_commission_status(c.id);
  end loop;
end;
$$;
