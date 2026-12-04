// ============================================================================
// Banco de teste em memória (PGlite: Postgres de verdade rodando no Node).
//
// Recria o banco do Financeiro a partir de supabase/migrations, com imitações
// mínimas do que o Supabase fornece (auth, storage, vault, extensions). Nada
// aqui fala com a produção: é um Postgres vazio que nasce e morre no teste.
// ============================================================================
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

const migrationsDir = fileURLToPath(new URL('../../supabase/migrations/', import.meta.url))

/** O mínimo do Supabase que as migrations usam. */
const SUPABASE_STUBS = `
do $$ begin
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create role supabase_storage_admin nologin;
exception when duplicate_object then null;
end $$;

create schema if not exists auth;
create schema if not exists storage;
create schema if not exists vault;
create schema if not exists extensions;
create schema if not exists net;
grant usage on schema auth, storage, extensions to anon, authenticated, service_role;

create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb default '{}'::jsonb,
  raw_app_meta_data jsonb default '{}'::jsonb,
  created_at timestamptz default now()
);
create table auth.mfa_factors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'verified',
  factor_type text default 'totp'
);

create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid
$$;
create function auth.role() returns text language sql stable as $$
  select coalesce(auth.jwt() ->> 'role', current_user::text)
$$;
grant execute on all functions in schema auth to anon, authenticated, service_role;

create table storage.buckets (
  id text primary key, name text, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[], created_at timestamptz default now(), updated_at timestamptz default now()
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id),
  name text, owner uuid, metadata jsonb, created_at timestamptz default now(), updated_at timestamptz default now()
);
alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to authenticated;
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
$$;
grant execute on function storage.foldername(text) to authenticated, anon;

create table vault.secrets (id uuid primary key default gen_random_uuid(), name text unique, secret text, description text);
create view vault.decrypted_secrets as select id, name, secret as decrypted_secret, description from vault.secrets;
create function vault.create_secret(secret text, name text default null, description text default null) returns uuid language sql as $$
  insert into vault.secrets(name, secret, description) values (name, secret, description) returning id
$$;

create function extensions.hmac(data bytea, key bytea, alg text) returns bytea language sql immutable as $$
  select sha256(key || data)
$$;
create function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb, headers jsonb default '{}'::jsonb, timeout_milliseconds int default 1000) returns bigint language sql as $$ select 1::bigint $$;
`

/** Ajustes de texto para comandos que só existem no Supabase hospedado. */
function adapt(sql: string): string {
  return sql
    .replace(/create extension if not exists (pgcrypto|pg_net|"pg_net"|pgsodium|supabase_vault)[^;]*;/gi, '')
    .replace(/alter default privileges for role postgres/gi, 'alter default privileges')
}

export interface MigrationResult {
  file: string
  error?: string
}

/** Cria o banco e aplica todas as migrations (ou até `until`, exclusive). */
export async function createTestDatabase(options: { until?: string } = {}) {
  const db = new PGlite()

  await db.exec(SUPABASE_STUBS)

  const files = readdirSync(migrationsDir).filter(f => f.endsWith('.sql')).sort()
  const results: MigrationResult[] = []
  for (const file of files) {
    if (options.until && file >= options.until)
      break
    try {
      await db.exec(adapt(readFileSync(join(migrationsDir, file), 'utf8')))
      results.push({ file })
    }
    catch (error) {
      results.push({ file, error: (error as Error).message })

      throw Object.assign(new Error(`Migration ${file} falhou: ${(error as Error).message}`), { results })
    }
  }

  return { db, results }
}

/** Executa como usuário logado (papel authenticated + claims do JWT), dentro de uma transação. */
export async function asUser<T>(db: PGlite, userId: string, fn: (tx: PGlite) => Promise<T>, claims: Record<string, unknown> = {}): Promise<T> {
  const jwt = JSON.stringify({ sub: userId, role: 'authenticated', aal: 'aal1', ...claims })

  await db.exec('begin')
  try {
    await db.query('select set_config(\'request.jwt.claims\', $1, true)', [jwt])
    await db.exec('set local role authenticated')

    const result = await fn(db)

    await db.exec('commit')

    return result
  }
  catch (error) {
    await db.exec('rollback')
    throw error
  }
}
