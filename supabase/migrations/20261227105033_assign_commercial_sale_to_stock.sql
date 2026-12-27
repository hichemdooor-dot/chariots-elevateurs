-- Retain the commercial row and its QR history, outside active stock.
alter table public.chariots add column archived_into text, add column assigned_from text;
create unique index sbi_one_stock_source on public.chariots(assigned_from) where assigned_from is not null;
create policy sbi_active_machines on public.chariots as restrictive for all to anon,authenticated
 using (archived_into is null) with check (archived_into is null);
create function public.sbi_protect_assignment() returns trigger language plpgsql set search_path=pg_catalog as $$
begin
 if current_user in ('anon','authenticated') and
 ((tg_op='INSERT' and new.assigned_from is not null) or
  (tg_op='UPDATE' and new.assigned_from is distinct from old.assigned_from)) then
  raise exception 'Lien de stock protégé';
 end if;
 return new;
end $$;
create trigger sbi_keep_assignment before insert or update on public.chariots
 for each row execute function public.sbi_protect_assignment();

create function public.sbi_assign_stock(sale_qr text,stock_qr text,sale_snapshot jsonb,stock_snapshot jsonb)
returns text language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare
 s public.chariots; t public.chariots; p record; a record;
 actor uuid:=auth.uid(); rep text; newkey text; updated jsonb; parts text[];
begin
 if actor is null or not exists(select 1 from auth.users where id=actor and
   (lower(email)='hichemdooor@gmail.com' or lower(raw_app_meta_data->>'sbi_role')='admin'))
   or not coalesce(public.sbi_license_is_active(),false) then raise exception 'Accès administrateur requis.'; end if;
 if sale_qr=stock_qr then raise exception 'Sélectionnez un autre chariot.'; end if;
 perform 1 from public.chariots where qr_id in (sale_qr,stock_qr) order by id for update;
 select * into s from public.chariots where qr_id=sale_qr;
 select * into t from public.chariots where qr_id=stock_qr;
 if s.id is null or s.archived_into is not null or s.assigned_from is not null or nullif(trim(s.client),'') is null
   or s.status is null or s.status not in ('Réservé','Préparation livraison','Modification production','Prêt à livrer','En fabrication','En stock') then raise exception 'La fiche commerciale est indisponible ou déjà affectée.'; end if;
 if t.id is null or t.archived_into is not null or t.assigned_from is not null or t.status is distinct from 'En stock'
   or nullif(trim(t.client),'') is not null or nullif(trim(t.chassis),'') is null then raise exception 'Ce chariot est déjà réservé ou indisponible.'; end if;
 if nullif(trim(s.chassis),'') is not null and lower(trim(s.chassis))<>lower(trim(t.chassis)) then raise exception 'Les numéros de châssis ne correspondent pas.'; end if;
 if (to_jsonb(s)-'created_at'-'updated_at') is distinct from (sale_snapshot-'created_at'-'updated_at')
   or (to_jsonb(t)-'created_at'-'updated_at') is distinct from (stock_snapshot-'created_at'-'updated_at') then raise exception 'La fiche a changé. Actualisez et comparez les deux fiches à nouveau.'; end if;
 if exists(select from public.showroom_stock where qr_id in (sale_qr,stock_qr)) then raise exception 'Un chariot est affecté à un showroom.'; end if;
 -- Serialize with writes to the planning journal until the assignment commits.
 lock table public.maintenance in share row exclusive mode;
 newkey:=case when exists(select from public.chariots where archived_into is null and qr_id not in(sale_qr,stock_qr)
     and lower(trim(chassis))=lower(trim(t.chassis))) then stock_qr else t.chassis end;
 for p in
  with ev as (select id,created_at,type,case when travaux is json object then travaux::jsonb end j
    from public.maintenance where type in ('Planification livraison','Annulation planification livraison')),
  latest as (select distinct on(coalesce(j->>'id',id::text)) * from ev order by coalesce(j->>'id',id::text),created_at desc,id desc)
  select * from latest where type='Planification livraison' and j->>'qr' in(sale_qr,stock_qr)
 loop
   if p.j->>'qr'=stock_qr then raise exception 'Le chariot physique a déjà une livraison planifiée.'; end if;
   insert into public.maintenance(qr_id,date,technicien,type,travaux,created_by)
   values(stock_qr,(p.j->>'date')::date,'SBI','Planification livraison',
    (p.j||jsonb_build_object('id',coalesce(p.j->>'id',p.id::text),'qr',stock_qr))::text,actor);
 end loop;
 for a in
  with ev as (select id,created_at,date,case when travaux is json object then travaux::jsonb end j
   from public.maintenance where type='Agenda opérationnelle')
  select distinct on(j->>'id') * from ev where j->>'id' is not null order by j->>'id',created_at desc,id desc
 loop
  if coalesce(a.j->>'deleted','false')='true' or a.j->>'status' in ('Annulée','Prêt / Terminé') then continue; end if;
  parts:=regexp_split_to_array(coalesce(a.j->>'chassis',''),'\s*[,;\n]\s*');
  if sale_qr=any(parts) or a.j->>'planQr'=sale_qr then
    parts:=array_replace(parts,sale_qr,newkey);
    updated:=a.j||jsonb_build_object('chassis',array_to_string(parts,', '),'chassisList',parts);
    if updated->>'planQr'=sale_qr then updated:=updated||jsonb_build_object('planQr',stock_qr); end if;
    insert into public.maintenance(qr_id,date,technicien,type,travaux,created_by)
    values('SYSTEM',a.date,'SBI','Agenda opérationnelle',updated::text,actor);
  end if;
 end loop;
 select travaux into rep from public.maintenance where qr_id=sale_qr and type='Commercial responsable' order by created_at desc,id desc limit 1;
 if rep is not null then
  insert into public.maintenance(qr_id,date,technicien,type,travaux,created_by) values(stock_qr,current_date,'SBI','Commercial responsable',rep,actor);
 end if;
 update public.chariots set client=s.client,status='Réservé',assigned_from=sale_qr,
  destination=coalesce(nullif(s.destination,''),t.destination),delivery_date=coalesce(s.delivery_date,t.delivery_date),
  observations=concat_ws(E'\n',nullif(t.observations,''),nullif(s.observations,'')),updated_at=now() where id=t.id;
 update public.chariots set archived_into=stock_qr,updated_at=now() where id=s.id;
 insert into public.maintenance(qr_id,date,technicien,type,travaux,created_by)
 select q,current_date,'SBI','Affectation depuis le stock',sale_qr||' → '||stock_qr||' · '||s.client,actor
 from unnest(array[sale_qr,stock_qr]) q;
 return stock_qr;
end $$;
revoke all on function public.sbi_assign_stock(text,text,jsonb,jsonb) from public,anon;
grant execute on function public.sbi_assign_stock(text,text,jsonb,jsonb) to authenticated;
