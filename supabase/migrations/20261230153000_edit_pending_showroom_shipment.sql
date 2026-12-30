-- Lock the transfer before checking receipt, including for the original tracking tab.
CREATE OR REPLACE FUNCTION public.cancel_showroom_transfer(p_transfer_id uuid, p_cancelled_by text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_transfer public.showroom_transfers%rowtype; v_line record; v_request_id uuid; v_sent integer; v_qty integer;
 v_machine public.chariots%rowtype; v_destination text; v_reassigned boolean;
begin
 if auth.uid() is null or not public.is_sbi_admin() then raise exception 'Accès administrateur requis.'; end if;
 select * into v_transfer from public.showroom_transfers where id=p_transfer_id for update;
 if not found or v_transfer.status<>'En attente de réception' then raise exception 'Seul un transfert en attente peut être annulé.'; end if;
 if v_transfer.received_at is not null or exists(select from public.showroom_transfer_lines where transfer_id=p_transfer_id and received_at is not null) then
   raise exception 'Un transfert partiellement réceptionné ne peut pas être annulé.';
 end if;
 select name into v_destination from public.showrooms where id=v_transfer.showroom_id;
 select distinct request_id into v_request_id from public.showroom_request_lines where transfer_id=p_transfer_id;
 if v_request_id is not null then
   perform 1 from public.showroom_requests where id=v_request_id and showroom_id=v_transfer.showroom_id for update;
   if not found or exists(select from public.showroom_request_lines where transfer_id=p_transfer_id and request_id<>v_request_id) then
     raise exception 'Affectation de la demande incohérente.';
   end if;
 end if;
 for v_line in select * from public.showroom_transfer_lines where transfer_id=p_transfer_id order by qr_id for update loop
   select * into v_machine from public.chariots where qr_id=v_line.qr_id for update;
   -- Restore the original location without undoing a later customer reservation.
   v_reassigned:=v_request_id is not null and v_machine.client is distinct from v_destination
     and nullif(trim(v_machine.client),'') is not null and lower(trim(v_machine.status)) in ('réservé','reserve');
   if v_request_id is not null and (
     lower(trim(coalesce(v_machine.stock,'')))<>'transfert showroom' or nullif(trim(v_line.source_stock),'') is null
     or (not coalesce(v_reassigned,false) and (coalesce(v_machine.status,'')<>'En stock'
       or (nullif(trim(v_machine.client),'') is not null and v_machine.client is distinct from v_destination)))) then
     raise exception 'Chariot % modifié ou hors transit. Vérifiez sa fiche.',v_line.chassis;
   end if;
   update public.chariots set stock=v_line.source_stock,
     status=case when status='En stock' then coalesce(v_line.dispatch_original_status,status) else status end,
     client=case when v_reassigned then client else v_line.source_client end
     where qr_id=v_line.qr_id and lower(trim(coalesce(stock,'')))='transfert showroom';
   update public.showroom_request_lines set transfer_id=null where transfer_id=p_transfer_id and qr_id=v_line.qr_id;
 end loop;
 update public.showroom_transfers set status='Annulé',cancelled_at=now(),cancelled_by=coalesce(nullif(trim(p_cancelled_by),''),'Utilisateur SBI') where id=p_transfer_id;
 if v_request_id is not null then
   select requested_quantity into v_qty from public.showroom_requests where id=v_request_id;
   select count(*) into v_sent from public.showroom_request_lines where request_id=v_request_id and transfer_id is not null;
   update public.showroom_requests set status=case when v_sent>=v_qty then 'Expédiée' when v_sent>0 then 'Partiellement expédiée' else 'Nouvelle' end where id=v_request_id;
 end if;
end; $function$
;

-- A replacement and its cancellation commit together or both roll back.
create or replace function public.edit_showroom_shipment(
 p_transfer_id uuid, p_request_id uuid, p_qr_ids jsonb, p_actor text
) returns uuid
language plpgsql security invoker set search_path = ''
as $function$
declare
 t public.showroom_transfers%rowtype;
begin
 if auth.uid() is null or not public.is_sbi_admin() then raise exception 'Accès administrateur requis.'; end if;
 select * into t from public.showroom_transfers where id=p_transfer_id for update;
 if not found or t.status<>'En attente de réception' then raise exception 'Expédition indisponible. Actualisez la page.'; end if;
 if p_request_id is null or not exists(select from public.showroom_request_lines where transfer_id=t.id and request_id=p_request_id) then
   raise exception 'Cette expédition ne correspond plus à la demande.';
 end if;
 if p_qr_ids is null or jsonb_typeof(p_qr_ids)<>'array' or jsonb_array_length(p_qr_ids)=0 then
   raise exception 'Sélectionnez les châssis.';
 end if;
 if (select array_agg(qr_id order by qr_id) from public.showroom_transfer_lines where transfer_id=t.id)
    = (select array_agg(value order by value) from jsonb_array_elements_text(p_qr_ids)) then
   raise exception 'Aucune modification de la sélection.';
 end if;
 perform public.cancel_showroom_transfer(t.id,p_actor);
 return public.dispatch_showroom_request(p_request_id,p_qr_ids,p_actor,
   concat_ws(E'\n',nullif(t.notes,''),'Remplace '||t.transfer_number));
end;
$function$;
revoke all on function public.edit_showroom_shipment(uuid,uuid,jsonb,text) from public,anon;
grant execute on function public.edit_showroom_shipment(uuid,uuid,jsonb,text) to authenticated;
