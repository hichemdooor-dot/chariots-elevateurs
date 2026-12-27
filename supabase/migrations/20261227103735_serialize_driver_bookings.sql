-- Serialize schedule writes, including clients that bypass the agenda page.
create schema if not exists sbi_booking_private;
revoke all on schema sbi_booking_private from public, anon, authenticated;
create table sbi_booking_private.writer_lock (singleton boolean primary key check(singleton), tick boolean not null);
insert into sbi_booking_private.writer_lock values(true,false);

create function sbi_booking_private.check_driver() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare clash boolean;
begin
 if not exists(select from incoming where type in ('Agenda opérationnelle','Planification livraison','Annulation planification livraison')) then return null; end if;
 -- The row update waits for earlier commits. Higher isolation levels abort stale writers.
 update sbi_booking_private.writer_lock set tick=not tick where singleton;
 if not found then raise exception 'Verrou du planning indisponible'; end if;
 if exists(select from incoming where type in ('Agenda opérationnelle','Planification livraison') and (travaux is not json object or travaux is null)) then
   raise exception 'Planning invalide';
 end if;
 with events as materialized (
   select m.id,m.created_at,m.type,m.date,
     case when m.travaux is json object then m.travaux::jsonb end j,
     m.type='Agenda opérationnelle' agenda,
     exists(select from incoming n where n.id=m.id) changed
   from public.maintenance m
   where m.type in ('Agenda opérationnelle','Planification livraison','Annulation planification livraison')
 ), latest as (
   select distinct on (agenda,coalesce(j->>'id',id::text)) *
   from events where j is not null
   order by agenda,coalesce(j->>'id',id::text),created_at desc,id desc
 ), a as (
   select * from latest where agenda
 ), d as (
   select l.*,a.j parent, a.changed parent_changed
   from latest l left join a on a.j->>'id'=l.j->>'agendaId'
   where not l.agenda and l.type='Planification livraison'
 ), bookings as (
   select 'a:'||(a.j->>'id') booking,a.j,a.date,a.changed,a.j->>'endTime' finish
   from a where coalesce(a.j->>'deleted','false')<>'true'
    and coalesce(a.j->>'status','') not in ('Annulée','Reportée','Prêt / Terminé')
    and not (a.j->>'kind'='livraison' and exists(select from d where d.j->>'agendaId'=a.j->>'id'))
   union all
   select case when parent is not null then 'a:'||(parent->>'id') else 'd:'||coalesce(d.j->>'id',d.id::text) end,
    d.j,d.date,d.changed or d.parent_changed,
    case when parent->>'time'=d.j->>'time' then parent->>'endTime' else d.j->>'endTime' end
   from d where coalesce(parent->>'status','') not in ('Annulée','Reportée','Prêt / Terminé')
    and not exists(select from public.chariots c where c.qr_id=d.j->>'qr' and lower(trim(c.status))='livré')
 ), slots as (
   select booking,changed,coalesce(nullif(j->>'date','')::date,date) as booked_on,
    regexp_replace(translate(lower(trim(j->>'driver')),'ïî','ii'),'^billal$','bilal') driver,
    case when nullif(j->>'time','') is null then 0 else extract(epoch from (j->>'time')::time) end start_s,
    case when nullif(j->>'time','') is null then 86400
      when nullif(finish,'')::time > (j->>'time')::time then extract(epoch from finish::time)
      else extract(epoch from (j->>'time')::time)+3600 end end_s
   from bookings where nullif(trim(j->>'driver'),'') is not null
 )
 select exists(select from slots x join slots y on x.driver=y.driver and x.booked_on=y.booked_on
   and x.booking<>y.booking and x.start_s<y.end_s and y.start_s<x.end_s where x.changed) into clash;
 if clash then
   raise exception using errcode='23P01',message='Ce chauffeur est déjà réservé sur ce créneau. Choisissez un autre chauffeur ou modifiez l’horaire.';
 end if;
 return null;
end;
$$;
revoke all on function sbi_booking_private.check_driver() from public,anon,authenticated;
create trigger sbi_driver_booking_guard after insert on public.maintenance
referencing new table as incoming for each statement execute function sbi_booking_private.check_driver();
create trigger sbi_driver_booking_update_guard after update on public.maintenance
referencing new table as incoming for each statement execute function sbi_booking_private.check_driver();
