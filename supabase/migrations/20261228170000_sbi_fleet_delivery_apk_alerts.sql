create extension if not exists pg_cron;
create table sbi_push.reminded(
 plan_id text not null, due timestamptz not null, primary key(plan_id,due)
);
create table sbi_push.apk_monitor(
 singleton boolean primary key default true check(singleton),
 highest int[] not null, request_id bigint, requested timestamptz, checked timestamptz
);
alter table sbi_push.reminded enable row level security;
alter table sbi_push.apk_monitor enable row level security;
revoke all on sbi_push.reminded,sbi_push.apk_monitor from public,anon,authenticated;
-- The currently published preview is the initial baseline.
insert into sbi_push.apk_monitor(highest) values(array[0,1,2]);

create or replace function public.sbi_claim_push(ticket uuid) returns table(uid uuid,token text,kind text)
language sql security definer set search_path='' as $$
 with event as (delete from sbi_push.tickets t where t.id=ticket and t.created>now()-interval '5 minutes' returning t.*)
 select d.uid,d.token,e.kind from event e join sbi_push.devices d on d.uid<>e.actor
 where sbi_push.recipient_role(d.uid) is not null
 and (e.kind in ('blocked','machine','showroom','apk') or
     (e.kind in ('delivery','reminder') and sbi_push.recipient_role(d.uid)='admin'))
 and d.refreshed>now()-interval '30 days'
$$;

create function sbi_push.enqueue(event_kind text,actor_id uuid default null) returns void
language plpgsql set search_path='' as $$
declare ticket_id uuid;
begin
 if not exists(select from sbi_push.devices) then return; end if;
 insert into sbi_push.tickets(actor,kind) values(coalesce(actor_id,gen_random_uuid()),event_kind) returning id into ticket_id;
 perform net.http_post(url:='https://hkakedonludcqjgjzkei.supabase.co/functions/v1/sbi-push',
   body:=jsonb_build_object('ticket',ticket_id),timeout_milliseconds:=15000);
end $$;
create function sbi_push.fleet_event() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='chariots' then
   perform sbi_push.enqueue('machine',auth.uid());
 else
   perform sbi_push.enqueue('showroom',coalesce(auth.uid(),new.created_by));
 end if;
 return new;
exception when others then
 raise warning 'SBI fleet alert skipped (%)',SQLSTATE;
 return new;
end $$;
create trigger sbi_new_machine after insert on public.chariots for each row
 when (nullif(trim(new.qr_id),'') is not null and nullif(new.archived_into,'') is null)
 execute function sbi_push.fleet_event();
create trigger sbi_showroom_dispatch after insert on public.showroom_transfers for each row
 when (new.status='En attente de réception') execute function sbi_push.fleet_event();

-- Match loadDeliveryPlans: the last valid event for each plan ID wins.
create function sbi_push.due_plans(at_time timestamptz) returns table(plan_id text,due timestamptz)
language sql stable set search_path='' as $$
 with events as (
  select id,created_at,type,date,qr_id,case when travaux is json object then travaux::jsonb end as p
  from public.maintenance where type in ('Planification livraison','Annulation planification livraison')
 ), latest as (
  select distinct on (coalesce(nullif(p->>'id',''),id::text))
   coalesce(nullif(p->>'id',''),id::text) as pid, type, p, date, qr_id
  from events where nullif(p->>'qr','') is not null
  order by 1,created_at desc,id desc
 ), slots as (
  select l.pid,(l.date+case when nullif(l.p->>'time','') is null then time '09:00'
      when l.p->>'time' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then (l.p->>'time')::time end)
      at time zone 'Africa/Algiers' as scheduled
  from latest l join public.chariots c on c.qr_id=l.qr_id
  where l.type='Planification livraison' and l.p->>'qr'=l.qr_id
    and coalesce(nullif(l.p->>'date',''),l.date::text)=l.date::text
    and nullif(c.archived_into,'') is null and coalesce(lower(trim(c.status)),'') not in ('livré','livre','annulé','annule')
 )
 select pid,scheduled from slots where scheduled<=at_time+interval '24 hours'
   and scheduled>at_time+interval '23 hours 50 minutes'
$$;
create function sbi_push.remind(at_time timestamptz) returns void language plpgsql set search_path='' as $$
declare slot record;
begin
 delete from sbi_push.reminded where due<at_time-interval '7 days';
 delete from sbi_push.tickets where created<now()-interval '5 minutes';
 for slot in insert into sbi_push.reminded select * from sbi_push.due_plans(at_time)
    on conflict do nothing returning due loop
   perform sbi_push.enqueue('reminder');
 end loop;
end $$;

create function sbi_push.latest_apk(releases jsonb) returns int[] language sql immutable set search_path='' as $$
 select parts::int[] from jsonb_array_elements(releases) r
 cross join lateral jsonb_array_elements(r->'assets') a
 cross join lateral regexp_match(a->>'name','^SBI-Android-([0-9]{1,6})[.]([0-9]{1,6})[.]([0-9]{1,6})-preview[.]apk$') as v(parts)
 where r->>'draft'='false' and a->>'state'='uploaded' and (a->>'size')::bigint>0
 and a->>'browser_download_url' like 'https://github.com/hichemdooor-dot/chariots-elevateurs/releases/download/%'
 and parts is not null order by 1 desc limit 1
$$;
create function sbi_push.poll_apk() returns void language plpgsql set search_path='' as $$
declare m sbi_push.apk_monitor%rowtype; latest int[]; response net._http_response%rowtype;
begin
 select * into m from sbi_push.apk_monitor for update;
 if m.request_id is not null then
  select * into response from net._http_response where id=m.request_id;
  if found and response.status_code=200 and response.content is json array then
   latest:=sbi_push.latest_apk(response.content::jsonb);
   if latest>m.highest then
    perform sbi_push.enqueue('apk');
    update sbi_push.apk_monitor set highest=latest;
   end if;
   update sbi_push.apk_monitor set checked=now(),request_id=null;
  elsif m.requested<now()-interval '2 minutes' then
   update sbi_push.apk_monitor set request_id=null;
  end if;
 end if;
 if m.requested is null or m.requested<=now()-interval '15 minutes' then
  update sbi_push.apk_monitor set requested=now(),request_id=net.http_get(
   'https://api.github.com/repos/hichemdooor-dot/chariots-elevateurs/releases?per_page=100',
   headers:='{"User-Agent":"SBI-release-monitor","Accept":"application/vnd.github+json"}'::jsonb,timeout_milliseconds:=15000);
 end if;
end $$;
revoke all on function sbi_push.enqueue(text,uuid),sbi_push.fleet_event(),sbi_push.due_plans(timestamptz),
 sbi_push.remind(timestamptz),sbi_push.latest_apk(jsonb),sbi_push.poll_apk() from public,anon,authenticated;
select cron.schedule('sbi-delivery-reminders','* * * * *','select sbi_push.remind(now())');
select cron.schedule('sbi-apk-monitor','* * * * *','select sbi_push.poll_apk()');
select sbi_push.poll_apk();
