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
 created_at timestamptz not null default now()
);
create table if not exists public.showroom_request_lines (
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null references public.showroom_requests(id) on delete cascade,
 qr_id text not null references public.chariots(qr_id),
 transfer_id uuid references public.showroom_transfers(id),
 created_at timestamptz not null default now(),
 unique(request_id,qr_id)
);
alter table public.showroom_requests enable row level security;
alter table public.showroom_request_lines enable row level security;
drop policy if exists showroom_requests_admin_all on public.showroom_requests;
create policy showroom_requests_admin_all on public.showroom_requests for all to authenticated using (public.is_sbi_admin()) with check (public.is_sbi_admin());
drop policy if exists showroom_request_lines_admin_all on public.showroom_request_lines;
create policy showroom_request_lines_admin_all on public.showroom_request_lines for all to authenticated using (public.is_sbi_admin()) with check (public.is_sbi_admin());

create or replace function public.dispatch_showroom_request(p_request_id uuid,p_qr_ids jsonb,p_created_by_name text,p_notes text default null)
returns uuid language plpgsql security definer set search_path=public,auth as $$
declare r public.showroom_requests%rowtype; v_id uuid; v_number text; q text; c public.chariots%rowtype; v_sent integer;
begin
 if auth.uid() is null or not public.is_sbi_admin() then raise exception 'Accès administrateur requis.'; end if;
 select * into r from public.showroom_requests where id=p_request_id for update;
 if not found or r.status in ('Expédiée','Annulée') then raise exception 'Demande introuvable ou clôturée.'; end if;
 if jsonb_typeof(p_qr_ids)<>'array' or jsonb_array_length(p_qr_ids)=0 then raise exception 'Sélectionnez les chariots à expédier.'; end if;
 for q in select value from jsonb_array_elements_text(p_qr_ids) loop
   select * into c from public.chariots where qr_id=q for update;
   if not found then raise exception 'Chariot introuvable : %',q; end if;
   if lower(trim(coalesce(c.status,'')))<>'en stock' or upper(trim(coalesce(c.stock,''))) not in ('STOCK1','STOCK2','PRÉPARATION SORTIE','PREPARATION SORTIE','FABRICATION') then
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
