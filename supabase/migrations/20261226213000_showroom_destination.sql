alter table public.showroom_transfer_lines add column dispatch_original_status text;
CREATE OR REPLACE FUNCTION public.dispatch_showroom_request(p_request_id uuid, p_qr_ids jsonb, p_created_by_name text, p_notes text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_catalog'
AS $function$
declare r public.showroom_requests%rowtype; c public.chariots%rowtype; q text; specs jsonb; v_id uuid; v_number text; v_sent integer; target_name text; assigned_name text;
begin
  if auth.uid() is null or not public.is_sbi_admin() then raise exception 'Accès administrateur requis.'; end if;
  if p_qr_ids is null or jsonb_typeof(p_qr_ids)<>'array' or jsonb_array_length(p_qr_ids)=0 then raise exception 'Sélectionnez les châssis.'; end if;
  if exists(select 1 from jsonb_array_elements_text(p_qr_ids) v(value) group by value having count(*)>1 or value is null) then raise exception 'Sélection invalide.'; end if;
  select * into r from public.showroom_requests where id=p_request_id for update;
  if not found or r.status in ('Expédiée','Annulée') then raise exception 'Demande introuvable ou clôturée.'; end if;
  if not exists(select 1 from public.showrooms where id=r.showroom_id and active) then raise exception 'Showroom désactivé.'; end if;
  select trim(regexp_replace(upper(regexp_replace(normalize(coalesce(s.name,''),NFD),U&'[\0300-\036F]','','g')),'[[:space:]]+',' ','g')) into strict target_name from public.showrooms s where s.id=r.showroom_id and s.active for share;
  specs:=r.requested_specifications::jsonb;
  if specs is null or jsonb_typeof(specs)<>'object' or exists(select 1 from unnest(array['engine','capacity','mast_type','lifting_height']) f(k) where nullif(trim(specs->>k),'') is null) then raise exception 'Configuration incomplète.'; end if;
  select count(*) into v_sent from public.showroom_request_lines where request_id=r.id and transfer_id is not null;
  if jsonb_array_length(p_qr_ids)>r.requested_quantity-v_sent then raise exception 'Quantité restante dépassée.'; end if;
  -- Stable lock order prevents two overlapping transfers claiming the same unit.
  for q in select value from jsonb_array_elements_text(p_qr_ids) order by value loop
    select * into c from public.chariots where qr_id=q for update;
    if not found or (lower(trim(coalesce(c.status,'')))<>'en stock' and (lower(trim(coalesce(c.status,''))) not in ('réservé','reserve') or nullif(trim(c.client),'') is null))
      or upper(trim(coalesce(c.stock,''))) not in ('STOCK1','STOCK2','PRÉPARATION SORTIE','PREPARATION SORTIE')
      or nullif(trim(c.chassis),'') is null then
      raise exception 'Chariot % indisponible.',q;
    end if;
    if exists(select 1 from unnest(array['engine','capacity','mast_type','lifting_height']) f(k)
      where upper(regexp_replace(trim(coalesce(to_jsonb(c)->>k,'')),'\s+',' ','g'))<>upper(regexp_replace(trim(specs->>k),'\s+',' ','g'))) then raise exception 'Configuration différente pour %.',q; end if;
    assigned_name:=trim(regexp_replace(upper(regexp_replace(normalize(coalesce(c.client,''),NFD),U&'[\0300-\036F]','','g')),'[[:space:]]+',' ','g'));
    if assigned_name<>'' and (target_name not like 'SHOWROOM _%' or assigned_name<>target_name) then
      raise exception 'Chariot % affecté à un autre client.',q;
    end if;
    if exists(
      with events as (
        select id,created_at,type,case when pg_input_is_valid(travaux,'jsonb') then travaux::jsonb end as payload
        from public.maintenance where qr_id=q and type in ('Planification livraison','Annulation planification livraison')
      ), latest as (
        select distinct on (coalesce(payload->>'id',id::text)) type,trim(regexp_replace(upper(regexp_replace(normalize(coalesce(payload->>'destination',''),NFD),U&'[\0300-\036F]','','g')),'[[:space:]]+',' ','g')) as dest
        from events where payload->>'qr'=q
        order by coalesce(payload->>'id',id::text),created_at desc,id desc
      )
      select 1 from latest where type='Planification livraison' and not (
        target_name like 'SHOWROOM _%' and (dest=target_name or
          (assigned_name=target_name and (dest='' or regexp_replace(dest,'^[0-9]+ *- *','')=substr(target_name,10))))
      )
    ) then raise exception 'Chariot % déjà planifié.',q; end if;
    if exists(select 1 from public.showroom_transfer_lines l join public.showroom_transfers t on t.id=l.transfer_id where l.qr_id=q and l.received_at is null and t.status='En attente de réception')
       or exists(select 1 from public.showroom_request_lines l where l.request_id=r.id and l.qr_id=q and l.transfer_id is not null) then raise exception 'Chariot % déjà expédié.',q; end if;
  end loop;
  v_number:='SBI-'||to_char(now(),'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  insert into public.showroom_transfers(transfer_number,showroom_id,status,notes,created_by,created_by_name)
  values(v_number,r.showroom_id,'En attente de réception',nullif(trim(p_notes),''),auth.uid(),coalesce(nullif(trim(p_created_by_name),''),'SBI')) returning id into v_id;
  for q in select value from jsonb_array_elements_text(p_qr_ids) order by value loop
    select * into c from public.chariots where qr_id=q;
    insert into public.showroom_transfer_lines(transfer_id,qr_id,chassis,engine,capacity,source_stock,source_client,dispatch_original_status)
    values(v_id,c.qr_id,c.chassis,c.engine,c.capacity,c.stock,c.client,c.status);
    update public.chariots set stock='Transfert showroom',status='En stock',client=(select name from public.showrooms where id=r.showroom_id),updated_at=now() where qr_id=q;
    insert into public.showroom_request_lines(request_id,qr_id,transfer_id) values(r.id,q,v_id)
      on conflict(request_id,qr_id) do update set transfer_id=excluded.transfer_id;
  end loop;
  update public.showroom_requests set status=case when v_sent+jsonb_array_length(p_qr_ids)>=requested_quantity then 'Expédiée' else 'Partiellement expédiée' end where id=r.id;
  return v_id;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.cancel_showroom_transfer(p_transfer_id uuid, p_cancelled_by text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare v_transfer public.showroom_transfers%rowtype; v_line record; v_request_id uuid; v_sent integer; v_qty integer;
begin
 if auth.uid() is null or not public.is_sbi_admin() then raise exception 'Accès administrateur requis.'; end if;
 select * into v_transfer from public.showroom_transfers where id=p_transfer_id for update;
 if not found or v_transfer.status<>'En attente de réception' then raise exception 'Seul un transfert en attente peut être annulé.'; end if;
 for v_line in select * from public.showroom_transfer_lines where transfer_id=p_transfer_id order by created_at,id loop
   update public.chariots set stock=v_line.source_stock,status=case when status='En stock' then coalesce(v_line.dispatch_original_status,status) else status end,client=v_line.source_client where qr_id=v_line.qr_id and lower(trim(coalesce(stock,'')))='transfert showroom';
   update public.showroom_request_lines set transfer_id=null where transfer_id=p_transfer_id and qr_id=v_line.qr_id returning request_id into v_request_id;
 end loop;
 update public.showroom_transfers set status='Annulé',cancelled_at=now(),cancelled_by=coalesce(nullif(trim(p_cancelled_by),''),'Utilisateur SBI') where id=p_transfer_id;
 if v_request_id is not null then
   select requested_quantity into v_qty from public.showroom_requests where id=v_request_id;
   select count(*) into v_sent from public.showroom_request_lines where request_id=v_request_id and transfer_id is not null;
   update public.showroom_requests set status=case when v_sent>=v_qty then 'Expédiée' when v_sent>0 then 'Partiellement expédiée' else 'Nouvelle' end where id=v_request_id;
 end if;
end; $function$
;
