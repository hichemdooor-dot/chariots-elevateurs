-- Requires SBI Android push. Fresh installs without that private service skip this extension.
-- Deploy sbi-push first. Enrol the requested admin privately, never in source control.
do $migration$
begin
 if to_regprocedure('public.sbi_claim_push(uuid)') is null then return; end if;

 create table if not exists sbi_push.delivery_subscriptions (
   uid uuid primary key references auth.users(id) on delete cascade
 );
 alter table sbi_push.delivery_subscriptions enable row level security;
 revoke all on sbi_push.delivery_subscriptions from public,anon,authenticated;

CREATE OR REPLACE FUNCTION sbi_push.due_plans(at_time timestamp with time zone)
 RETURNS TABLE(plan_id text, due timestamp with time zone)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 with events as (
  select id,created_at,type,date,qr_id,case when travaux is json object then travaux::jsonb end as p
  from public.maintenance where type in ('Planification livraison','Annulation planification livraison')
 ), latest as (
  select distinct on (coalesce(nullif(p->>'id',''),id::text))
   coalesce(nullif(p->>'id',''),id::text) as pid, type, p, date, qr_id
  from events where nullif(p->>'qr','') is not null
  order by 1,created_at desc,id desc
 ), slots as (
  select case when nullif(l.p->>'groupId','') is null then 'plan:'||l.pid
       else 'group:'||(l.p->>'groupId') end as trip,(l.date+case when nullif(l.p->>'time','') is null then time '09:00'
      when l.p->>'time' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then (l.p->>'time')::time end)
      at time zone 'Africa/Algiers' as scheduled
  from latest l join public.chariots c on c.qr_id=l.qr_id
  where l.type='Planification livraison' and l.p->>'qr'=l.qr_id
    and coalesce(nullif(l.p->>'date',''),l.date::text)=l.date::text
    and nullif(c.archived_into,'') is null and coalesce(lower(trim(c.status)),'') not in ('livré','livre','annulé','annule')
 )
 -- A single trip can contain several machines. A new time gets a new key.
 select distinct case when scheduled<=at_time+interval '60 minutes'
     then 'soon:' else 'day:' end || trip,scheduled
 from slots
 where (scheduled<=at_time+interval '24 hours' and scheduled>at_time+interval '23 hours 50 minutes')
 or (scheduled>at_time and scheduled<=at_time+interval '60 minutes'
     and exists (
       select 1 from sbi_push.delivery_subscriptions s join sbi_push.devices d using(uid)
       where d.refreshed>now()-interval '30 days' and sbi_push.recipient_role(s.uid)='admin'
     ))
$function$;

CREATE OR REPLACE FUNCTION sbi_push.remind(at_time timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare slot record;
begin
 delete from sbi_push.reminded where due<at_time-interval '7 days';
 delete from sbi_push.tickets where created<now()-interval '5 minutes';
 for slot in insert into sbi_push.reminded(plan_id,due) select * from sbi_push.due_plans(at_time)
    on conflict do nothing returning plan_id,due loop
   perform sbi_push.enqueue(case when slot.plan_id like 'soon:%'
     then 'delivery_soon:'||extract(epoch from slot.due)::bigint::text
     else 'reminder' end);
 end loop;
end $function$;

CREATE OR REPLACE FUNCTION public.sbi_claim_push(ticket uuid)
 RETURNS TABLE(uid uuid, token text, kind text)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
 with event as (delete from sbi_push.tickets t where t.id=ticket and t.created>now()-interval '5 minutes' returning t.*)
 select d.uid,d.token,e.kind from event e join sbi_push.devices d on d.uid<>e.actor
 where sbi_push.recipient_role(d.uid) is not null
 and (e.kind in ('blocked','machine','showroom','apk') or
     (sbi_push.recipient_role(d.uid)='admin' and (
       e.kind in ('delivery','reminder') or
       (e.kind ~ '^delivery_soon:[0-9]{10}$' and exists (
          select 1 from sbi_push.delivery_subscriptions s where s.uid=d.uid
       ))
     )))
 and d.refreshed>now()-interval '30 days'
$function$;
revoke all on function public.sbi_claim_push(uuid) from public,anon,authenticated;
grant execute on function public.sbi_claim_push(uuid) to service_role;
end
$migration$;
