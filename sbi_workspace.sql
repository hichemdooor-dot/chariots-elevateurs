insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('sbi-machines','sbi-machines',false,5242880,array['image/jpeg','image/png','image/webp','application/pdf']);
create policy machine_read on storage.objects for select to authenticated using (
 bucket_id='sbi-machines' and public.sbi_license_is_active() and exists(select 1 from public.chariots c where c.id::text=split_part(name,'/',1)));
create policy machine_add on storage.objects for insert to authenticated with check (
 bucket_id='sbi-machines' and public.is_sbi_admin() and public.sbi_license_is_active()
 and name ~ '^[0-9]+/[a-zA-Z0-9_.-]+[.](jpg|jpeg|png|webp|pdf)$'
 and exists(select 1 from public.chariots c where c.id::text=split_part(name,'/',1)));

create table public.sbi_machine_events(
 id bigint generated always as identity primary key, machine bigint not null,
 actor uuid, created_at timestamptz not null default clock_timestamp(),
 before_values jsonb not null, after_values jsonb not null, reversed_event bigint
);
create index sbi_machine_log on public.sbi_machine_events(machine,id desc);
alter table public.sbi_machine_events enable row level security;
revoke all on public.sbi_machine_events from anon,authenticated,public;
grant select on public.sbi_machine_events to authenticated;
create policy machine_log_read on public.sbi_machine_events for select to authenticated using (
 public.sbi_license_is_active() and exists(select 1 from public.chariots c where c.id=machine));

create function public.sbi_log_machine_change() returns trigger language plpgsql security definer set search_path='' as $$
declare old_fields jsonb; new_fields jsonb;
begin
 select jsonb_object_agg(k,to_jsonb(old)->k),jsonb_object_agg(k,v) into old_fields,new_fields
 from jsonb_each(to_jsonb(new)) t(k,v)
 where k<>'updated_at' and (to_jsonb(old)->k) is distinct from v;
 if old_fields is not null then
 insert into public.sbi_machine_events(machine,actor,before_values,after_values)
 values(new.id,auth.uid(),old_fields,new_fields);
 end if;
 return new;
end $$;
revoke execute on function public.sbi_log_machine_change() from public,anon,authenticated;
create trigger sbi_record_machine after update on public.chariots for each row execute function public.sbi_log_machine_change();

create function public.sbi_undo_machine(p_machine bigint,p_event bigint) returns void
language plpgsql security definer set search_path='' as $$
declare e public.sbi_machine_events; c public.chariots; restored public.chariots;
begin
 if auth.uid() is null or public.is_sbi_admin() is not true or public.sbi_license_is_active() is not true then raise exception 'Accès refusé'; end if;
 select * into strict c from public.chariots where id=p_machine for update;
 select * into strict e from public.sbi_machine_events where machine=p_machine order by id desc limit 1;
 if e.id is distinct from p_event or e.reversed_event is not null or
 (e.after_values - array['color','observations','tire_type','fork_dimension','mast_type','lifting_height']) <> '{}'::jsonb
 or not (to_jsonb(c) @> e.after_values) then raise exception 'Modification incompatible ou obsolète'; end if;
 restored:=jsonb_populate_record(c,e.before_values);
 update public.chariots set color=restored.color, observations=restored.observations,tire_type=restored.tire_type,
 fork_dimension=restored.fork_dimension,mast_type=restored.mast_type,lifting_height=restored.lifting_height,updated_at=now() where id=p_machine;
 update public.sbi_machine_events set reversed_event=e.id where id=(select max(id) from public.sbi_machine_events where machine=p_machine and id>e.id);
 if not found then raise exception 'Journal indisponible'; end if;
end $$;
revoke execute on function public.sbi_undo_machine(bigint,bigint) from public,anon;
grant execute on function public.sbi_undo_machine(bigint,bigint) to authenticated;
