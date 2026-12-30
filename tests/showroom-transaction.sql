-- Run after the migration body, within the same transaction.
-- Every fixture and simulated claim is rolled back by the inner subtransaction.
do $test$
declare
  a uuid; sh uuid; req uuid; tr uuid; prior uuid;
  q1 text:='SBI-TEST-'||gen_random_uuid(); q2 text:='SBI-TEST-'||gen_random_uuid();
  q3 text:='SBI-TEST-'||gen_random_uuid();
  specs text:='{"engine":"SBI TEST","capacity":"2T","mast_type":"TEST","lifting_height":"3M"}';
  n integer;
begin
  select user_id into a from public.sbi_user_profiles where role='admin' and not coalesce(disabled,false) limit 1;
  select id into sh from public.showrooms where active order by name limit 1;
  if a is null or sh is null then raise exception 'Test prerequisites missing'; end if;
  begin
    perform set_config('request.jwt.claim.sub',a::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
    if not public.is_sbi_admin() then raise exception 'Test admin context failed'; end if;
    insert into public.chariots(id,qr_id,stock,chassis,engine,capacity,mast_type,lifting_height,status)
    values (-1,q1,'STOCK1',q1,'SBI TEST','2T','TEST','3M','En stock'),
           (-2,q2,'STOCK2',q2,'SBI TEST','2T','TEST','3M','En stock'),
           (-3,q3,'STOCK1',q3,'SBI TEST','3T','TEST','3M','En stock');
    insert into public.showroom_requests(showroom_id,requested_quantity,requested_specifications,status,created_by,created_by_name)
    values(sh,2,specs,'Nouvelle',a,'SBI transaction test') returning id into req;
    begin
      perform public.dispatch_showroom_request(req,jsonb_build_array(q3),'SBI test');
      raise exception 'Mismatch was accepted' using errcode='XX000';
    exception when raise_exception then
      if sqlerrm not like 'Configuration différente%' then raise; end if;
    end;
    begin
      perform public.dispatch_showroom_request(req,jsonb_build_array(q1,q1),'SBI test');
      raise exception 'Duplicate was accepted' using errcode='XX000';
    exception when raise_exception then
      if sqlerrm <> 'Sélection invalide.' then raise; end if;
    end;
    prior:=public.dispatch_showroom_request(req,jsonb_build_array(q1),'SBI test');
    begin
      perform public.edit_showroom_shipment(prior,req,jsonb_build_array(q3),'SBI test');
      raise exception 'Invalid replacement accepted' using errcode='XX000';
    exception when raise_exception then
      if sqlerrm not like 'Configuration différente%' then raise; end if;
    end;
    if not exists(select from public.showroom_transfers where id=prior and status='En attente de réception')
      or not exists(select from public.showroom_request_lines where request_id=req and qr_id=q1 and transfer_id=prior)
      or not exists(select from public.chariots where qr_id=q1 and stock='Transfert showroom') then
      raise exception 'Failed replacement lost original shipment';
    end if;
    tr:=public.edit_showroom_shipment(prior,req,jsonb_build_array(q2),'SBI test');
    if not exists(select from public.showroom_transfers where id=prior and status='Annulé' and cancelled_at is not null)
      or not exists(select from public.showroom_transfer_lines where transfer_id=prior and qr_id=q1)
      or not exists(select from public.chariots where qr_id=q1 and stock='STOCK1' and coalesce(client,'')='')
      or not exists(select from public.showroom_request_lines where transfer_id=tr and request_id=req and qr_id=q2) then
      raise exception 'Replacement history or stock incorrect';
    end if;
    prior:=public.dispatch_showroom_request(req,jsonb_build_array(q1),'SBI test');
    update public.chariots set status='Réservé',client='SBI TEST CLIENT' where qr_id=q2;
    perform public.cancel_showroom_transfer(tr,'SBI test');
    if not exists(select from public.chariots where qr_id=q2 and stock='STOCK2' and status='Réservé' and client='SBI TEST CLIENT')
      or not exists(select from public.showroom_requests where id=req and status='Partiellement expédiée')
      or not exists(select from public.showroom_request_lines where request_id=req and transfer_id=prior and qr_id=q1) then
      raise exception 'Cancellation overwrote a reservation or changed another shipment';
    end if;
    perform public.cancel_showroom_transfer(prior,'SBI test');
    if not exists(select from public.showroom_requests where id=req and status='Nouvelle') then raise exception 'Request did not reopen'; end if;
    update public.chariots set status='En stock',client=null where qr_id=q2;
    tr:=public.dispatch_showroom_request(req,jsonb_build_array(q1,q2),'SBI test');
    if (select count(*) from public.chariots where qr_id in(q1,q2) and stock='Transfert showroom' and client=(select name from public.showrooms where id=sh))<>2 then raise exception 'Dispatch stock failed'; end if;
    if (select status from public.showroom_requests where id=req)<>'Expédiée' then raise exception 'Dispatch request status failed'; end if;
    n:=public.receive_showroom_transfer_partial(tr,jsonb_build_array(q1),'SBI test');
    if (select client from public.chariots where qr_id=q1) is distinct from (select name from public.showrooms where id=sh) then raise exception 'Receipt client failed'; end if;
    if n<>1 or (select count(*) from public.showroom_transfer_lines where transfer_id=tr and received_at is not null)<>1 then raise exception 'Partial receipt failed'; end if;
    if (select status from public.showroom_transfers where id=tr)<>'En attente de réception' then raise exception 'Premature transfer closure'; end if;
    if (select count(*) from public.showroom_stock where qr_id=q1 and showroom_id=sh and status='En stock')<>1 then raise exception 'Physical reception record missing'; end if;
    if public.receive_showroom_transfer_partial(tr,jsonb_build_array(q1),'SBI test')<>0 then raise exception 'Receipt replay accepted'; end if;
    begin
      perform public.cancel_showroom_transfer(tr,'SBI test');
      raise exception 'Partial transfer cancellation accepted' using errcode='XX000';
    exception when raise_exception then
      if sqlerrm not like 'Un transfert partiellement réceptionné%' then raise; end if;
    end;
    begin
      perform public.edit_showroom_shipment(tr,req,jsonb_build_array(q2),'SBI test');
      raise exception 'Partial transfer edit accepted' using errcode='XX000';
    exception when raise_exception then
      if sqlerrm not like 'Un transfert partiellement réceptionné%' then raise; end if;
    end;
    n:=public.receive_showroom_transfer(tr,'SBI test');
    if n<>1 or (select status from public.showroom_transfers where id=tr)<>'Réceptionné' then raise exception 'Full receipt failed'; end if;
    update public.chariots set status='Livré' where qr_id=q1;
    if (select status from public.showroom_stock where qr_id=q1)<>'Livré' then raise exception 'Fleet sync failed'; end if;
    -- Deliberate rollback, not an unexpected validation error.
    raise exception 'TEST_FIXTURES_ROLLBACK' using errcode='P9001';
  exception when sqlstate 'P9001' then
    if sqlerrm <> 'TEST_FIXTURES_ROLLBACK' then raise; end if;
  end;
  if exists(select 1 from public.chariots where qr_id in(q1,q2,q3)) then raise exception 'Test rollback failed'; end if;
  raise notice 'SBI showroom transaction tests passed; all fixtures rolled back.';
end;
$test$;
