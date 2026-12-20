-- SBI resumable inventory migration
alter table public.stock_inventory_history add column if not exists status text not null default 'completed';
alter table public.stock_inventory_history add column if not exists updated_at timestamptz not null default now();
alter table public.stock_inventory_history drop constraint if exists stock_inventory_status_valid;
alter table public.stock_inventory_history add constraint stock_inventory_status_valid check (status in ('draft','completed'));
create unique index if not exists stock_inventory_one_draft_per_user on public.stock_inventory_history(created_by) where status='draft';
drop policy if exists "SBI users update own stock inventory drafts" on public.stock_inventory_history;
create policy "SBI users update own stock inventory drafts" on public.stock_inventory_history for update to authenticated using (auth.uid() = created_by and status = 'draft') with check (auth.uid() = created_by and status in ('draft','completed'));
grant update on public.stock_inventory_history to authenticated;