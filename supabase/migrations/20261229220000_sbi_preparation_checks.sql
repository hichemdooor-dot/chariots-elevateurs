-- Separate from fleet and delivery records. Never cascade or block fleet deletes.
create table public.sbi_preparation_checks (
  machine_id bigint not null,
  item text not null check (item in ('identity','configuration','production','tests','forks','delivery')),
  done boolean not null,
  revision bigint not null default 1,
  checked_by uuid not null default auth.uid(),
  changed_at timestamptz not null default clock_timestamp(),
  primary key (machine_id,item)
);
alter table public.sbi_preparation_checks enable row level security;
revoke all on public.sbi_preparation_checks from public, anon, authenticated;
grant select, insert(machine_id,item,done), update(done) on public.sbi_preparation_checks to authenticated;

create policy visible_machine on public.sbi_preparation_checks as restrictive
for all to authenticated using (
  (select auth.uid()) is not null and (select public.sbi_license_is_active())
  and exists(select 1 from public.chariots c where c.id=machine_id and c.archived_into is null)
);
create policy read_checks on public.sbi_preparation_checks for select to authenticated using (true);
create policy add_check on public.sbi_preparation_checks for insert to authenticated
with check ((select public.is_sbi_admin()));
create policy edit_check on public.sbi_preparation_checks for update to authenticated
using ((select public.is_sbi_admin())) with check ((select public.is_sbi_admin()));

create function public.sbi_stamp_check() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  new.revision := old.revision + 1;
  new.checked_by := auth.uid();
  new.changed_at := clock_timestamp();
  return new;
end;
$$;
revoke execute on function public.sbi_stamp_check() from public,anon,authenticated;
create trigger stamp_check before update on public.sbi_preparation_checks
for each row execute function public.sbi_stamp_check();
