-- ---------------------------------------------------------------------------
-- Divisão da comissão: nenhuma parte passa do próprio total
--
-- Quando a construtora paga um pouco mais que a soma das partes (ex.: Ulisses,
-- comissão líquida 7.983,41 e partes de 3.991,70 + 3.991,70), o centavo a mais
-- ia para o corretor. Agora cada parte tem teto no seu valor e o excesso fica
-- com a imobiliária. As comissões já afetadas são redivididas.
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
  -- Imobiliária por último: fica com os centavos do arredondamento e com o que
  -- passar da soma das partes (ex.: construtora pagou um centavo a mais).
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
      -- teto: nenhuma parte passa do próprio total; o que sobrar fica com a imobiliária
      share := greatest(least(round((received_before + st.amount) * split.amount / total, 2), split.amount) - split.already, 0);
    end if;
    allocated := allocated + share;

    insert into public.commission_split_allocations(company_id, commission_id, split_id, settlement_id, amount, allocated_at)
    values (st.company_id, target_commission, split.id, st.id, share, st.settled_at);
  end loop;
end;
$$;

revoke all on function private.allocate_commission_settlement(uuid) from public, anon, authenticated;

do $$
declare
  c record;
  st record;
begin
  for c in
    select distinct cs.commission_id as id
      from public.commission_splits cs
     where cs.beneficiary_type <> 'brokerage'
       and (select coalesce(sum(a.amount), 0) from public.commission_split_allocations a where a.split_id = cs.id) > cs.amount
  loop
    delete from public.commission_split_allocations a where a.commission_id = c.id;

    for st in
      select s.id
        from public.settlements s
        join public.receivables r on r.id = s.receivable_id
        join public.commission_installments ci on ci.id = r.commission_installment_id
       where ci.commission_id = c.id
         and s.type in ('receipt', 'reversal')
       order by s.settled_at, s.created_at
    loop
      perform private.allocate_commission_settlement(st.id);
    end loop;
  end loop;
end;
$$;
