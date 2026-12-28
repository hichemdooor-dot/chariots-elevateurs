create extension if not exists pg_net with schema extensions;
create schema if not exists sbi_push;
revoke all on schema sbi_push from public, anon, authenticated;
create table sbi_push.devices(
 id uuid primary key, uid uuid not null references auth.users(id) on delete cascade,
 token text unique not null, refreshed timestamptz not null default now()
);
create index on sbi_push.devices(uid);
create table sbi_push.tickets(
 id uuid primary key default gen_random_uuid(), actor uuid not null,
 kind text not null, created timestamptz not null default now()
);
alter table sbi_push.devices enable row level security;
alter table sbi_push.tickets enable row level security;

create function public.sbi_register_push(device uuid,registration text)
returns void language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid();
begin
 if me is null or device is null then raise exception 'Sign in required'; end if;
 if registration is null then
   delete from sbi_push.devices where id=device and uid=me;
   return;
 end if;
 if length(registration) not between 32 and 4096 or registration ~ '[[:space:]]'
   or not exists(select 1 from public.sbi_user_profiles where user_id=me and disabled is not true)
 then raise exception 'Invalid registration'; end if;
 delete from sbi_push.devices where token=registration or id=device or refreshed<now()-interval '30 days';
 if (select count(*) from sbi_push.devices where uid=me)>=10 then raise exception 'Device limit'; end if;
 insert into sbi_push.devices(id,uid,token) values(device,me,registration);
end $$;
revoke all on function public.sbi_register_push(uuid,text) from public,anon;
grant execute on function public.sbi_register_push(uuid,text) to authenticated;

create function sbi_push.on_event() returns trigger language plpgsql security definer set search_path='' as $$
declare event_kind text; ticket uuid; actor_id uuid:=coalesce(auth.uid(),new.created_by);
begin
 if actor_id is null or nullif(new.qr_id,'') is null or not exists(select 1 from sbi_push.devices) then return new; end if;
 if new.type='Statut' and exists(select 1 from public.chariots c where c.qr_id=new.qr_id and lower(c.status) ~ 'bloqu[eé]|non conforme') then
   event_kind:='blocked';
 elsif new.type in ('Planification livraison','Annulation planification livraison','Livraison effectuée') then
   event_kind:='delivery';
 else return new;
 end if;
 delete from sbi_push.tickets where created<now()-interval '5 minutes';
 insert into sbi_push.tickets(actor,kind) values(actor_id,event_kind) returning id into ticket;
 perform net.http_post(url:='https://hkakedonludcqjgjzkei.supabase.co/functions/v1/sbi-push',
   body:=jsonb_build_object('ticket',ticket), timeout_milliseconds:=15000);
 return new;
exception when others then
 raise warning 'SBI push dispatch skipped (%)',SQLSTATE;
 return new;
end $$;
revoke all on function sbi_push.on_event() from public,anon,authenticated;
create trigger sbi_push_event after insert on public.maintenance for each row execute function sbi_push.on_event();

create function public.sbi_claim_push(ticket uuid) returns table(uid uuid,token text,kind text)
language sql security definer set search_path='' as $$
 with event as (delete from sbi_push.tickets t where t.id=ticket and t.created>now()-interval '5 minutes' returning t.*)
 select d.uid,d.token,e.kind from event e join sbi_push.devices d on d.uid<>e.actor
 join public.sbi_user_profiles p on p.user_id=d.uid
 join auth.users u on u.id=d.uid
 where p.disabled is not true and (e.kind='blocked' or p.role='admin')
 and (u.banned_until is null or u.banned_until<now()) and d.refreshed>now()-interval '30 days'
$$;
create function public.sbi_expire_push(stale text) returns void language sql security definer set search_path='' as $$
 delete from sbi_push.devices where token=stale
$$;
revoke all on function public.sbi_claim_push(uuid),public.sbi_expire_push(text) from public,anon,authenticated;
grant execute on function public.sbi_claim_push(uuid),public.sbi_expire_push(text) to service_role;
