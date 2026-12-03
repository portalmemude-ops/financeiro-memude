-- ===========================================================================
-- Restaura o acesso ao schema `private` para o usuário logado.
--
-- Sem isso, toda gravação falha com "permission denied for schema private":
-- as funções de gravação são SECURITY INVOKER e chamam
-- private.can_manage_finance para autorizar, e a chamada esbarra na falta de
-- USAGE no schema, mesmo com EXECUTE concedido nas funções.
--
-- É a mesma concessão prevista na configuração de segurança original
-- (20260728104848). Não amplia acesso: as funções internas continuam
-- SECURITY DEFINER e anon segue sem nada.
-- (Copiada de supabase_migrations.schema_migrations da produção.)
-- ===========================================================================
grant usage on schema private to authenticated;

revoke all on schema private from public, anon;
revoke all on all functions in schema private from public, anon;

-- Garante execute apenas nas funções de autorização usadas pelas RPCs e RLS.
grant execute on function private.can_manage_finance(uuid) to authenticated;
grant execute on function private.can_admin_company(uuid) to authenticated;
grant execute on function private.is_company_member(uuid) to authenticated;
grant execute on function private.has_company_role(uuid, text[]) to authenticated;
