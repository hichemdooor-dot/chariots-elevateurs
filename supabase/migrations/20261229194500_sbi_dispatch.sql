-- Existing drafts stay available, including copies synced by older clients.
alter table public.sbi_form_drafts add column if not exists archived_at timestamptz;

create or replace function public.sbi_guard_blocked_delivery()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if lower(trim(old.status)) in ('bloqué / non conforme','bloque / non conforme')
    and new.status is distinct from old.status then
   if lower(trim(new.status)) in ('livré','livre') or public.is_sbi_admin() is not true then
     raise exception 'Chariot bloqué. Réintégration administrative requise avant livraison.';
   end if;
 end if;
 return new;
end $$;
revoke execute on function public.sbi_guard_blocked_delivery() from public,anon;
create trigger sbi_guard_blocked_delivery before update of status on public.chariots
 for each row execute function public.sbi_guard_blocked_delivery();

-- One transaction for a readiness check or the entire delivery selection.
-- The authenticated caller retains all existing RLS and licence checks.
create or replace function public.sbi_dispatch_v1(p_mode text,p_items jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 i jsonb; c public.chariots%rowtype; plan jsonb; event_id bigint;
 actual date; booked date; author text; rep text; new_state text;
 result jsonb := '[]'; stamp timestamptz; details jsonb;
begin
 if auth.uid() is null or public.is_sbi_admin() is not true or public.sbi_license_is_active() is not true then
   raise exception 'Accès administrateur et licence active requis.';
 end if;
 if p_mode is null or p_mode not in ('ready','deliver') or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(p_items)=0 then raise exception 'Sélection invalide.'; end if;
 new_state := case when p_mode='ready' then 'Prêt à livrer' else 'Livré' end;
 for i in select value from jsonb_array_elements(p_items) order by value->>'qr' loop
   select * into strict c from public.chariots where qr_id=i->>'qr' and archived_into is null for update;
   if c.updated_at is distinct from (i->>'version')::timestamptz or c.status is distinct from
     (case when p_mode='ready' then 'Préparation livraison' else 'Prêt à livrer' end) then
     raise exception 'Fiche % modifiée ou statut incompatible. Actualisez le planning.',c.qr_id;
   end if;
   -- Use the latest event per logical plan, retaining group and agenda links.
   with events as (
     select m.id,m.type,m.created_at,case when m.travaux is json object then m.travaux::jsonb end j
     from public.maintenance m where m.type in ('Planification livraison','Annulation planification livraison')
   ), latest as (
     select distinct on (coalesce(j->>'id',id::text)) * from events where j is not null
     order by coalesce(j->>'id',id::text),created_at desc,id desc
   )
   select id,j into event_id,plan from latest where type='Planification livraison' and j->>'qr'=c.qr_id
     order by created_at desc,id desc limit 1;
   if event_id is distinct from (i->>'event')::bigint then
     raise exception 'Planning modifié pour %. Actualisez avant de confirmer.',c.qr_id;
   end if;
   author:=coalesce(nullif(trim(i->>'author'),''),'SBI');
   details:=coalesce(i->'details','{}'::jsonb);
   stamp:=clock_timestamp();
   actual:=coalesce(nullif(details->>'date','')::date,(stamp at time zone 'Africa/Algiers')::date);
   if p_mode='deliver' then
     update public.chariots set status=new_state,delivery_date=actual,
       client=coalesce(nullif(upper(trim(details->>'client')),''),client),updated_at=stamp
       where id=c.id returning * into strict c;
   else
     update public.chariots set status=new_state,stock='STOCK1',updated_at=stamp where id=c.id returning * into strict c;
   end if;
   if p_mode='deliver' or i->>'save'='true' then
     booked:=case when p_mode='ready' then coalesce(nullif(details->>'date','')::date,(plan->>'date')::date)
                  else coalesce((plan->>'date')::date,actual) end;
     if booked is null then raise exception 'Indiquez la date prévue de livraison.'; end if;
     plan:=coalesce(plan,'{}'::jsonb)||jsonb_build_object(
       'id',coalesce(plan->>'id',event_id::text,'dp_'||gen_random_uuid()::text),
       'qr',c.qr_id,'date',booked,
       'time',coalesce(nullif(details->>'time',''),plan->>'time',''),
       'driver',coalesce(nullif(details->>'driver',''),plan->>'driver',''),
       'destination',coalesce(nullif(details->>'destination',''),plan->>'destination',''),
       'note',coalesce(nullif(details->>'note',''),plan->>'note',''));
     if p_mode='deliver' then
       plan:=plan||jsonb_build_object('actualDate',actual,'actualTime',details->>'time',
          'plannedTime',coalesce((select case when travaux is json object then travaux::jsonb->>'time' end from public.maintenance where id=event_id),''));
     end if;
     insert into public.maintenance(qr_id,date,technicien,type,travaux,created_by,created_at)
       values(c.qr_id,booked,author,'Planification livraison',plan::text,auth.uid(),stamp)
       returning id into event_id;
   end if;
   insert into public.maintenance(qr_id,date,technicien,type,travaux,created_by)
     values(c.qr_id,(stamp at time zone 'Africa/Algiers')::date,author,'Statut','Passage à '||new_state,auth.uid());
   if p_mode='deliver' then
     insert into public.maintenance(qr_id,date,technicien,type,travaux,created_by)
       values(c.qr_id,actual,author,'Livraison effectuée',concat_ws(' · ','Prévue le '||booked,'Livrée le '||actual,
         plan->>'actualTime',plan->>'driver',plan->>'destination',c.client,plan->>'note'),auth.uid());
     rep:=upper(trim(i->>'commercial'));
     if rep in ('IDRIS','MOHAMED','DJOUDI') and nullif(trim(c.client),'') is not null and not exists
       (select from public.maintenance where qr_id=c.qr_id and type='Commercial responsable') then
       insert into public.maintenance(qr_id,date,technicien,type,travaux,created_by)
         values(c.qr_id,actual,author,'Commercial responsable',jsonb_build_object('commercial',rep,'reason','Livraison')::text,auth.uid());
     end if;
   end if;
   result:=result||jsonb_build_array(jsonb_build_object('machine',to_jsonb(c),'plan',plan,'eventId',event_id));
 end loop;
 return result;
end $$;
revoke execute on function public.sbi_dispatch_v1(text,jsonb) from public,anon;
grant execute on function public.sbi_dispatch_v1(text,jsonb) to authenticated;
