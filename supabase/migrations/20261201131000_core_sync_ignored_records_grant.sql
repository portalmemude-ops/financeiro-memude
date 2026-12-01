-- O core-sync (service_role) precisa ler as vendas que devem ser ignoradas.
-- Sem esta permissão a sincronização falhava com "permission denied for table integration_ignored_records"
-- e não gerava Contas a Receber/Pagar nem Torre/Unidade das vendas novas.
grant select on table public.integration_ignored_records to service_role;
