-- Technical defaults only. An inspection keeps its own independent snapshot.
create table public.sbi_inspection_templates (
  engine_key text not null check (length(trim(engine_key)) between 1 and 120),
  capacity_key text not null check (length(trim(capacity_key)) between 1 and 60),
  equipment jsonb not null check (
    jsonb_typeof(equipment) = 'object'
    and (equipment - array['model','color','mast','shift','tires','forks','cab','workLights',
      'indicators','rearLights','exhaust','beacon','cutoff','tools','catalogue','mirrors','other']) = '{}'::jsonb
    and not jsonb_path_exists(equipment, '$.* ? (@.type() != "string")')
    and octet_length(equipment::text) <= 16384
  ),
  revision bigint not null default 1,
  checked_by uuid not null default auth.uid(),
  changed_at timestamptz not null default clock_timestamp(),
  primary key (engine_key,capacity_key)
);
alter table public.sbi_inspection_templates enable row level security;
revoke all on public.sbi_inspection_templates from public,anon,authenticated;
grant select, insert(engine_key,capacity_key,equipment), update(equipment)
  on public.sbi_inspection_templates to authenticated;

create policy licensed on public.sbi_inspection_templates as restrictive for all to authenticated
using ((select auth.uid()) is not null and (select public.sbi_license_is_active()));
create policy read_templates on public.sbi_inspection_templates for select to authenticated using (true);
create policy create_templates on public.sbi_inspection_templates for insert to authenticated
with check ((select public.is_sbi_admin()));
create policy edit_templates on public.sbi_inspection_templates for update to authenticated
using ((select public.is_sbi_admin())) with check ((select public.is_sbi_admin()));

create trigger stamp_inspection_template before update on public.sbi_inspection_templates
for each row execute function public.sbi_stamp_check();
