create policy production_require_login on public.chariots as restrictive for select to anon using(false);
create policy production_require_login on public.chariot_modifications as restrictive for all to anon using(false) with check(false);
create policy production_require_login on public.maintenance_history as restrictive for all to anon using(false) with check(false);
create policy production_require_login on public.maintenance as restrictive for select to anon using(false);
create policy production_no_guest on public.chariots as restrictive for select to authenticated using ((select auth.uid()) is not null and coalesce((select auth.jwt()->>'is_anonymous'),'false')='false');
create policy production_no_guest on public.chariot_modifications as restrictive for select to authenticated using ((select auth.uid()) is not null and coalesce((select auth.jwt()->>'is_anonymous'),'false')='false');
create policy production_no_guest on public.maintenance_history as restrictive for select to authenticated using ((select auth.uid()) is not null and coalesce((select auth.jwt()->>'is_anonymous'),'false')='false');
create policy production_no_guest on public.maintenance as restrictive for select to authenticated using ((select auth.uid()) is not null and coalesce((select auth.jwt()->>'is_anonymous'),'false')='false');
create schema sbi_production;
revoke all on schema sbi_production from public,anon,authenticated;
create table sbi_production.workers(
 id uuid primary key default gen_random_uuid(), label text not null unique check(length(label) between 1 and 70),
 digest bytea unique, active boolean not null default true
);
create table sbi_production.jobs(
 id uuid primary key default gen_random_uuid(), worker uuid not null references sbi_production.workers,
 machine bigint not null, instruction text not null check(length(instruction) between 1 and 800),
 state text not null default 'À traiter', history jsonb not null default '[]', updated timestamptz not null default now()
);
create index jobs_worker on sbi_production.jobs(worker);
create unique index jobs_open on sbi_production.jobs(machine) where state not in ('Validé','Retiré');
revoke all on all tables in schema sbi_production from public,anon,authenticated;

create function sbi_production.run(op text, args jsonb, pass text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 manager boolean := pass is null and auth.uid() is not null and public.is_sbi_admin()
   and exists(select from auth.users where id=auth.uid() and lower(email)='hichemdooor@gmail.com' and email_confirmed_at is not null and not is_anonymous)
   and not exists(select from public.sbi_user_profiles where user_id=auth.uid() and disabled);
 w sbi_production.workers;
 j sbi_production.jobs;
 token text;
 next_state text;
 note text := left(trim(coalesce(args->>'note','')),800);
begin
 if public.sbi_license_is_active() is not true then raise exception 'Licence inactive'; end if;
 if not manager or manager is null then
   select * into w from sbi_production.workers where active and digest=sha256(convert_to(pass,'UTF8')) for share;
   if not found then raise exception 'Accès refusé'; end if;
   manager:=false;
 end if;
 if manager and op='create' then
   token:=replace(gen_random_uuid()::text,'-','');
   insert into sbi_production.workers(label,digest) values(trim(args->>'label'),sha256(convert_to(token,'UTF8')));
 elsif manager and op='assign' then
   select * into strict w from sbi_production.workers where active and id=(args->>'worker')::uuid for share;
   insert into sbi_production.jobs(worker,machine,instruction,history)
   select w.id,c.id,note,jsonb_build_array(jsonb_build_object('at',now(),'by','SBI','state','À traiter'))
   from public.chariots c where c.qr_id=args->>'qr' and c.archived_into is null;
   if not found then raise exception 'Chariot introuvable'; end if;
 elsif manager and op='disable' then
   update sbi_production.workers set active=false,digest=null where id=(args->>'worker')::uuid;
   update sbi_production.jobs set state='Retiré',updated=now(),
     history=history||jsonb_build_object('at',now(),'by','SBI','state','Retiré')
   where worker=(args->>'worker')::uuid and state not in ('Validé','Retiré');
 elsif op in ('status','comment') then
   select * into j from sbi_production.jobs x where x.id=(args->>'id')::uuid
     and (manager or (x.worker=w.id and exists(select from public.chariots c where c.id=x.machine and c.archived_into is null)))
     and x.state not in ('Validé','Retiré') for update;
   if not found then raise exception 'Mission indisponible'; end if;
   next_state:=args->>'state';
   if op='comment' and note<>'' then next_state:=j.state;
   elsif op='status' and (
     (manager and (next_state='Retiré' or (j.state='Terminé' and next_state in ('Validé','À traiter'))))
     or (not manager and ((j.state in ('À traiter','Bloqué') and next_state='En cours')
       or (j.state in ('À traiter','En cours') and next_state='Bloqué' and note<>'')
       or (j.state='En cours' and next_state='Terminé')))
   ) then null;
   else raise exception 'Transition refusée'; end if;
   update sbi_production.jobs set state=next_state,updated=now(),
     history=history||jsonb_build_object('at',now(),'by',case when manager then 'SBI' else w.label end,'state',next_state,'note',note)
     where id=j.id;
 elsif op is distinct from 'list' then raise exception 'Accès refusé';
 end if;
 return jsonb_build_object('token',token,'manager',manager,'label',case when not manager then w.label end,
 'workers',case when manager then (select jsonb_agg(jsonb_build_object('id',id,'label',label) order by label) from sbi_production.workers where active) end,
 'jobs',(select jsonb_agg(jsonb_build_object('id',x.id,'worker',p.label,'state',x.state,'instruction',x.instruction,'history',x.history,
 'qr',c.qr_id,'chassis',c.chassis,'serial',c.serial_number,'capacity',c.capacity,'mast',c.mast_type,'engine',c.engine,'height',c.lifting_height,'type',c.equipment_type) order by x.updated desc)
 from sbi_production.jobs x join sbi_production.workers p on p.id=x.worker
 left join public.chariots c on c.id=x.machine and c.archived_into is null
 where manager or (x.worker=w.id and p.active and x.state not in ('Retiré','Validé') and c.id is not null)));
end $$;
revoke all on function sbi_production.run(text,jsonb,text) from public,anon,authenticated;
grant usage on schema sbi_production to anon,authenticated;
grant execute on function sbi_production.run(text,jsonb,text) to anon,authenticated;
create function public.sbi_production_work(op text,args jsonb,pass text)
returns jsonb language sql security invoker set search_path='' as $$
 select sbi_production.run(op,args,pass)
$$;
revoke all on function public.sbi_production_work(text,jsonb,text) from public;
grant execute on function public.sbi_production_work(text,jsonb,text) to anon,authenticated;