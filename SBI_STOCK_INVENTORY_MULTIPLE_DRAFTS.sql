-- Preserve every inventory and its owner. Only replace the one-draft index.
create index if not exists stock_inventory_drafts_by_owner
 on public.stock_inventory_history (created_by, updated_at desc, id)
 where status = 'draft';
drop index if exists public.stock_inventory_one_draft_per_user;
