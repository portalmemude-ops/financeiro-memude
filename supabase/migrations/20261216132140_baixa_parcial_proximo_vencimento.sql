-- ---------------------------------------------------------------------------
-- Baixa parcial com vencimento da próxima parcela
--
-- Repasses de comissão (e qualquer conta a pagar) podem ser pagos em partes.
-- Na baixa parcial, a tela pede a data em que o restante será pago; a conta
-- continua "Pago em parte" e passa a vencer nessa data. Sem a data, o
-- vencimento fica como estava (comportamento anterior).
--
-- O parâmetro novo entra no fim e tem valor padrão, então chamadas antigas
-- com 7 argumentos continuam funcionando.
-- ---------------------------------------------------------------------------
drop function if exists public.settle_payable(uuid, numeric, timestamptz, text, text, text, uuid);

create or replace function public.settle_payable(
  target_id uuid,
  settle_amount numeric,
  settle_at timestamptz default now(),
  method text default null,
  account_name text default null,
  proof text default null,
  request_key uuid default gen_random_uuid(),
  next_due date default null
)
returns public.payables
language plpgsql
set search_path to ''
set timezone to 'America/Fortaleza'
as $$
declare
  p public.payables;
  existing public.settlements;
  new_settlement_id uuid;
  remaining numeric;
begin
  select *
    into p
    from public.payables
   where id = target_id
   for update;

  if p.id is null then raise exception 'Conta a pagar nao encontrada'; end if;
  if not private.can_manage_finance(p.company_id) then raise exception 'Acesso negado'; end if;

  if request_key is not null then
    select * into existing
      from public.settlements
     where request_id = request_key;

    if existing.id is not null then
      if existing.payable_id = p.id
         and existing.type = 'payment'
         and existing.amount = settle_amount then
        return p;
      end if;
      raise exception 'Chave de idempotencia reutilizada em outra operacao';
    end if;
  end if;

  if p.status = 'cancelled' then raise exception 'Conta cancelada nao pode ser paga'; end if;
  remaining := p.amount - p.paid_amount;
  if settle_amount <= 0 or settle_amount > remaining then raise exception 'Valor de pagamento invalido'; end if;
  if method is not null
     and method not in ('pix', 'transfer', 'boleto', 'card', 'cash', 'check', 'other') then
    raise exception 'Forma de pagamento invalida';
  end if;
  if next_due is not null
     and settle_amount < remaining
     and next_due < settle_at::date then
    raise exception 'Vencimento da proxima parcela nao pode ser anterior ao pagamento';
  end if;

  insert into public.settlements(
    company_id, payable_id, type, amount, settled_at, payment_method,
    account, proof_url, request_id, created_by
  )
  values (
    p.company_id, p.id, 'payment', settle_amount, settle_at, method,
    account_name, proof, request_key, (select auth.uid())
  )
  returning id into new_settlement_id;

  insert into public.transactions(
    company_id, type, amount, date, description, account, category_id,
    cost_center_id, payable_id, settlement_id
  )
  values (
    p.company_id, 'expense', settle_amount, settle_at::date, p.description,
    account_name, p.category_id, p.cost_center_id, p.id, new_settlement_id
  );

  update public.payables
     set paid_amount = paid_amount + settle_amount,
         paid_at = case when paid_amount + settle_amount = amount then settle_at else null end,
         payment_method = coalesce(method, payment_method),
         account = coalesce(account_name, account),
         proof_url = coalesce(proof, proof_url),
         status = case when paid_amount + settle_amount = amount then 'paid' else 'partial' end,
         due_date = case
           when paid_amount + settle_amount < amount and next_due is not null then next_due
           else due_date
         end,
         updated_at = now()
   where id = p.id
   returning * into p;

  if p.status = 'paid' then
    update public.commission_splits
       set status = 'paid'
     where payable_id = p.id
       and status = 'pending';
  end if;

  return p;
end;
$$;

revoke all on function public.settle_payable(uuid, numeric, timestamptz, text, text, text, uuid, date) from public, anon;
grant execute on function public.settle_payable(uuid, numeric, timestamptz, text, text, text, uuid, date) to authenticated;
