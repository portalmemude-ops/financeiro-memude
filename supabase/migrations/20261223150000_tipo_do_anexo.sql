-- ---------------------------------------------------------------------------
-- Tipo do anexo: boleto, comprovante ou NFS-e
--
-- A tabela já aceita vários arquivos por conta, mas não dizia o que cada um
-- era. Todos os anexos existentes são comprovantes, menos os arquivos de NFS-e
-- ligados a uma nota. O padrão "comprovante" mantém a versão anterior do
-- sistema funcionando até a nova ser implantada.
-- ---------------------------------------------------------------------------
alter table public.attachments
  add column if not exists kind text not null default 'comprovante';

alter table public.attachments drop constraint if exists attachments_kind_check;
alter table public.attachments add constraint attachments_kind_check
  check (kind in ('boleto', 'comprovante', 'nfse'));

update public.attachments a
   set kind = 'nfse'
 where a.entity_type = 'receivable'
   and exists (
     select 1 from public.invoices i
      where i.company_id = a.company_id
        and i.pdf_url = '/api/storage/attachments/' || a.id || '/download'
   );

create index if not exists attachments_entity_idx
  on public.attachments(company_id, entity_type, entity_id);
