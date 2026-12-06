-- SBI Stock Physical Inventory
-- Adds a dedicated immutable history table. Does not alter the existing chariots schema or stock rows.
create table if not exists public.stock_inventory_history (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  responsible_name text not null,
  signature_name text not null,
  total_count integer not null default 0 check (total_count >= 0),
  present_count integer not null default 0 check (present_count >= 0),
  absent_count integer not null default 0 check (absent_count >= 0),
  items jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  constraint stock_inventory_counts_valid check (present_count + absent_count <= total_count),
  constraint stock_inventory_items_array check (jsonb_typeof(items) = 'array')
);

alter table public.stock_inventory_history enable row level security;

drop policy if exists "SBI users read own stock inventories" on public.stock_inventory_history;
create policy "SBI users read own stock inventories"
  on public.stock_inventory_history for select to authenticated
  using (auth.uid() = created_by);

drop policy if exists "SBI users create own stock inventories" on public.stock_inventory_history;
create policy "SBI users create own stock inventories"
  on public.stock_inventory_history for insert to authenticated
  with check (
    auth.uid() = created_by
    and length(trim(responsible_name)) > 0
    and length(trim(signature_name)) > 0
    and lower(trim(responsible_name)) = lower(trim(signature_name))
  );

grant select, insert on public.stock_inventory_history to authenticated;
