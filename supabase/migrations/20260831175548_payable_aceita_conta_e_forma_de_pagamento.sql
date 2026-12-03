-- ===========================================================================
-- Conta bancária e forma de pagamento nas contas a pagar.
--
-- As funções de gravação ignoravam os dois campos, então tudo que era lançado
-- pela tela nascia sem conta e sem forma de pagamento — e ficava de fora do
-- agrupamento por conta. Agora ambos são aceitos e validados.
--
-- O vocabulário é o mesmo já usado nas liquidações (pix, transfer, boleto,
-- card, cash, check, other), para os relatórios não terem dois dicionários.
-- (Copiada de supabase_migrations.schema_migrations da produção.)
-- ===========================================================================
create or replace function public.save_payable_entry(target_id uuid, payload jsonb)
 returns payables
 language plpgsql
 set search_path to ''
as $function$
declare
  p public.payables;
  target_company uuid;
  requested_amount numeric;
  requested_recurrence text;
  requested_method text;
  requested_account text;
begin
  target_company := nullif(payload->>'companyId', '')::uuid;
  requested_amount := coalesce(nullif(payload->>'amount', '')::numeric, 0);
  requested_recurrence := coalesce(nullif(payload->>'recurrence', ''), 'once');
  requested_method := nullif(trim(payload->>'paymentMethod'), '');
  requested_account := nullif(trim(payload->>'account'), '');

  if target_company is null then
    raise exception 'Empresa obrigatoria';
  end if;
  if not private.can_manage_finance(target_company) then
    raise exception 'Acesso negado';
  end if;
  if nullif(trim(payload->>'description'), '') is null then
    raise exception 'Descricao obrigatoria';
  end if;
  if requested_amount <= 0 then
    raise exception 'Valor deve ser positivo';
  end if;
  if nullif(payload->>'dueDate', '') is null then
    raise exception 'Vencimento obrigatorio';
  end if;
  if requested_recurrence not in ('once', 'weekly', 'monthly', 'quarterly', 'yearly', 'installment') then
    raise exception 'Recorrencia invalida';
  end if;
  if requested_method is not null
     and requested_method not in ('pix', 'transfer', 'boleto', 'card', 'cash', 'check', 'other') then
    raise exception 'Forma de pagamento invalida';
  end if;

  if target_id is null then
    insert into public.payables(
      company_id, supplier_id, employee_id, description, amount, due_date,
      competence_date, category_id, cost_center_id, recurrence,
      installment_number, total_installments, parent_payable_id, status,
      payment_method, account, proof_url, notes
    )
    values (
      target_company,
      nullif(payload->>'supplierId', '')::uuid,
      nullif(payload->>'employeeId', '')::uuid,
      trim(payload->>'description'),
      requested_amount,
      (payload->>'dueDate')::date,
      nullif(payload->>'competenceDate', '')::date,
      nullif(payload->>'categoryId', '')::uuid,
      nullif(payload->>'costCenterId', '')::uuid,
      requested_recurrence,
      nullif(payload->>'installmentNumber', '')::integer,
      nullif(payload->>'totalInstallments', '')::integer,
      nullif(payload->>'parentPayableId', '')::uuid,
      'open',
      requested_method,
      requested_account,
      nullif(payload->>'proofUrl', ''),
      nullif(payload->>'notes', '')
    )
    returning * into p;
  else
    select * into p from public.payables where id = target_id for update;

    if p.id is null or p.company_id <> target_company then
      raise exception 'Conta a pagar nao encontrada';
    end if;
    if p.paid_amount > 0
       or p.status in ('partial', 'paid')
       or exists (select 1 from public.settlements s where s.payable_id = p.id)
       or exists (select 1 from public.transactions t where t.payable_id = p.id) then
      raise exception 'Conta com pagamento nao pode ser editada; preserve o historico financeiro';
    end if;
    if exists (select 1 from public.commission_splits cs where cs.payable_id = p.id) then
      raise exception 'Conta vinculada a comissao deve ser ajustada no modulo de comissoes';
    end if;

    update public.payables
       set supplier_id = nullif(payload->>'supplierId', '')::uuid,
           employee_id = nullif(payload->>'employeeId', '')::uuid,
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
           updated_at = now()
     where id = p.id
     returning * into p;
  end if;

  return p;
end;
$function$;
