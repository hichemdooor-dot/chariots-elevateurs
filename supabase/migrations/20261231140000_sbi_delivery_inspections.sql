-- A separate snapshot per machine keeps older preparation checks intact.
create table public.sbi_delivery_inspections (
  machine_id bigint primary key,
  form jsonb not null check (jsonb_typeof(form) = 'object' and octet_length(form::text) <= 65536),
  revision bigint not null default 1,
  checked_by uuid not null default auth.uid(),
  changed_at timestamptz not null default clock_timestamp()
);
alter table public.sbi_delivery_inspections enable row level security;
revoke all on public.sbi_delivery_inspections from public, anon, authenticated;
grant select, insert(machine_id,form), update(form) on public.sbi_delivery_inspections to authenticated;

create policy visible_machine on public.sbi_delivery_inspections as restrictive
for all to authenticated using (
  (select auth.uid()) is not null and (select public.sbi_license_is_active())
  and exists(select 1 from public.chariots c where c.id=machine_id and c.archived_into is null)
);
create policy read_inspection on public.sbi_delivery_inspections for select to authenticated using (true);
create policy add_inspection on public.sbi_delivery_inspections for insert to authenticated
with check (
  (select public.is_sbi_admin()) and exists(
    select 1 from public.chariots c where c.id=machine_id
    and lower(trim(coalesce(c.status,''))) not in ('livré','livre')
  )
);

create policy edit_inspection on public.sbi_delivery_inspections for update to authenticated
using (
  (select public.is_sbi_admin()) and exists(
    select 1 from public.chariots c where c.id=machine_id
    and lower(trim(coalesce(c.status,''))) not in ('livré','livre')
  )
);

create trigger stamp_inspection before update on public.sbi_delivery_inspections
for each row execute function public.sbi_stamp_check();
