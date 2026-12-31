-- Keep the letterhead (including fiscal and banking information) out of public assets.
create table public.sbi_mission_stationery (
  id smallint primary key check(id=1),
  jpeg_base64 text not null check(length(jpeg_base64) between 100 and 1500000)
);
alter table public.sbi_mission_stationery enable row level security;
revoke all on public.sbi_mission_stationery from public,anon,authenticated;
grant select on public.sbi_mission_stationery to authenticated;
create policy read_stationery on public.sbi_mission_stationery for select to authenticated
  using ((select sbi_documents_private.allowed()));

create table public.sbi_mission_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  reference text not null check (length(trim(reference)) between 1 and 40),
  details jsonb not null check (jsonb_typeof(details)='object' and octet_length(details::text)<=12000),
  revision integer not null default 1 check(revision>0),
  edited_at timestamptz not null default now(),
  unique(user_id,reference)
);
create index sbi_mission_user_recent on public.sbi_mission_orders(user_id,edited_at desc);
alter table public.sbi_mission_orders enable row level security;
revoke all on public.sbi_mission_orders from public,anon,authenticated;
grant select,insert (reference,details),update (reference,details,revision,edited_at)
  on public.sbi_mission_orders to authenticated;
create policy own_mission_orders on public.sbi_mission_orders to authenticated
  using (user_id=(select auth.uid()) and (select sbi_documents_private.allowed()))
  with check (user_id=(select auth.uid()) and (select sbi_documents_private.allowed()));
