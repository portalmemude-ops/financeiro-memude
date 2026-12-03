-- Mesma inclusão de conta e forma de pagamento na função de edição.
-- Também propaga a conta para o caixa quando o lançamento ainda não tem uma,
-- para não deixar movimento sem conta na tela "Contas e Saldos".
-- (Copiada de supabase_migrations.schema_migrations da produção.)
create or replace function public.update_payable_entry(target_id uuid, payload jsonb)
 returns payables
 language plpgsql
 set search_path to ''
as $function$
declare
  p public.payables;
  target_company uuid;
  requested_amount numeric;
  requested_recurrence text;
  requested_supplier uuid;
  requested_employee uuid;
  requested_method text;
  requested_account text;
  has_commission boolean;
begin
  target_company := nullif(payload->>'companyId', '')::uuid;
  requested_amount := coalesce(nullif(payload->>'amount', '')::numeric, 0);
  requested_recurrence := coalesce(nullif(payload->>'recurrence', ''), 'once');
  requested_supplier := nullif(payload->>'supplierId', '')::uuid;
  requested_employee := nullif(payload->>'employeeId', '')::uuid;
  requested_method := nullif(trim(payload->>'paymentMethod'), '');
  requested_account := nullif(trim(payload->>'account'), '');

  if target_company is null then raise exception 'Empresa obrigatoria'; end if;
  if not private.can_manage_finance(target_company) then raise exception 'Acesso negado'; end if;
  if nullif(trim(payload->>'description'), '') is null then raise exception 'Descricao obrigatoria'; end if;
  if requested_amount <= 0 then raise exception 'Valor deve ser positivo'; end if;
  if nullif(payload->>'dueDate', '') is null then raise exception 'Vencimento obrigatorio'; end if;
  if requested_recurrence not in ('once', 'weekly', 'monthly', 'quarterly', 'yearly', 'installment') then
    raise exception 'Recorrencia invalida';
  end if;
  if requested_method is not null
     and requested_method not in ('pix', 'transfer', 'boleto', 'card', 'cash', 'check', 'other') then
    raise exception 'Forma de pagamento invalida';
  end if;

  select * into p from public.payables where id = target_id for update;

  if p.id is null or p.company_id <> target_company then raise exception 'Conta a pagar nao encontrada'; end if;
  if requested_amount < p.paid_amount then
    raise exception 'Valor total nao pode ser menor que o valor ja pago';
  end if;

  select exists (select 1 from public.commission_splits cs where cs.payable_id = p.id) into has_commission;

  if has_commission
     and (requested_amount <> p.amount
          or requested_supplier is distinct from p.supplier_id
          or requested_employee is distinct from p.employee_id) then
    raise exception 'Valor e beneficiario de repasse devem ser ajustados no modulo de comissoes';
  end if;

  update public.payables
     set supplier_id = requested_supplier,
         employee_id = requested_employee,
         description = trim(payload->>'description'),
         amount = requested_amount,
         due_date = (payload->>'dueDate')::date,
         competence_date = nullif(payload->>'competenceDate', '')::date,
         category_id = nullif(payload->>'categoryId', '')::uuid,
         cost_center_id = nullif(payload->>'costCenterId', '')::uuid,
         recurrence = requested_recurrence,
         payment_method = coalesce(requested_method, p.payment_method),
         account = coalesce(requested_account, p.account),
         proof_url = nullif(payload->>'proofUrl', ''),
         notes = nullif(payload->>'notes', ''),
         status = case
           when p.paid_amount = requested_amount and p.paid_amount > 0 then 'paid'
           when p.paid_amount > 0 then 'partial'
           when p.status = 'cancelled' then 'cancelled'
           else 'open'
         end,
         paid_at = case
           when p.paid_amount = requested_amount and p.paid_amount > 0 then p.paid_at
           else null
         end,
         updated_at = now()
   where id = p.id
   returning * into p;

  -- Corrige somente a classificação do caixa histórico. Valor, data e vínculo
  -- com a baixa não são alterados; a conta só é preenchida se estiver vazia.
  update public.transactions
     set description = case when is_reversal then 'Estorno: ' || p.description else p.description end,
         category_id = p.category_id,
         cost_center_id = p.cost_center_id,
         account = coalesce(nullif(trim(account), ''), p.account)
   where payable_id = p.id;

  if has_commission then
    update public.commission_splits
       set status = case when p.status = 'paid' then 'paid' else 'pending' end
     where payable_id = p.id;
  end if;

  return p;
end;
$function$;
