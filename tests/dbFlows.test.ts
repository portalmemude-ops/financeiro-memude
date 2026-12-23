// ============================================================================
// Fluxos financeiros testados num Postgres de verdade (PGlite), com o banco
// recriado a partir de TODAS as migrations do repositório, inclusive as da
// auditoria de 03/12/2026. Cada cenário roda como um usuário logado, com as
// regras de acesso (RLS) valendo, igual à produção. Nada toca a produção.
// ============================================================================
import assert from 'node:assert/strict'
import type { PGlite } from '@electric-sql/pglite'
import { asUser, createTestDatabase } from './db/harness'

const COMPANY = '5f82f8ea-a7dd-4e8f-b3a4-6b418740d0c6'

const USERS = {
  owner: '00000000-0000-4000-8000-000000000001', // super_admin
  admin: '00000000-0000-4000-8000-000000000002', // admin
  finance: '00000000-0000-4000-8000-000000000003', // financial (Adriana)
  broker: '00000000-0000-4000-8000-000000000004', // corretor com login
  viewer: '00000000-0000-4000-8000-000000000005', // só leitura
  mfa: '00000000-0000-4000-8000-000000000006', // financial com duas etapas ativada
}

let passed = 0
async function check(name: string, fn: () => Promise<void>) {
  await fn()
  passed++
}

async function rejects(promise: Promise<unknown>, pattern: RegExp, name: string) {
  try {
    await promise
  }
  catch (error) {
    assert.match((error as Error).message, pattern, name)

    return
  }
  assert.fail(`${name}: deveria ter sido recusado`)
}

async function setup(db: PGlite) {
  // Cadastro só por convite é regra do auth; aqui os usuários nascem direto.
  await db.exec('alter table auth.users disable trigger user')
  for (const [name, id] of Object.entries(USERS))
    await db.query('insert into auth.users(id, email) values ($1, $2)', [id, `${name}@teste.local`])

  const roles: Record<string, string> = { owner: 'super_admin', admin: 'admin', finance: 'financial', broker: 'broker', viewer: 'viewer', mfa: 'financial' }
  for (const [name, role] of Object.entries(roles))
    await db.query('insert into public.company_members(company_id, user_id, role) values ($1, $2, $3) on conflict do nothing', [COMPANY, USERS[name as keyof typeof USERS], role])

  await db.query('insert into auth.mfa_factors(user_id, status) values ($1, \'verified\')', [USERS.mfa])
}

async function main() {
  const { db } = await createTestDatabase()

  await setup(db)

  const as = <T>(user: keyof typeof USERS, fn: (tx: PGlite) => Promise<T>, claims?: Record<string, unknown>) => asUser(db, USERS[user], fn, claims)
  const one = async <T = Record<string, any>>(tx: PGlite, sql: string, params: unknown[] = []) => (await tx.query<T>(sql, params)).rows[0]

  // ---- Contas a pagar ---------------------------------------------------------
  const payable = await as('finance', tx => one(tx, 'select * from public.save_payable_entry(null, $1)', [{
    companyId: COMPANY, description: 'Aluguel dezembro', amount: 1000, dueDate: '2026-12-05', account: 'Conta MeMude', paymentMethod: 'boleto',
  }]))

  await check('baixa às 22h30 de Fortaleza entra no caixa no mesmo dia', async () => {
    const saved = await as('finance', tx => one(tx, 'select * from public.settle_payable($1, 400, $2, \'pix\', null, null, gen_random_uuid())', [payable.id, '2026-12-03T22:30:00-03:00']))

    assert.equal(saved.status, 'partial')
    assert.equal(Number(saved.paid_amount), 400)

    const tx = await one(db, 'select date::text as date, account from public.transactions where payable_id = $1 and not is_reversal order by created_at limit 1', [payable.id])

    assert.equal(tx.date, '2026-12-03', 'data do caixa no dia de Fortaleza')
    assert.equal(tx.account, 'Conta MeMude', 'sem conta escolhida, herda a conta da conta a pagar')
  })

  await check('segunda baixa quita a conta e o status fica coerente', async () => {
    const saved = await as('finance', tx => one(tx, 'select * from public.settle_payable($1, 600, now(), \'pix\', \'Conta MeMude\', null, gen_random_uuid())', [payable.id]))

    assert.equal(saved.status, 'paid')
    assert.equal(Number(saved.paid_amount), 1000)
  })

  await check('baixa acima do restante é recusada', async () => {
    await rejects(as('finance', tx => one(tx, 'select * from public.settle_payable($1, 1, now(), null, null, null, gen_random_uuid())', [payable.id])), /invalido|inválido/i, 'valor acima do restante')
  })

  await check('reabrir estorna o pagamento e zera o efeito no caixa', async () => {
    const saved = await as('finance', tx => one(tx, 'select * from public.reopen_payable($1, \'teste de estorno\')', [payable.id]))

    assert.equal(saved.status, 'open')
    assert.equal(Number(saved.paid_amount), 0)

    const balance = await one(db, `select coalesce(sum(case when is_reversal then -amount else amount end), 0)::numeric as total
      from public.transactions where payable_id = $1`, [payable.id])

    assert.equal(Number(balance.total), 0, 'pagamentos e estornos se anulam')
  })

  await check('conta com histórico de baixa não pode ser apagada', async () => {
    await rejects(as('admin', tx => one(tx, 'select public.delete_payable_entry($1)', [payable.id])), /./, 'exclusão de conta com baixa')
  })

  await check('perfil só leitura não dá baixa', async () => {
    await rejects(as('viewer', tx => one(tx, 'select * from public.settle_payable($1, 10, now(), null, null, null, gen_random_uuid())', [payable.id])), /negado|encontrad/i, 'viewer sem baixa')
  })

  await check('valor com 3 casas é arredondado para centavos', async () => {
    const saved = await as('finance', tx => one(tx, 'select * from public.save_payable_entry(null, $1)', [{ companyId: COMPANY, description: 'Centavos', amount: 10.005, dueDate: '2026-12-10' }]))

    assert.equal(String(saved.amount), '10.01')
  })

  // ---- Repasse pago em parcelas ------------------------------------------------
  const repasse = await as('finance', tx => one(tx, 'select * from public.save_payable_entry(null, $1)', [{
    companyId: COMPANY, description: 'Comissão corretor — teste parcelado', amount: 3991.70, dueDate: '2027-01-31', account: 'Conta MeMude',
  }]))

  await check('baixa parcial com vencimento da próxima parcela muda o vencimento do restante', async () => {
    const saved = await as('finance', tx => one(tx, 'select *, due_date::text as due from public.settle_payable($1, 1995.85, $2, \'pix\', null, null, gen_random_uuid(), $3)', [repasse.id, '2026-12-11T10:00:00-03:00', '2026-12-17']))

    assert.equal(saved.status, 'partial')
    assert.equal(Number(saved.paid_amount), 1995.85)
    assert.equal(saved.due, '2026-12-17', 'restante vence na data informada')
  })

  await check('vencimento da próxima parcela antes do pagamento é recusado', async () => {
    await rejects(as('finance', tx => one(tx, 'select * from public.settle_payable($1, 100, $2, null, null, null, gen_random_uuid(), $3)', [repasse.id, '2026-12-16T10:00:00-03:00', '2026-12-10'])), /anterior/i, 'vencimento no passado')
  })

  await check('baixa parcial sem data mantém o vencimento (chamada antiga, 7 argumentos)', async () => {
    const saved = await as('finance', tx => one(tx, 'select *, due_date::text as due from public.settle_payable($1, 1000, now(), \'pix\', null, null, gen_random_uuid())', [repasse.id]))

    assert.equal(saved.status, 'partial')
    assert.equal(saved.due, '2026-12-17')
  })

  await check('última parcela quita e ignora a data de próxima parcela', async () => {
    const saved = await as('finance', tx => one(tx, 'select *, due_date::text as due from public.settle_payable($1, 995.85, now(), \'pix\', null, null, gen_random_uuid(), $2)', [repasse.id, '2027-03-01']))

    assert.equal(saved.status, 'paid')
    assert.equal(Number(saved.paid_amount), 3991.70)
    assert.equal(saved.due, '2026-12-17', 'quitação não mexe no vencimento')
  })

  // ---- Contas a receber -------------------------------------------------------
  const receivable = await as('finance', tx => one(tx, 'select * from public.save_receivable_entry(null, $1, null, null)', [{
    companyId: COMPANY, description: 'Comissão avulsa', clientName: 'Cliente Teste', amount: 2500, dueDate: '2026-12-10', invoiceRule: 'none', recurrence: 'once',
  }]))

  await check('recebimento às 23h de Fortaleza fica no dia certo e pode ser estornado', async () => {
    const saved = await as('finance', tx => one(tx, 'select * from public.settle_receivable($1, 2500, $2, \'pix\', \'Conta MeMude\', null, gen_random_uuid(), null)', [receivable.id, '2026-12-03T23:00:00-03:00']))

    assert.equal(saved.status, 'received')

    const tx = await one(db, 'select date::text as date from public.transactions where receivable_id = $1 and not is_reversal', [receivable.id])

    assert.equal(tx.date, '2026-12-03')

    const settlement = await one(db, 'select id from public.settlements where receivable_id = $1 and type = \'receipt\'', [receivable.id])
    const reversed = await as('finance', t => one(t, 'select * from public.reverse_receivable_settlement($1, now(), \'teste\', gen_random_uuid())', [settlement.id]))

    assert.equal(Number(reversed.received_amount), 0)
  })

  // ---- Comissão recebida em partes: divisão por recebimento -------------------
  const sale = await one(db, 'insert into public.sales(company_id, buyer_name, sale_value, sale_date) values ($1, \'Pamela\', 224820.81, \'2026-11-14\') returning id', [COMPANY])
  const commission = await one(db, 'insert into public.commissions(company_id, sale_id, total_amount, net_amount, receipt_type, status) values ($1, $2, 8992.83, 8049.48, \'launch_passthrough\', \'pending\') returning id', [COMPANY, sale.id])
  const commissionReceivable = await one(db, 'insert into public.receivables(company_id, sale_id, description, amount, due_date, invoice_rule, status, account) values ($1, $2, \'Comissão Laguna Ville - Pamela\', 8049.48, \'2026-12-31\', \'none\', \'open\', \'Conta MeMude\') returning id', [COMPANY, sale.id])
  const installment = await one(db, 'insert into public.commission_installments(commission_id, installment_number, amount, expected_date, status, receivable_id) values ($1, 1, 8049.48, \'2026-12-31\', \'pending\', $2) returning id', [commission.id, commissionReceivable.id])

  await db.query('update public.receivables set commission_installment_id = $1 where id = $2', [installment.id, commissionReceivable.id])

  const brokerSplit = await one(db, 'insert into public.commission_splits(commission_id, beneficiary_type, percentage, amount, status) values ($1, \'broker\', 50, 4024.74, \'pending\') returning id', [commission.id])
  const agencySplit = await one(db, 'insert into public.commission_splits(commission_id, beneficiary_type, percentage, amount, status) values ($1, \'brokerage\', 50, 4024.74, \'pending\') returning id', [commission.id])

  const allocationsOf = async (splitId: string) => Number((await one(db, 'select coalesce(sum(amount), 0)::numeric as total from public.commission_split_allocations where split_id = $1', [splitId])).total)
  const statusOf = async () => one(db, 'select c.status as commission, cs.status as agency from public.commissions c join public.commission_splits cs on cs.commission_id = c.id and cs.beneficiary_type = \'brokerage\' where c.id = $1', [commission.id])

  await check('primeira metade da comissão: metade de cada lado e comissão parcial', async () => {
    await as('finance', tx => one(tx, 'select * from public.settle_receivable($1, 4024.74, $2, \'pix\', \'Conta MeMude\', null, gen_random_uuid(), null)', [commissionReceivable.id, '2026-12-10T10:00:00-03:00']))

    assert.equal(await allocationsOf(brokerSplit.id), 2012.37, 'corretor')
    assert.equal(await allocationsOf(agencySplit.id), 2012.37, 'imobiliária')

    const st = await statusOf()

    assert.equal(st.commission, 'partial')
    assert.equal(st.agency, 'pending', 'imobiliária ainda tem o que receber')
  })

  await check('segunda metade quita: comissão recebida e parte da imobiliária recebida', async () => {
    await as('finance', tx => one(tx, 'select * from public.settle_receivable($1, 4024.74, $2, \'pix\', \'Conta MeMude\', null, gen_random_uuid(), null)', [commissionReceivable.id, '2026-12-20T10:00:00-03:00']))

    assert.equal(await allocationsOf(brokerSplit.id), 4024.74)
    assert.equal(await allocationsOf(agencySplit.id), 4024.74)

    const st = await statusOf()

    assert.equal(st.commission, 'received')
    assert.equal(st.agency, 'paid')

    const rows = await db.query<{ n: number }>('select count(*)::int as n from public.commission_split_allocations where commission_id = $1', [commission.id])

    assert.equal(rows.rows[0].n, 4, 'dois recebimentos x duas partes')
  })

  await check('estorno de um recebimento devolve a parte de cada lado e reabre a imobiliária', async () => {
    const last = await one(db, 'select id from public.settlements where receivable_id = $1 and type = \'receipt\' order by settled_at desc limit 1', [commissionReceivable.id])

    await as('finance', tx => one(tx, 'select * from public.reverse_receivable_settlement($1, now(), \'teste\', gen_random_uuid())', [last.id]))

    assert.equal(await allocationsOf(brokerSplit.id), 2012.37)
    assert.equal(await allocationsOf(agencySplit.id), 2012.37)

    const st = await statusOf()

    assert.equal(st.commission, 'partial')
    assert.equal(st.agency, 'pending')
  })

  await check('centavos do arredondamento: a soma das partes fecha com o recebido', async () => {
    const saved = await as('finance', tx => one(tx, 'select id from public.settle_receivable($1, 0.03, now(), null, null, null, gen_random_uuid(), null)', [commissionReceivable.id]))
    const st = await one(db, 'select id from public.settlements where receivable_id = $1 and amount = 0.03', [saved.id])
    const parts = await db.query<{ type: string; amount: string }>('select cs.beneficiary_type as type, a.amount from public.commission_split_allocations a join public.commission_splits cs on cs.id = a.split_id where a.settlement_id = $1 order by cs.beneficiary_type', [st.id])

    assert.deepEqual(parts.rows.map(r => [r.type, Number(r.amount)]), [['broker', 0.02], ['brokerage', 0.01]], 'arredondamento')
    assert.equal(parts.rows.reduce((s, r) => s + Number(r.amount), 0).toFixed(2), '0.03')
  })

  await check('valores reais da Pamela (4.024,75 + 4.024,73): cada lado fecha no seu total', async () => {
    const sale2 = await one(db, 'insert into public.sales(company_id, buyer_name, sale_value, sale_date) values ($1, \'Pamela real\', 224820.81, \'2026-11-14\') returning id', [COMPANY])
    const c2 = await one(db, 'insert into public.commissions(company_id, sale_id, total_amount, net_amount, receipt_type, status) values ($1, $2, 8992.83, 8049.48, \'launch_passthrough\', \'pending\') returning id', [COMPANY, sale2.id])
    const r2 = await one(db, 'insert into public.receivables(company_id, sale_id, description, amount, due_date, invoice_rule, status) values ($1, $2, \'Comissão 2\', 8049.48, \'2026-12-31\', \'none\', \'open\') returning id', [COMPANY, sale2.id])
    const i2 = await one(db, 'insert into public.commission_installments(commission_id, installment_number, amount, status, receivable_id) values ($1, 1, 8049.48, \'pending\', $2) returning id', [c2.id, r2.id])

    await db.query('update public.receivables set commission_installment_id = $1 where id = $2', [i2.id, r2.id])

    const b2 = await one(db, 'insert into public.commission_splits(commission_id, beneficiary_type, percentage, amount, status) values ($1, \'broker\', 50, 4024.74, \'pending\') returning id', [c2.id])
    const a2 = await one(db, 'insert into public.commission_splits(commission_id, beneficiary_type, percentage, amount, status) values ($1, \'brokerage\', 50, 4024.74, \'pending\') returning id', [c2.id])

    await as('finance', tx => one(tx, 'select id from public.settle_receivable($1, 4024.75, now(), null, null, null, gen_random_uuid(), null)', [r2.id]))
    assert.equal(await allocationsOf(b2.id), 2012.38)
    assert.equal(await allocationsOf(a2.id), 2012.37)

    await as('finance', tx => one(tx, 'select id from public.settle_receivable($1, 4024.73, now(), null, null, null, gen_random_uuid(), null)', [r2.id]))
    assert.equal(await allocationsOf(b2.id), 4024.74, 'corretor fecha no total')
    assert.equal(await allocationsOf(a2.id), 4024.74, 'imobiliária fecha no total')
  })

  await check('construtora paga um centavo a mais (Ulisses): corretor fica no total dele, sobra vai para a imobiliária', async () => {
    const sale3 = await one(db, 'insert into public.sales(company_id, buyer_name, sale_value, sale_date) values ($1, \'Ulisses\', 222975.24, \'2026-11-23\') returning id', [COMPANY])
    const c3 = await one(db, 'insert into public.commissions(company_id, sale_id, total_amount, net_amount, receipt_type, status) values ($1, $2, 8919.01, 7983.41, \'launch_passthrough\', \'pending\') returning id', [COMPANY, sale3.id])
    const r3 = await one(db, 'insert into public.receivables(company_id, sale_id, description, amount, due_date, invoice_rule, status) values ($1, $2, \'Comissão 3\', 7983.41, \'2027-01-31\', \'none\', \'open\') returning id', [COMPANY, sale3.id])
    const i3 = await one(db, 'insert into public.commission_installments(commission_id, installment_number, amount, status, receivable_id) values ($1, 1, 7983.41, \'pending\', $2) returning id', [c3.id, r3.id])

    await db.query('update public.receivables set commission_installment_id = $1 where id = $2', [i3.id, r3.id])

    const b3 = await one(db, 'insert into public.commission_splits(commission_id, beneficiary_type, percentage, amount, status) values ($1, \'broker\', 50, 3991.70, \'pending\') returning id', [c3.id])
    const a3 = await one(db, 'insert into public.commission_splits(commission_id, beneficiary_type, percentage, amount, status) values ($1, \'brokerage\', 50, 3991.70, \'pending\') returning id', [c3.id])

    await as('finance', tx => one(tx, 'select id from public.settle_receivable($1, 3991.69, now(), null, null, null, gen_random_uuid(), null)', [r3.id]))
    await as('finance', tx => one(tx, 'select id from public.settle_receivable($1, 3991.72, now(), null, null, null, gen_random_uuid(), null)', [r3.id]))

    assert.equal(await allocationsOf(b3.id), 3991.70, 'corretor no total combinado')
    assert.equal(await allocationsOf(a3.id), 3991.71, 'imobiliária fica com o centavo a mais')
  })

  await check('ninguém grava a divisão direto pela tela', async () => {
    await rejects(as('finance', tx => one(tx, 'insert into public.commission_split_allocations(company_id, commission_id, split_id, settlement_id, amount, allocated_at) select $1, $2, $3, id, 1, now() from public.settlements limit 1 returning id', [COMPANY, commission.id, brokerSplit.id])), /permission|denied|negad/i, 'insert direto')
  })

  // ---- Transferências -----------------------------------------------------------
  await check('transferência cria duas pernas fora do DRE e pode ser desfeita', async () => {
    const id = (await as('finance', tx => one<{ id: string }>(tx, 'select public.register_account_transfer($1, \'Conta MeMude\', \'Caixa\', 150, \'2026-12-03\', null) as id', [COMPANY]))).id
    const legs = await db.query<{ in_result: boolean | null }>('select in_result from public.transactions where transfer_id = $1', [id])

    assert.equal(legs.rows.length, 2)
    assert.ok(legs.rows.every(r => r.in_result === false), 'transferência fora do resultado')
    await rejects(as('finance', tx => one(tx, 'select public.delete_account_transfer($1)', [id])), /negado/i, 'financeiro não exclui transferência')
    await as('admin', tx => one(tx, 'select public.delete_account_transfer($1)', [id]))
  })

  // ---- Corretor: só o que é dele -------------------------------------------------
  const own = await one(db, 'insert into public.employees(company_id, full_name, employment_type, status, user_id) values ($1, \'Corretor Logado\', \'commission_only\', \'active\', $2) returning id', [COMPANY, USERS.broker])
  const other = await one(db, 'insert into public.employees(company_id, full_name, employment_type, status) values ($1, \'Outro Corretor\', \'commission_only\', \'active\') returning id', [COMPANY])

  await one(db, 'insert into public.payables(company_id, description, amount, due_date, employee_id) values ($1, \'Repasse do corretor logado\', 300, \'2026-12-20\', $2)', [COMPANY, own.id])
  await one(db, 'insert into public.payables(company_id, description, amount, due_date, employee_id) values ($1, \'Repasse de outro corretor\', 900, \'2026-12-20\', $2)', [COMPANY, other.id])
  await one(db, 'insert into public.sales(company_id, sale_value, buyer_name, sale_date, status, broker_id) values ($1, 300000, \'Cliente A\', \'2026-11-20\', \'completed\', $2)', [COMPANY, own.id])
  await one(db, 'insert into public.sales(company_id, sale_value, buyer_name, sale_date, status, broker_id) values ($1, 500000, \'Cliente B\', \'2026-11-21\', \'completed\', $2)', [COMPANY, other.id])

  await check('corretor não vê contas a receber, caixa nem baixas', async () => {
    const counts = await as('broker', tx => one(tx, `select
      (select count(*) from public.receivables)::int as receivables,
      (select count(*) from public.transactions)::int as transactions,
      (select count(*) from public.settlements)::int as settlements`))

    assert.deepEqual(counts, { receivables: 0, transactions: 0, settlements: 0 })
  })

  await check('corretor vê só o próprio repasse, a própria venda e o próprio cadastro', async () => {
    const seen = await as('broker', tx => one(tx, `select
      (select string_agg(description, ',') from public.payables) as payables,
      (select string_agg(buyer_name, ',') from public.sales) as sales,
      (select count(*) from public.employees)::int as employees`))

    assert.equal(seen.payables, 'Repasse do corretor logado')
    assert.equal(seen.sales, 'Cliente A')
    assert.equal(seen.employees, 1)
  })

  await check('chave Pix fica no cadastro do corretor, sobrevive à sincronização e só o financeiro altera', async () => {
    const core = '00000000-0000-4000-8000-0000000000c1'
    const sync = 'insert into public.employees(company_id, core_corretor_id, full_name, employment_type, status, source) values ($1, $2, $3, \'commission_only\', \'active\', \'memude_core\') on conflict (company_id, core_corretor_id) do update set full_name = excluded.full_name returning id, full_name, pix_key'
    const broker = await one(db, sync, [COMPANY, core, 'Corretor do Core'])

    await as('finance', tx => one(tx, 'update public.employees set pix_key = \'corretor@pix.com\' where id = $1 returning id', [broker.id]))

    const synced = await one(db, sync, [COMPANY, core, 'Corretor Renomeado'])

    assert.equal(synced.full_name, 'Corretor Renomeado')
    assert.equal(synced.pix_key, 'corretor@pix.com')

    const changed = await as('broker', tx => tx.query('update public.employees set pix_key = \'golpe@pix.com\' where id = $1 returning id', [own.id]))

    assert.equal(changed.rows.length, 0, 'corretor não troca a própria chave')

    const supplier = await as('finance', tx => one(tx, 'insert into public.suppliers(company_id, legal_name, pix_key) values ($1, \'Fornecedor Pix\', \'fornecedor@pix.com\') returning id, pix_key', [COMPANY]))

    assert.equal(supplier.pix_key, 'fornecedor@pix.com')
    assert.equal((await as('broker', tx => tx.query('update public.suppliers set pix_key = \'golpe@pix.com\' where id = $1 returning id', [supplier.id]))).rows.length, 0)
  })

  await check('anexo aceita vários arquivos por conta, separados por tipo, e corretor não os vê', async () => {
    const conta = await one(db, 'insert into public.payables(company_id, description, amount, due_date) values ($1, \'Conta com boleto\', 50, \'2026-12-20\') returning id', [COMPANY])

    const add = (kind: string, path: string) => one(db, 'insert into public.attachments(company_id, entity_type, entity_id, kind, provider, bucket_id, object_path, original_name, mime_type, size_bytes, uploaded_by) values ($1, \'payable\', $2, $3, \'internal\', \'b\', $4, $4, \'application/pdf\', 10, $5) returning kind', [COMPANY, conta.id, kind, path, USERS.finance])

    await add('boleto', 'boleto.pdf')
    await add('comprovante', 'pago-1.pdf')
    await add('comprovante', 'pago-2.pdf')
    await rejects(add('qualquer', 'x.pdf'), /attachments_kind_check/, 'tipo desconhecido é recusado')

    const count = (tx: any) => one(tx, 'select count(*)::int as n from public.attachments where entity_id = $1', [conta.id])

    assert.equal((await as('finance', count)).n, 3)
    assert.equal((await as('broker', count)).n, 0)
  })

  await check('financeiro continua vendo tudo', async () => {
    const seen = await as('finance', tx => one(tx, 'select (select count(*) from public.sales)::int as sales, (select count(*) from public.receivables)::int as receivables'))

    assert.ok(seen.sales >= 2 && seen.receivables >= 1)
  })

  // ---- Vendas históricas do Core ------------------------------------------------
  const historic = await one(db, 'insert into public.sales(company_id, sale_value, buyer_name, sale_date, status, source, core_venda_id) values ($1, 400000, \'Venda antiga\', \'2026-09-15\', \'completed\', \'memude_core\', gen_random_uuid()) returning id, core_venda_id', [COMPANY])
  const recent = await one(db, 'insert into public.sales(company_id, sale_value, buyer_name, sale_date, status, source, core_venda_id) values ($1, 400000, \'Venda nova\', \'2026-11-15\', \'completed\', \'memude_core\', gen_random_uuid()) returning id', [COMPANY])

  await check('banco recusa título de venda histórica do Core', async () => {
    await rejects(one(db, 'insert into public.receivables(company_id, description, amount, due_date, sale_id) values ($1, \'Comissão antiga\', 10000, \'2026-12-30\', $2)', [COMPANY, historic.id]), /historica|Core/i, 'venda histórica')
  })

  await check('venda nova do Core gera título normalmente', async () => {
    const row = await one(db, 'insert into public.receivables(company_id, description, amount, due_date, sale_id) values ($1, \'Comissão nova\', 10000, \'2026-12-30\', $2) returning id', [COMPANY, recent.id])

    assert.ok(row.id)
  })

  await check('venda do Core excluída aqui entra na lista de ignoradas', async () => {
    await one(db, 'delete from public.sales where id = $1', [historic.id])

    const ignored = await one(db, 'select count(*)::int as n from public.integration_ignored_records where core_id = $1', [historic.core_venda_id])

    assert.equal(ignored.n, 1)
  })

  // ---- Papéis -----------------------------------------------------------------------
  await check('admin não se promove a super_admin; super_admin pode', async () => {
    await rejects(as('admin', tx => one(tx, 'update public.company_members set role = \'super_admin\' where user_id = $1 and company_id = $2 returning user_id', [USERS.admin, COMPANY]).then(r => {
      if (!r)
        throw new Error('row-level security: nenhuma linha alterada')
    })), /row-level security|violates/i, 'admin promovendo')

    const promoted = await as('owner', tx => one(tx, 'update public.company_members set role = \'admin\' where user_id = $1 and company_id = $2 returning role', [USERS.viewer, COMPANY]))

    assert.equal(promoted.role, 'admin')
    await one(db, 'update public.company_members set role = \'viewer\' where user_id = $1', [USERS.viewer])
  })

  // ---- Verificação em duas etapas ---------------------------------------------------
  await check('quem ativou duas etapas não lê nada só com a senha', async () => {
    const withoutCode = await as('mfa', tx => one(tx, 'select (select count(*) from public.payables)::int as n'), { aal: 'aal1' })
    const withCode = await as('mfa', tx => one(tx, 'select (select count(*) from public.payables)::int as n'), { aal: 'aal2' })

    assert.equal(withoutCode.n, 0)
    assert.ok(withCode.n > 0)
  })

  await check('quem não ativou continua entrando só com a senha', async () => {
    const seen = await as('finance', tx => one(tx, 'select (select count(*) from public.payables)::int as n'), { aal: 'aal1' })

    assert.ok(seen.n > 0)
  })

  await db.close()
  console.log(`dbFlows.test: ${passed} cenários ok`)
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
