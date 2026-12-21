-- SBI: Production -> Préparation Sortie transfer workflow.
-- Adds dedicated transfer tables and RPCs. Existing public.chariots schema is not changed.

create table if not exists public.transferts_parcs (
  id uuid primary key default gen_random_uuid(),
  transfer_number text not null unique,
  source_location text not null default 'Parc Production',
  destination_location text not null default 'Préparation Sortie',
  status text not null default 'En attente de réception',
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_by_name text not null,
  dispatched_at timestamptz not null default now(),
  received_at timestamptz,
  received_by text,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by text,
  constraint transferts_parcs_status_check check(status in ('En attente de réception','Réceptionné','Annulé'))
);

create table if not exists public.transferts_parcs_lignes (
  id uuid primary key default gen_random_uuid(),
  transfer_id uuid not null references public.transferts_parcs(id) on delete cascade,
  chassis text not null,
  qr_id text,
  status text not null default 'En attente',
  created_at timestamptz not null default now(),
  engine text,
  capacity text
);
alter table public.transferts_parcs_lignes add column if not exists engine text;
alter table public.transferts_parcs_lignes add column if not exists capacity text;
alter table public.transferts_parcs_lignes drop constraint if exists transferts_parcs_lignes_transfer_id_chassis_key;
create unique index if not exists transferts_parcs_lignes_transfer_chassis_engine_uidx
  on public.transferts_parcs_lignes(transfer_id,upper(trim(chassis)),coalesce(upper(trim(engine)),''));
create index if not exists transferts_parcs_status_date_idx on public.transferts_parcs(status,dispatched_at desc);
create index if not exists transferts_parcs_lignes_transfer_idx on public.transferts_parcs_lignes(transfer_id);

alter table public.transferts_parcs enable row level security;
alter table public.transferts_parcs_lignes enable row level security;
drop policy if exists "SBI admins manage parc transfers" on public.transferts_parcs;
create policy "SBI admins manage parc transfers" on public.transferts_parcs for all to authenticated
  using(public.is_sbi_admin()) with check(public.is_sbi_admin());
drop policy if exists "SBI admins manage parc transfer lines" on public.transferts_parcs_lignes;
create policy "SBI admins manage parc transfer lines" on public.transferts_parcs_lignes for all to authenticated
  using(public.is_sbi_admin()) with check(public.is_sbi_admin());
grant select,insert,update,delete on public.transferts_parcs to authenticated;
grant select,insert,update,delete on public.transferts_parcs_lignes to authenticated;

create or replace function public.create_parc_transfer(p_items jsonb,p_created_by_name text,p_notes text default null)
returns uuid language plpgsql security definer set search_path=public,auth as $$
declare v_id uuid; v_number text; v_item record;
begin
  if auth.uid() is null or not public.is_sbi_admin() then raise exception 'Accès administrateur requis.'; end if;
  if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Saisissez au moins un numéro de châssis.'; end if;
  if exists(select 1 from (
    select upper(trim(value->>'chassis')) ch,upper(coalesce(nullif(trim(value->>'engine'),''),'')) en,count(*) n
    from jsonb_array_elements(p_items) group by 1,2 having count(*)>1
  ) d) then raise exception 'Un même châssis avec le même moteur apparaît plusieurs fois dans la liste.'; end if;
  for v_item in select trim(value->>'chassis') chassis,nullif(trim(value->>'engine'),'') engine,nullif(trim(value->>'capacity'),'') capacity from jsonb_array_elements(p_items)
  loop
    if coalesce(v_item.chassis,'')='' then raise exception 'Chaque ligne doit contenir un numéro de châssis.'; end if;
    if exists(select 1 from public.chariots c where upper(trim(coalesce(c.chassis,'')))=upper(trim(v_item.chassis))
      and upper(coalesce(nullif(trim(c.engine),''),''))=upper(coalesce(v_item.engine,'')))
    then raise exception 'Le châssis % avec ce moteur existe déjà dans SBI.',v_item.chassis; end if;
    if exists(select 1 from public.transferts_parcs_lignes l join public.transferts_parcs t on t.id=l.transfer_id
      where t.status='En attente de réception' and upper(trim(l.chassis))=upper(trim(v_item.chassis))
      and upper(coalesce(l.engine,''))=upper(coalesce(v_item.engine,'')))
    then raise exception 'Le châssis % avec ce moteur est déjà dans un transfert en attente.',v_item.chassis; end if;
  end loop;
  v_number:='TR-'||to_char(now(),'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
  insert into public.transferts_parcs(transfer_number,source_location,destination_location,status,notes,created_by,created_by_name)
  values(v_number,'Parc Production','Préparation Sortie','En attente de réception',nullif(trim(p_notes),''),auth.uid(),coalesce(nullif(trim(p_created_by_name),''),'Utilisateur SBI'))
  returning id into v_id;
  for v_item in select trim(value->>'chassis') chassis,nullif(trim(value->>'engine'),'') engine,nullif(trim(value->>'capacity'),'') capacity from jsonb_array_elements(p_items)
  loop insert into public.transferts_parcs_lignes(transfer_id,chassis,engine,capacity) values(v_id,v_item.chassis,v_item.engine,v_item.capacity); end loop;
  return v_id;
end; $$;

create or replace function public.update_parc_transfer(p_transfer_id uuid,p_items jsonb)
returns void language plpgsql security definer set search_path=public,auth as $$
declare v_transfer public.transferts_parcs%rowtype; v_item record;
begin
  if auth.uid() is null or not public.is_sbi_admin() then raise exception 'Accès administrateur requis.'; end if;
  select * into v_transfer from public.transferts_parcs where id=p_transfer_id for update;
  if not found or v_transfer.status<>'En attente de réception' then raise exception 'Ce transfert ne peut plus être modifié.'; end if;
  if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Saisissez au moins un numéro de châssis.'; end if;
  if exists(select 1 from (
    select upper(trim(value->>'chassis')) ch,upper(coalesce(nullif(trim(value->>'engine'),''),'')) en,count(*) n
    from jsonb_array_elements(p_items) group by 1,2 having count(*)>1
  ) d) then raise exception 'Un même châssis avec le même moteur apparaît plusieurs fois dans la liste.'; end if;
  for v_item in select trim(value->>'chassis') chassis,nullif(trim(value->>'engine'),'') engine from jsonb_array_elements(p_items)
  loop
    if coalesce(v_item.chassis,'')='' then raise exception 'Chaque ligne doit contenir un numéro de châssis.'; end if;
    if exists(select 1 from public.chariots c where upper(trim(coalesce(c.chassis,'')))=upper(trim(v_item.chassis))
      and upper(coalesce(nullif(trim(c.engine),''),''))=upper(coalesce(v_item.engine,'')))
    then raise exception 'Le châssis % avec ce moteur existe déjà dans SBI.',v_item.chassis; end if;
    if exists(select 1 from public.transferts_parcs_lignes l join public.transferts_parcs t on t.id=l.transfer_id
      where t.status='En attente de réception' and t.id<>p_transfer_id
      and upper(trim(l.chassis))=upper(trim(v_item.chassis)) and upper(coalesce(l.engine,''))=upper(coalesce(v_item.engine,'')))
    then raise exception 'Le châssis % avec ce moteur est déjà dans un autre transfert en attente.',v_item.chassis; end if;
  end loop;
  delete from public.transferts_parcs_lignes where transfer_id=p_transfer_id;
  for v_item in select trim(value->>'chassis') chassis,nullif(trim(value->>'engine'),'') engine,nullif(trim(value->>'capacity'),'') capacity from jsonb_array_elements(p_items)
  loop insert into public.transferts_parcs_lignes(transfer_id,chassis,engine,capacity) values(p_transfer_id,v_item.chassis,v_item.engine,v_item.capacity); end loop;
end; $$;

create or replace function public.cancel_parc_transfer(p_transfer_id uuid,p_cancelled_by text)
returns void language plpgsql security definer set search_path=public,auth as $$
declare v_status text;
begin
  if auth.uid() is null or not public.is_sbi_admin() then raise exception 'Accès administrateur requis.'; end if;
  select status into v_status from public.transferts_parcs where id=p_transfer_id for update;
  if not found or v_status<>'En attente de réception' then raise exception 'Ce transfert ne peut plus être annulé.'; end if;
  update public.transferts_parcs set status='Annulé',cancelled_at=now(),cancelled_by=coalesce(nullif(trim(p_cancelled_by),''),'Utilisateur SBI') where id=p_transfer_id;
end; $$;

create or replace function public.receive_parc_transfer(p_transfer_id uuid,p_received_by text)
returns integer language plpgsql security definer set search_path=public,auth as $$
declare
  v_transfer public.transferts_parcs%rowtype;
  v_line record;
  v_next bigint;
  v_qr text;
  v_count integer:=0;
begin
  if auth.uid() is null or not public.is_sbi_admin() then raise exception 'Accès administrateur requis.'; end if;
  select * into v_transfer from public.transferts_parcs where id=p_transfer_id for update;
  if not found then raise exception 'Transfert introuvable.'; end if;
  if v_transfer.status='Réceptionné' then
    return (select count(*)::integer from public.transferts_parcs_lignes where transfer_id=p_transfer_id and qr_id is not null);
  end if;
  if v_transfer.status<>'En attente de réception' then raise exception 'Ce transfert ne peut pas être réceptionné.'; end if;
  if not exists(select 1 from public.transferts_parcs_lignes where transfer_id=p_transfer_id) then raise exception 'Ce transfert ne contient aucun châssis.'; end if;

  perform pg_advisory_xact_lock(hashtext('sbi_chariot_qr_sequence'));
  select coalesce(max(substring(qr_id from 4)::bigint),0)+1 into v_next
    from public.chariots where qr_id~'^CH-[0-9]+$';

  for v_line in select * from public.transferts_parcs_lignes where transfer_id=p_transfer_id order by created_at,id loop
    if v_line.qr_id is null then
      if exists(select 1 from public.chariots c
        where upper(trim(coalesce(c.chassis,'')))=upper(trim(v_line.chassis))
          and upper(coalesce(nullif(trim(c.engine),''),''))=upper(coalesce(v_line.engine,''))) then
        update public.transferts_parcs_lignes
          set status='Ignoré - Déjà présent dans SBI' where id=v_line.id;
        continue;
      end if;

      v_qr:='CH-'||lpad(v_next::text,4,'0');
      insert into public.chariots(qr_id,stock,chassis,engine,capacity,status)
      values(v_qr,'Préparation Sortie',trim(v_line.chassis),v_line.engine,v_line.capacity,'En stock');
      update public.transferts_parcs_lignes set qr_id=v_qr,status='Enregistré' where id=v_line.id;
      v_next:=v_next+1;
      v_count:=v_count+1;
    end if;
  end loop;

  update public.transferts_parcs
    set status='Réceptionné',received_at=now(),received_by=coalesce(nullif(trim(p_received_by),''),'Responsable réception')
    where id=p_transfer_id;
  return v_count;
end; $$;

revoke all on function public.create_parc_transfer(jsonb,text,text) from public,anon;
revoke all on function public.update_parc_transfer(uuid,jsonb) from public,anon;
revoke all on function public.cancel_parc_transfer(uuid,text) from public,anon;
revoke all on function public.receive_parc_transfer(uuid,text) from public,anon;
grant execute on function public.create_parc_transfer(jsonb,text,text) to authenticated;
grant execute on function public.update_parc_transfer(uuid,jsonb) to authenticated;
grant execute on function public.cancel_parc_transfer(uuid,text) to authenticated;
grant execute on function public.receive_parc_transfer(uuid,text) to authenticated;

create or replace function public.add_preparation_chariot(
  p_chassis text,
  p_engine text default null,
  p_capacity text default null,
  p_lifting_height text default null,
  p_mast_type text default null
)
returns text language plpgsql security definer set search_path=public,auth as $$
declare
  v_chassis text:=upper(trim(coalesce(p_chassis,'')));
  v_engine text:=nullif(trim(coalesce(p_engine,'')),'');
  v_capacity text:=nullif(trim(coalesce(p_capacity,'')),'');
  v_height text:=nullif(trim(coalesce(p_lifting_height,'')),'');
  v_mast text:=nullif(trim(coalesce(p_mast_type,'')),'');
  v_next bigint;
  v_qr text;
begin
  if auth.uid() is null or not public.is_sbi_admin() then raise exception 'Accès administrateur requis.'; end if;
  if v_chassis='' then raise exception 'Le numéro de châssis est obligatoire.'; end if;
  perform pg_advisory_xact_lock(hashtext('sbi_chariot_qr_sequence'));
  if exists(select 1 from public.chariots c
    where upper(trim(coalesce(c.chassis,'')))=v_chassis
      and upper(coalesce(nullif(trim(c.engine),''),''))=upper(coalesce(v_engine,''))) then
    raise exception 'Ce châssis avec ce moteur existe déjà dans SBI.';
  end if;
  select coalesce(max(substring(qr_id from 4)::bigint),0)+1 into v_next
    from public.chariots where qr_id~'^CH-[0-9]+$';
  v_qr:='CH-'||lpad(v_next::text,4,'0');
  insert into public.chariots(qr_id,stock,chassis,engine,capacity,lifting_height,mast_type,status)
  values(v_qr,'Préparation Sortie',v_chassis,v_engine,v_capacity,v_height,v_mast,'En stock');
  return v_qr;
end; $$;
revoke all on function public.add_preparation_chariot(text,text,text,text,text) from public,anon;
grant execute on function public.add_preparation_chariot(text,text,text,text,text) to authenticated;
