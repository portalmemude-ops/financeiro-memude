-- (Copiada de supabase_migrations.schema_migrations da produção.)
create table if not exists public.integration_ignored_records (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  source text not null default 'memude_core',
  resource text not null,
  core_id uuid not null,
  reason text,
  created_at timestamptz not null default now(),
  unique (company_id, source, resource, core_id)
);
comment on table public.integration_ignored_records is 'Registros do MeMude Core que a sincronização (core-sync) deve ignorar, ex.: vendas excluídas só no financeiro.';
alter table public.integration_ignored_records enable row level security;
