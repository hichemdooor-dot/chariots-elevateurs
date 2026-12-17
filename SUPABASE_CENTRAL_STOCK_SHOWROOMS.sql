-- Central SBI stock and showroom request workflow
create table if not exists public.showroom_requests (
 id uuid primary key default gen_random_uuid(),
 showroom_id uuid not null references public.showrooms(id),
 request_date date not null default current_date,
 requested_quantity integer not null check(requested_quantity > 0),
 requested_specifications text,
 notes text,
 status text not null default 'Nouvelle' check(status in ('Nouvelle','En préparation','Partiellement expédiée','Expédiée','Annulée')),
 created_by uuid references auth.users(id),
 created_by_name text,
 created_at timestamptz not null default now(),
 request_source text,
 requested_chassis text[] not null default '{}'::text[]
);
create table if not exists public.showroom_request_lines (
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null references public.showroom_requests(id) on delete cascade,
 qr_id text not null references public.chariots(qr_id),
 transfer_id uuid references public.showroom_transfers(id),
 created_at timestamptz not null default now(),
 unique(request_id,qr_id)
);
alter table public.showroom_requests add column if not exists request_source text;
alter table public.showroom_requests add column if not exists requested_chassis text[] not null default '{}'::text[];
alter table public.showroom_requests enable row level security;
alter table public.showroom_request_lines enable row level security;
drop policy if exists showroom_requests_admin_all on public.showroom_requests;
create policy showroom_requests_admin_all on public.showroom_requests for all to authenticated using (public.is_sbi_admin()) with check (public.is_sbi_admin());
drop policy if exists showroom_request_lines_admin_all on public.showroom_request_lines;
create policy showroom_request_lines_admin_all on public.showroom_request_lines for all to authenticated using (public.is_sbi_admin()) with check (public.is_sbi_admin());
grant select,insert,update,delete on public.showroom_requests, public.showroom_request_lines to authenticated;

create or replace function public.dispatch_showroom_request(p_request_id uuid,p_qr_ids jsonb,p_created_by_name text,p_notes text default null)
returns uuid language plpgsql security definer set search_path=public,auth as $$
declare r public.showroom_requests%rowtype; v_id uuid; v_number text; q text; c public.chariots%rowtype; v_sent integer; v_remaining integer;
begin
 if auth.uid() is null or not public.is_sbi_admin() then raise exception 'Accès administrateur requis.'; end if;
 select * into r from public.showroom_requests where id=p_request_id for update;
 if not found or r.status in ('Expédiée','Annulée') then raise exception 'Demande introuvable ou clôturée.'; end if;
 if jsonb_typeof(p_qr_ids)<>'array' or jsonb_array_length(p_qr_ids)=0 then raise exception 'Sélectionnez les chariots à expédier.'; end if;
 select count(*) into v_sent from public.showroom_request_lines where request_id=r.id and transfer_id is not null;
 v_remaining:=greatest(r.requested_quantity-v_sent,0);
 if jsonb_array_length(p_qr_ids)>v_remaining then raise exception 'La quantité sélectionnée dépasse le reste à expédier (%).',v_remaining; end if;
 for q in select value from jsonb_array_elements_text(p_qr_ids) loop
   select * into c from public.chariots where qr_id=q for update;
   if not found then raise exception 'Chariot introuvable : %',q; end if;
   if lower(trim(coalesce(c.status,'')))<>'en stock' or upper(trim(coalesce(c.stock,''))) not in ('STOCK1','STOCK2','PRÉPARATION SORTIE','PREPARATION SORTIE','FABRICATION') or nullif(trim(coalesce(c.client,'')),'') is not null then
     raise exception 'Le chariot % n’est pas disponible au stock central.',coalesce(c.chassis,q);
   end if;
   if exists(select 1 from public.showroom_request_lines where qr_id=q and transfer_id is not null) then raise exception 'Le chariot % est déjà affecté à un transfert.',coalesce(c.chassis,q); end if;
 end loop;
 v_number:='SBI-'||to_char(now(),'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
 insert into public.showroom_transfers(transfer_number,showroom_id,status,notes,created_by,created_by_name)
 values(v_number,r.showroom_id,'En attente de réception',nullif(trim(p_notes),''),auth.uid(),coalesce(nullif(trim(p_created_by_name),''),'SBI')) returning id into v_id;
 for q in select value from jsonb_array_elements_text(p_qr_ids) loop
   select * into c from public.chariots where qr_id=q for update;
   insert into public.showroom_transfer_lines(transfer_id,qr_id,chassis,engine,capacity,source_stock,source_client)
   values(v_id,c.qr_id,c.chassis,c.engine,c.capacity,c.stock,c.client);
   update public.chariots set stock='Transfert showroom' where qr_id=q;
   insert into public.showroom_request_lines(request_id,qr_id,transfer_id) values(r.id,q,v_id)
   on conflict(request_id,qr_id) do update set transfer_id=excluded.transfer_id;
 end loop;
 select count(*) into v_sent from public.showroom_request_lines where request_id=r.id and transfer_id is not null;
 update public.showroom_requests set status=case when v_sent>=requested_quantity then 'Expédiée' else 'Partiellement expédiée' end where id=r.id;
 return v_id;
end; $$;
revoke all on function public.dispatch_showroom_request(uuid,jsonb,text,text) from public,anon;
grant execute on function public.dispatch_showroom_request(uuid,jsonb,text,text) to authenticated;
alter table public.showroom_requests add column if not exists request_source text;
create or replace function public.receive_showroom_transfer(p_transfer_id uuid,p_received_by text)
returns integer language plpgsql security definer set search_path=public,auth as $$
declare v_transfer public.showroom_transfers%rowtype; v_line record; v_count integer:=0; v_destination_name text;
begin
 if auth.uid() is null or not public.is_sbi_admin() then raise exception 'Accès administrateur requis.'; end if;
 select * into v_transfer from public.showroom_transfers where id=p_transfer_id for update;
 if not found then raise exception 'Transfert introuvable.'; end if;
 if v_transfer.status='Réceptionné' then return (select count(*)::integer from public.showroom_transfer_lines where transfer_id=p_transfer_id); end if;
 if v_transfer.status<>'En attente de réception' then raise exception 'Ce transfert ne peut pas être réceptionné.'; end if;
 select name into v_destination_name from public.showrooms where id=v_transfer.showroom_id;
 for v_line in select * from public.showroom_transfer_lines where transfer_id=p_transfer_id order by created_at,id loop
   update public.chariots set stock='STOCK SHOWROOM '||upper(v_destination_name)
   where qr_id=v_line.qr_id and lower(trim(coalesce(stock,'')))='transfert showroom';
   if not found then raise exception 'Le chariot % n’est plus en transit.',v_line.chassis; end if;
   insert into public.showroom_stock(showroom_id,qr_id,chassis,engine,capacity,received_from,status)
   values(v_transfer.showroom_id,v_line.qr_id,v_line.chassis,v_line.engine,v_line.capacity,coalesce(v_line.source_client,'SBI'),'En stock')
   on conflict(qr_id) do update set showroom_id=excluded.showroom_id,chassis=excluded.chassis,engine=excluded.engine,capacity=excluded.capacity,received_at=now(),received_from=excluded.received_from,status='En stock';
   v_count:=v_count+1;
 end loop;
 update public.showroom_transfers set status='Réceptionné',received_at=now(),received_by=coalesce(nullif(trim(p_received_by),''),'Responsable showroom') where id=p_transfer_id;
 return v_count;
end; $;
revoke all on function public.receive_showroom_transfer(uuid,text) from public,anon;
grant execute on function public.receive_showroom_transfer(uuid,text) to authenticated;

create or replace function public.cancel_showroom_transfer(p_transfer_id uuid,p_cancelled_by text)
returns void language plpgsql security definer set search_path=public,auth as $$
declare v_transfer public.showroom_transfers%rowtype; v_line record; v_request_id uuid; v_sent integer; v_qty integer;
begin
 if auth.uid() is null or not public.is_sbi_admin() then raise exception 'Accès administrateur requis.'; end if;
 select * into v_transfer from public.showroom_transfers where id=p_transfer_id for update;
 if not found or v_transfer.status<>'En attente de réception' then raise exception 'Seul un transfert en attente peut être annulé.'; end if;
 for v_line in select * from public.showroom_transfer_lines where transfer_id=p_transfer_id order by created_at,id loop
   update public.chariots set stock=v_line.source_stock,client=v_line.source_client where qr_id=v_line.qr_id and lower(trim(coalesce(stock,'')))='transfert showroom';
   update public.showroom_request_lines set transfer_id=null where transfer_id=p_transfer_id and qr_id=v_line.qr_id returning request_id into v_request_id;
 end loop;
 update public.showroom_transfers set status='Annulé',cancelled_at=now(),cancelled_by=coalesce(nullif(trim(p_cancelled_by),''),'Utilisateur SBI') where id=p_transfer_id;
 if v_request_id is not null then
   select requested_quantity into v_qty from public.showroom_requests where id=v_request_id;
   select count(*) into v_sent from public.showroom_request_lines where request_id=v_request_id and transfer_id is not null;
   update public.showroom_requests set status=case when v_sent>=v_qty then 'Expédiée' when v_sent>0 then 'Partiellement expédiée' else 'Nouvelle' end where id=v_request_id;
 end if;
end; $;
revoke all on function public.cancel_showroom_transfer(uuid,text) from public,anon;
grant execute on function public.cancel_showroom_transfer(uuid,text) to authenticated;

-- Reconcile showroom units previously recorded with the showroom name in Client.
insert into public.showroom_stock(showroom_id,qr_id,chassis,engine,capacity,received_from,status)
select s.id,c.qr_id,c.chassis,c.engine,c.capacity,'SBI','En stock'
from public.chariots c
join public.showrooms s on
 (upper(c.stock)='STOCK SHOWROOM ALGER' and upper(s.name)='SHOWROOM ALGER')
 or (upper(c.stock)='STOCK SHOWROOM BEJAIA' and upper(translate(s.name,'ÉÈÊËéèêëÏï','EEEEeeeeIi'))='SHOWROOM BEJAIA')
 or (upper(c.stock)='STOCK SHOWROOM ORAN' and upper(s.name)='SHOWROOM ORAN')
where upper(coalesce(c.stock,'')) like 'STOCK SHOWROOM%'
on conflict(qr_id) do update set showroom_id=excluded.showroom_id,chassis=excluded.chassis,engine=excluded.engine,capacity=excluded.capacity,status='En stock';
update public.chariots c set client=null
where upper(coalesce(c.stock,'')) like 'STOCK SHOWROOM%'
and upper(trim(coalesce(c.client,''))) in ('SHOWROOM ALGER','SHOWROOM ORAN','SHOWROOM BEJAIA','BÉJAÏA','SHOWROOM BÉJAÏA','SHOWROOM ORAN ');
