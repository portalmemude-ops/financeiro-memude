import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Garante que a migração da auditoria de 03/12/2026 mantém as travas que o
// estudo pediu. Se alguém editar o arquivo e remover uma delas, o teste quebra.
const sql = readFileSync(new URL('../supabase/migrations/20261204115514_auditoria_seguranca_e_regras.sql', import.meta.url), 'utf8')
const backfill = readFileSync(new URL('../supabase/migrations/20261204115527_preenche_conta_dos_lancamentos_sem_conta.sql', import.meta.url), 'utf8')
const coreSync = readFileSync(new URL('../supabase/functions/core-sync/index.ts', import.meta.url), 'utf8')

for (const table of ['receivables', 'transactions', 'settlements', 'invoices', 'attachments', 'clients'])
  assert.match(sql, new RegExp(`'${table}'`), `corretor bloqueado em ${table}`)
for (const policy of ['payables_broker_scope', 'employees_broker_scope', 'sales_broker_scope', 'commissions_broker_scope', 'commission_installments_broker_scope', 'commission_splits_broker_scope', 'financial_attachments_no_broker'])
  assert.match(sql, new RegExp(`create policy ${policy} [^;]*as restrictive for select`), `${policy} é restritiva`)

assert.match(sql, /s\.sale_date < date '2026-10-31'/, 'corte de vendas históricas no banco')
assert.match(sql, /create trigger receivables_block_historic_core/, 'trava em contas a receber')
assert.match(sql, /create trigger commission_splits_block_historic_core/, 'trava no repasse')
assert.match(sql, /create trigger sales_ignore_deleted_core\s+after delete on public\.sales/, 'venda excluída vira ignorada')
assert.match(sql, /commission_installments_commission_number_uidx/, 'parcela única por número')
assert.match(sql, /receivables_commission_installment_uidx/, 'um título por parcela')
assert.match(sql, /members_role_guard_(insert|update|delete)/, 'papel super_admin protegido')
assert.match(sql, /payables_cash_status_consistency/, 'status de contas a pagar coerente')
assert.match(sql, /alter function public\.settle_payable\([^)]*\) set timezone = 'America\/Fortaleza'/, 'baixa no dia de Fortaleza')
assert.match(sql, /create trigger transactions_fill_account/, 'caixa herda a conta do título')
assert.match(sql, /create or replace function private\.mfa_satisfied\(\)/, 'duas etapas valendo no banco')
assert.match(sql, /as restrictive for all to authenticated using \(private\.mfa_satisfied\(\)\)/, 'tabelas exigem o código de quem ativou')
assert.doesNotMatch(sql, /\bdelete from public\.(payables|receivables|transactions|settlements|sales)\b/i, 'migração não apaga lançamentos')
assert.doesNotMatch(sql, /\bupdate public\.(payables|receivables|transactions|settlements)\b/i, 'migração de regras não altera lançamentos')

assert.match(backfill, /set account = coalesce\(/, 'backfill só mexe na conta')
assert.doesNotMatch(backfill, /set (amount|date|status|settled_at)/, 'backfill não muda valor, data ou status')

assert.match(coreSync, /if \(!isAutoFinanceEligible\(row\.data_venda\)\) continue/, 'core-sync decide só pela data da venda')
assert.doesNotMatch(coreSync, /newVendaIds/, '"venda nova" não libera venda antiga')
assert.match(coreSync, /timingSafeEqual\(Buffer\.from\(suppliedSyncSecret\)/, 'segredo comparado em tempo constante')

console.log('securityMigration.test: ok')
