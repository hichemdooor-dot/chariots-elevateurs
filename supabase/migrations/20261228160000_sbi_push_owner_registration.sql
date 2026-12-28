-- Match SBI's existing owner exception while respecting disabled accounts.
create function sbi_push.recipient_role(a_uid uuid) returns text
language sql stable set search_path='' as $$
 select case when lower(u.email)='hichemdooor@gmail.com' and u.email_confirmed_at is not null then 'admin'
             when p.user_id is not null then coalesce(p.role::text,'user') end
 from auth.users u left join public.sbi_user_profiles p on p.user_id=u.id
 where u.id=a_uid and p.disabled is not true and u.deleted_at is null
 and (u.banned_until is null or u.banned_until<=now())
$$;
revoke all on function sbi_push.recipient_role(uuid) from public,anon,authenticated;

create or replace function public.sbi_register_push(device uuid,registration text)
returns void language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid();
begin
 if me is null or device is null then raise exception 'Sign in required'; end if;
 if registration is null then
   delete from sbi_push.devices where id=device and uid=me;
   return;
 end if;
 if length(registration) not between 32 and 4096 or registration ~ '[[:space:]]'
   or sbi_push.recipient_role(me) is null
 then raise exception 'Invalid registration'; end if;
 delete from sbi_push.devices where token=registration or id=device or refreshed<now()-interval '30 days';
 if (select count(*) from sbi_push.devices where uid=me)>=10 then raise exception 'Device limit'; end if;
 insert into sbi_push.devices(id,uid,token) values(device,me,registration);
end $$;

create or replace function public.sbi_claim_push(ticket uuid) returns table(uid uuid,token text,kind text)
language sql security definer set search_path='' as $$
 with event as (delete from sbi_push.tickets t where t.id=ticket and t.created>now()-interval '5 minutes' returning t.*)
 select d.uid,d.token,e.kind from event e join sbi_push.devices d on d.uid<>e.actor
 where sbi_push.recipient_role(d.uid) is not null
 and (e.kind='blocked' or sbi_push.recipient_role(d.uid)='admin')
 and d.refreshed>now()-interval '30 days'
$$;
