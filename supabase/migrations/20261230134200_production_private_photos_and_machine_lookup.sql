create table sbi_production.photos (
  id uuid primary key default gen_random_uuid(),
  job uuid not null references sbi_production.jobs(id),
  data bytea not null check(octet_length(data) between 4 and 240000)
);
create index production_photos_job on sbi_production.photos(job);
alter table sbi_production.photos enable row level security;
revoke all on sbi_production.photos from public,anon,authenticated;

CREATE OR REPLACE FUNCTION sbi_production.run(op text, args jsonb, pass text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 manager boolean := pass is null and auth.uid() is not null and public.is_sbi_admin()
   and exists(select from auth.users where id=auth.uid() and lower(email)='hichemdooor@gmail.com' and email_confirmed_at is not null and not is_anonymous)
   and not exists(select from public.sbi_user_profiles where user_id=auth.uid() and disabled);
 w sbi_production.workers;
 j sbi_production.jobs;
 image_id uuid;
 image_bytes bytea;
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
 if manager and op='machines' then
   return jsonb_build_object('machines',(select jsonb_agg(m) from (
     select c.qr_id as qr,c.chassis,c.serial_number as serial,c.capacity,c.mast_type as mast,c.engine
     from public.chariots c where c.archived_into is null and c.qr_id is not null
       and (case when args->>'qr' is not null then c.qr_id=args->>'qr'
         else length(note)>=2 and strpos(lower(concat_ws(' ',c.chassis,c.serial_number,c.qr_id)),lower(note))>0 end)
       and not exists(select from sbi_production.jobs x where x.machine=c.id and x.state not in ('Validé','Retiré'))
     order by c.chassis limit 15
   ) m));
 elsif op='photo' then
   select f.data into image_bytes from sbi_production.photos f join sbi_production.jobs x on x.id=f.job
   where f.id=(args->>'photo')::uuid and (manager or (x.worker=w.id and x.state not in ('Validé','Retiré')
     and exists(select from public.chariots c where c.id=x.machine and c.archived_into is null)));
   if not found then raise exception 'Photo indisponible'; end if;
   return jsonb_build_object('jpeg',replace(encode(image_bytes,'base64'),chr(10),''));
 elsif manager and op='create' then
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
   if args->>'jpeg' is not null then
     if length(args->>'jpeg')>320000 or (select count(*) from sbi_production.photos where job=j.id)>=8 then
       raise exception 'Limite de photos atteinte';
     end if;
     image_bytes:=decode(args->>'jpeg','base64');
     if left(encode(substring(image_bytes from 1 for 3),'hex'),6)<>'ffd8ff' or right(encode(image_bytes,'hex'),4)<>'ffd9' then
       raise exception 'Image JPEG requise';
     end if;
     insert into sbi_production.photos(job,data) values(j.id,image_bytes) returning id into image_id;
   end if;
   if op='comment' and (note<>'' or image_id is not null) then next_state:=j.state;
   elsif op='status' and (
     (manager and (next_state='Retiré' or (j.state='Terminé' and next_state in ('Validé','À traiter'))))
     or (not manager and ((j.state in ('À traiter','Bloqué') and next_state='En cours')
       or (j.state in ('À traiter','En cours') and next_state='Bloqué' and note<>'')
       or (j.state='En cours' and next_state='Terminé')))
   ) then null;
   else raise exception 'Transition refusée'; end if;
   update sbi_production.jobs set state=next_state,updated=now(),
     history=history||jsonb_build_object('at',now(),'by',case when manager then 'SBI' else w.label end,'state',next_state,'note',note,'photo',image_id)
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
end $function$
;
