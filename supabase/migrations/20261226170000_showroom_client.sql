CREATE OR REPLACE FUNCTION public.dispatch_showroom_request(p_request_id uuid, p_qr_ids jsonb, p_created_by_name text, p_notes text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_catalog'
AS $function$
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
    update public.chariots set stock='Transfert showroom',client=(select name from public.showrooms where id=r.showroom_id),updated_at=now() where qr_id=q;
    insert into public.showroom_request_lines(request_id,qr_id,transfer_id) values(r.id,q,v_id)
      on conflict(request_id,qr_id) do update set transfer_id=excluded.transfer_id;
  end loop;
  update public.showroom_requests set status=case when v_sent+jsonb_array_length(p_qr_ids)>=requested_quantity then 'Expédiée' else 'Partiellement expédiée' end where id=r.id;
  return v_id;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.receive_showroom_transfer_partial(p_transfer_id uuid, p_qr_ids jsonb, p_received_by text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_catalog'
AS $function$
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
    if not found or lower(trim(coalesce(c.stock,'')))<>'transfert showroom' or lower(trim(coalesce(c.status,'')))<>'en stock' or nullif(trim(c.chassis),'') is null or (nullif(trim(c.client),'') is not null and upper(trim(c.client)) not like 'SHOWROOM%' and c.client is distinct from (select name from public.showrooms where id=t.showroom_id)) then raise exception 'Chariot % indisponible ou hors transit.',q; end if;
    update public.chariots set stock=dest,client=(select name from public.showrooms where id=t.showroom_id),updated_at=now() where qr_id=q;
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
$function$
;