-- Phase 2 review migration. Apply together with the matching frontend.
-- Preserve all inventory and transfer records. Mark obsolete inventory statuses.
begin;
alter table public.showroom_transfer_lines
  add column if not exists received_at timestamptz,
  add column if not exists received_by text;
update public.showroom_transfer_lines l set received_at=coalesce(t.received_at,t.dispatched_at),received_by=t.received_by
from public.showroom_transfers t where t.id=l.transfer_id and t.status='Réceptionné' and l.received_at is null;

create or replace function public.sbi_showroom_name(v text)
returns text language sql immutable set search_path=pg_catalog as $$
  select regexp_replace(regexp_replace(translate(upper(trim(coalesce(v,''))),'ÉÈÊËÀÂÄÙÛÜÎÏÔÖÇ','EEEEAAAUUUIIOOC'),'^STOCK +',''), '^(SHOWROOM +)+','');
$$;

create or replace function public.sbi_showroom_stock_status(p_status text,p_stock text,p_showroom text)
returns text language sql immutable set search_path=public,pg_catalog as $$
  select case
    when upper(trim(coalesce(p_stock,'')))='TRANSFERT SHOWROOM' then 'En transit'
    when public.sbi_showroom_name(p_stock)=public.sbi_showroom_name(p_showroom)
      and upper(trim(coalesce(p_stock,''))) like 'STOCK SHOWROOM %' then coalesce(nullif(trim(p_status),''),'À vérifier')
    when upper(trim(coalesce(p_status,'')))='LIVRÉ' then 'Livré'
    else 'Sorti du showroom'
  end;
$$;

-- Keep the historical receipt row even when the fleet record is deleted.
create or replace function public.sbi_sync_showroom_inventory()
returns trigger language plpgsql security definer set search_path=public,pg_catalog as $$
begin
  if tg_op='DELETE' then
    update public.showroom_stock set status='Fiche supprimée' where qr_id=old.qr_id;
    return old;
  end if;
  update public.showroom_stock s
    set status=public.sbi_showroom_stock_status(new.status,new.stock,sh.name),
        chassis=new.chassis,engine=new.engine,capacity=new.capacity
    from public.showrooms sh where s.qr_id=new.qr_id and sh.id=s.showroom_id;
  return new;
end;
$$;
revoke all on function public.sbi_sync_showroom_inventory() from public,anon,authenticated;
drop trigger if exists sbi_sync_showroom_inventory on public.chariots;
create trigger sbi_sync_showroom_inventory
after update of status,stock,chassis,engine,capacity or delete on public.chariots
for each row execute function public.sbi_sync_showroom_inventory();

-- Reconcile existing receipt records from the fleet. No rows are removed.
update public.showroom_stock s
set status=public.sbi_showroom_stock_status(c.status,c.stock,sh.name)
from public.chariots c,public.showrooms sh
where c.qr_id=s.qr_id and sh.id=s.showroom_id
  and s.status is distinct from public.sbi_showroom_stock_status(c.status,c.stock,sh.name);
update public.showroom_stock s set status='Fiche supprimée'
where not exists(select 1 from public.chariots c where c.qr_id=s.qr_id)
  and s.status is distinct from 'Fiche supprimée';

-- Use the existing event journal to reject machines already planned for delivery.
create or replace function public.sbi_showroom_has_delivery(p_qr text)
returns boolean language sql stable set search_path=public,pg_catalog as $$
  with events as (
    select id,created_at,type,case when pg_input_is_valid(travaux,'jsonb') then travaux::jsonb end as payload
    from public.maintenance where qr_id=p_qr and type in ('Planification livraison','Annulation planification livraison')
  ), latest as (
    select distinct on (coalesce(payload->>'id',id::text)) type
    from events where payload->>'qr'=p_qr
    order by coalesce(payload->>'id',id::text),created_at desc,id desc
  )
  select exists(select 1 from latest where type='Planification livraison');
$$;

revoke all on function public.sbi_showroom_has_delivery(text) from public,anon;
grant execute on function public.sbi_showroom_has_delivery(text) to authenticated;

create or replace function public.dispatch_showroom_request(p_request_id uuid,p_qr_ids jsonb,p_created_by_name text,p_notes text default null)
returns uuid language plpgsql security definer set search_path=public,auth,pg_catalog as $$
declare r public.showroom_requests%rowtype; c public.chariots%rowtype; q text; specs jsonb; v_id uuid; v_number text; v_sent integer;
begin
  if auth.uid() is null or not public.is_sbi_admin() then raise exception 'Accès administrateur requis.'; end if;
  if p_qr_ids is null or jsonb_typeof(p_qr_ids)<>'array' or jsonb_array_length(p_qr_ids)=0 then raise exception 'Sélectionnez les châssis.'; end if;
  if exists(select 1 from jsonb_array_elements_text(p_qr_ids) v(value) group by value having count(*)>1 or value is null) then raise exception 'Sélection invalide.'; end if;
  select * into r from public.showroom_requests where id=p_request_id for update;
  if not found or r.status in ('Expédiée','Annulée') then raise exception 'Demande introuvable ou clôturée.'; end if;
  if not exists(select 1 from public.showrooms where id=r.showroom_id and active) then raise exception 'Showroom désactivé.'; end if;
  specs:=r.requested_specifications::jsonb;
  if specs is null or jsonb_typeof(specs)<>'object' or exists(select 1 from unnest(array['engine','capacity','mast_type','lifting_height']) f(k) where nullif(trim(specs->>k),'') is null) then raise exception 'Configuration incomplète.'; end if;
  select count(*) into v_sent from public.showroom_request_lines where request_id=r.id and transfer_id is not null;
  if jsonb_array_length(p_qr_ids)>r.requested_quantity-v_sent then raise exception 'Quantité restante dépassée.'; end if;
  -- Stable lock order prevents two overlapping transfers claiming the same unit.
  for q in select value from jsonb_array_elements_text(p_qr_ids) order by value loop
    select * into c from public.chariots where qr_id=q for update;
    if not found or lower(trim(coalesce(c.status,'')))<>'en stock'
      or upper(trim(coalesce(c.stock,''))) not in ('STOCK1','STOCK2','PRÉPARATION SORTIE','PREPARATION SORTIE')
      or nullif(trim(coalesce(c.client,'')),'') is not null or nullif(trim(c.chassis),'') is null then
      raise exception 'Chariot % indisponible.',q;
    end if;
    if exists(select 1 from unnest(array['engine','capacity','mast_type','lifting_height']) f(k)
      where upper(regexp_replace(trim(coalesce(to_jsonb(c)->>k,'')),'\s+',' ','g'))<>upper(regexp_replace(trim(specs->>k),'\s+',' ','g'))) then raise exception 'Configuration différente pour %.',q; end if;
    if public.sbi_showroom_has_delivery(q) then raise exception 'Chariot % déjà planifié.',q; end if;
    if exists(select 1 from public.showroom_transfer_lines l join public.showroom_transfers t on t.id=l.transfer_id where l.qr_id=q and l.received_at is null and t.status='En attente de réception')
       or exists(select 1 from public.showroom_request_lines l where l.request_id=r.id and l.qr_id=q and l.transfer_id is not null) then raise exception 'Chariot % déjà expédié.',q; end if;
  end loop;
  v_number:='SBI-'||to_char(now(),'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  insert into public.showroom_transfers(transfer_number,showroom_id,status,notes,created_by,created_by_name)
  values(v_number,r.showroom_id,'En attente de réception',nullif(trim(p_notes),''),auth.uid(),coalesce(nullif(trim(p_created_by_name),''),'SBI')) returning id into v_id;
  for q in select value from jsonb_array_elements_text(p_qr_ids) order by value loop
    select * into c from public.chariots where qr_id=q;
    insert into public.showroom_transfer_lines(transfer_id,qr_id,chassis,engine,capacity,source_stock,source_client)
    values(v_id,c.qr_id,c.chassis,c.engine,c.capacity,c.stock,c.client);
    update public.chariots set stock='Transfert showroom',updated_at=now() where qr_id=q;
    insert into public.showroom_request_lines(request_id,qr_id,transfer_id) values(r.id,q,v_id)
      on conflict(request_id,qr_id) do update set transfer_id=excluded.transfer_id;
  end loop;
  update public.showroom_requests set status=case when v_sent+jsonb_array_length(p_qr_ids)>=requested_quantity then 'Expédiée' else 'Partiellement expédiée' end where id=r.id;
  return v_id;
end;
$$;
revoke all on function public.dispatch_showroom_request(uuid,jsonb,text,text) from public,anon;
grant execute on function public.dispatch_showroom_request(uuid,jsonb,text,text) to authenticated;

create or replace function public.receive_showroom_transfer_partial(p_transfer_id uuid,p_qr_ids jsonb,p_received_by text)
returns integer language plpgsql security definer set search_path=public,auth,pg_catalog as $$
declare t public.showroom_transfers%rowtype; l public.showroom_transfer_lines%rowtype; c public.chariots%rowtype;
  q text; v_count integer:=0; dest text; actor text:=coalesce(nullif(trim(p_received_by),''),'Responsable showroom');
begin
  if auth.uid() is null or not public.is_sbi_admin() then raise exception 'Accès administrateur requis.'; end if;
  if p_qr_ids is null or jsonb_typeof(p_qr_ids)<>'array' or jsonb_array_length(p_qr_ids)=0 then raise exception 'Sélectionnez les châssis reçus.'; end if;
  if exists(select 1 from jsonb_array_elements_text(p_qr_ids) v(value) group by value having count(*)>1 or value is null) then raise exception 'Sélection invalide.'; end if;
  select * into t from public.showroom_transfers where id=p_transfer_id for update;
  if not found or t.status='Annulé' then raise exception 'Transfert introuvable ou annulé.'; end if;
  select 'STOCK SHOWROOM '||public.sbi_showroom_name(name) into dest from public.showrooms where id=t.showroom_id;
  if dest is null then raise exception 'Showroom introuvable.'; end if;
  for q in select value from jsonb_array_elements_text(p_qr_ids) order by value loop
    select * into l from public.showroom_transfer_lines where transfer_id=t.id and qr_id=q for update;
    if not found then raise exception 'Châssis % hors transfert.',q; end if;
    if l.received_at is not null then continue; end if;
    if t.status<>'En attente de réception' then raise exception 'Transfert clôturé.'; end if;
    select * into c from public.chariots where qr_id=q for update;
    if not found or lower(trim(coalesce(c.stock,'')))<>'transfert showroom' or lower(trim(coalesce(c.status,'')))<>'en stock' or nullif(trim(c.chassis),'') is null or (nullif(trim(c.client),'') is not null and upper(trim(c.client)) not like 'SHOWROOM%') then raise exception 'Chariot % indisponible ou hors transit.',q; end if;
    update public.chariots set stock=dest,client=null,updated_at=now() where qr_id=q;
    insert into public.showroom_stock(showroom_id,qr_id,chassis,engine,capacity,received_from,status)
      values(t.showroom_id,q,c.chassis,c.engine,c.capacity,'SBI','En stock')
      on conflict(qr_id) do update set showroom_id=excluded.showroom_id,chassis=excluded.chassis,engine=excluded.engine,capacity=excluded.capacity,received_at=now(),received_from=excluded.received_from,status='En stock';
    update public.showroom_transfer_lines set received_at=now(),received_by=actor where id=l.id;
    v_count:=v_count+1;
  end loop;
  if not exists(select 1 from public.showroom_transfer_lines where transfer_id=t.id and received_at is null) then
    update public.showroom_transfers set status='Réceptionné',received_at=coalesce(received_at,now()),received_by=coalesce(received_by,actor) where id=t.id;
  end if;
  return v_count;
end;
$$;
revoke all on function public.receive_showroom_transfer_partial(uuid,jsonb,text) from public,anon;
grant execute on function public.receive_showroom_transfer_partial(uuid,jsonb,text) to authenticated;

-- Legacy callers still work for a full reception, with the same locked implementation.
create or replace function public.receive_showroom_transfer(p_transfer_id uuid,p_received_by text)
returns integer language plpgsql security definer set search_path=public,auth,pg_catalog as $$
declare ids jsonb;
begin
 if auth.uid() is null or not public.is_sbi_admin() then raise exception 'Accès administrateur requis.'; end if;
 perform 1 from public.showroom_transfers where id=p_transfer_id for update;
 if not found then raise exception 'Transfert introuvable.'; end if;
 select jsonb_agg(qr_id order by qr_id) into ids from public.showroom_transfer_lines where transfer_id=p_transfer_id and received_at is null;
 if ids is null then return 0; end if;
 return public.receive_showroom_transfer_partial(p_transfer_id,ids,p_received_by);
end;
$$;
revoke all on function public.receive_showroom_transfer(uuid,text) from public,anon;
grant execute on function public.receive_showroom_transfer(uuid,text) to authenticated;

-- Reject cancellation after any physical receipt, including older frontend clients.
create or replace function public.sbi_guard_received_transfer()
returns trigger language plpgsql security definer set search_path=public,pg_catalog as $$
begin
  if new.status='Annulé' and old.status is distinct from new.status
    and exists(select 1 from public.showroom_transfer_lines where transfer_id=old.id and received_at is not null) then
    raise exception 'Un transfert partiellement réceptionné ne peut pas être annulé.';
  end if;
  return new;
end;
$$;
revoke all on function public.sbi_guard_received_transfer() from public,anon,authenticated;
drop trigger if exists sbi_guard_received_transfer on public.showroom_transfers;
create trigger sbi_guard_received_transfer before update of status on public.showroom_transfers
for each row execute function public.sbi_guard_received_transfer();

-- Prevent edits or cancellations of already shipped configurations, while allowing status updates from dispatch.
create or replace function public.sbi_guard_shipped_request()
returns trigger language plpgsql security definer set search_path=public,pg_catalog as $$
begin
  if (new.status='Annulée' and old.status is distinct from new.status or
      new.requested_quantity is distinct from old.requested_quantity or new.requested_specifications is distinct from old.requested_specifications)
    and exists(select 1 from public.showroom_request_lines where request_id=old.id and transfer_id is not null) then
    raise exception 'Configuration déjà expédiée. Annulez le transfert avant de modifier la demande.';
  end if;
  return new;
end;
$$;
revoke all on function public.sbi_guard_shipped_request() from public,anon,authenticated;
drop trigger if exists sbi_guard_shipped_request on public.showroom_requests;
create trigger sbi_guard_shipped_request before update on public.showroom_requests
for each row execute function public.sbi_guard_shipped_request();
commit;
