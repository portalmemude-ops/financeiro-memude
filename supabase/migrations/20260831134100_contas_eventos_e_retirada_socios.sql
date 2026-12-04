-- Migração de DADOS aplicada diretamente na produção em 31/08/2026.
--
-- O conteúdo não fica no repositório porque traz lançamentos, valores e nomes
-- reais da empresa. O arquivo existe só para o histórico do repositório bater
-- com supabase_migrations.schema_migrations da produção. Para ver o SQL
-- original: select statements from supabase_migrations.schema_migrations
--           where version = '20260831134100';
select 1;
