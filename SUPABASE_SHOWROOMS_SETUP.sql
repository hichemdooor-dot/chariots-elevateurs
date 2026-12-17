-- SBI Showrooms: independent showroom stock without altering public.chariots schema.
create extension if not exists pgcrypto;

create table if not exists public.showrooms (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text,
  phone text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);
create unique index if not exists showrooms_name_ci_uidx on public.showrooms (upper(trim(name)));

create table if not exists public.showroom_transfers (
  id uuid primary key default gen_random_uuid(),
  transfer_number text not null unique,
  showroom_id uuid not null references public.showrooms(id),
  status text not null default 'En attente de réception'
    check(status in ('En attente de réception','Réceptionné','Annulé')),
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_by_name text not null,
  dispatched_at timestamptz not null default now(),
  received_at timestamptz,
  received_by text,
  cancelled_at timestamptz,
  cancelled_by text
);
create table if not exists public.showroom_transfer_lines (
  id uuid primary key default gen_random_uuid(),
  transfer_id uuid not null references public.showroom_transfers(id) on delete cascade,
  qr_id text not null,
  chassis text,
  engine text,
  capacity text,
  source_stock text not null default 'STOCK1',
  created_at timestamptz not null default now(),
  unique(transfer_id,qr_id)
);
create table if not exists public.showroom_stock (
  id uuid primary key default gen_random_uuid(),
  showroom_id uuid not null references public.showrooms(id),
  qr_id text not null unique,
  chassis text,
  engine text,
  capacity text,
  received_at timestamptz not null default now(),
  received_from text not null default 'SBI',
  status text not null default 'En stock'
);
alter table public.showroom_transfer_lines add column if not exists source_stock text not null default 'STOCK1';
create index if not exists showroom_stock_showroom_idx on public.showroom_stock(showroom_id,received_at desc);
create index if not exists showroom_transfers_date_idx on public.showroom_transfers(dispatched_at desc);
create index if not exists showroom_transfer_lines_transfer_idx on public.showroom_transfer_lines(transfer_id);

alter table public.showrooms enable row level security;
alter table public.showroom_transfers enable row level security;
alter table public.showroom_transfer_lines enable row level security;
alter table public.showroom_stock enable row level security;
drop policy if exists "SBI admins manage showrooms" on public.showrooms;
create policy "SBI admins manage showrooms" on public.showrooms for all to authenticated using(public.is_sbi_admin()) with check(public.is_sbi_admin());
drop policy if exists "SBI admins manage showroom transfers" on public.showroom_transfers;
create policy "SBI admins manage showroom transfers" on public.showroom_transfers for all to authenticated using(public.is_sbi_admin()) with check(public.is_sbi_admin());
drop policy if exists "SBI admins manage showroom transfer lines" on public.showroom_transfer_lines;
create policy "SBI admins manage showroom transfer lines" on public.showroom_transfer_lines for all to authenticated using(public.is_sbi_admin()) with check(public.is_sbi_admin());
drop policy if exists "SBI admins manage showroom stock" on public.showroom_stock;
create policy "SBI admins manage showroom stock" on public.showroom_stock for all to authenticated using(public.is_sbi_admin()) with check(public.is_sbi_admin());
grant select,insert,update,delete on public.showrooms,public.showroom_transfers,public.showroom_transfer_lines,public.showroom_stock to authenticated;

create or replace function public.create_showroom_transfer(p_showroom_id uuid,p_qr_ids jsonb,p_created_by_name text,p_notes text default null)
returns uuid language plpgsql security definer set search_path=public,auth as $$
declare v_id uuid; v_number text; v_qr text; v_chariot public.chariots%rowtype;
begin
  if auth.uid() is null or not public.is_sbi_admin() then raise exception 'Accès administrateur requis.'; end if;
  if not exists(select 1 from public.showrooms where id=p_showroom_id and active=true) then raise exception 'Showroom introuvable ou désactivé.'; end if;
  if p_qr_ids is null or jsonb_typeof(p_qr_ids)<>'array' or jsonb_array_length(p_qr_ids)=0 then raise exception 'Sélectionnez au moins un chariot.'; end if;
  if exists(select 1 from (select value::text q,count(*) n from jsonb_array_elements_text(p_qr_ids) group by 1 having count(*)>1) d) then raise exception 'Un chariot est sélectionné plusieurs fois.'; end if;
  for v_qr in select value from jsonb_array_elements_text(p_qr_ids)
  loop
    select * into v_chariot from public.chariots where qr_id=v_qr for update;
    if not found then raise exception 'Chariot introuvable : %',v_qr; end if;
    if lower(trim(coalesce(v_chariot.status,'')))<>'en stock' or upper(trim(coalesce(v_chariot.stock,''))) not in ('STOCK1','PRÉPARATION SORTIE','PREPARATION SORTIE') then
      raise exception 'Le chariot % n’est pas disponible dans le stock SBI.',coalesce(v_chariot.chassis,v_qr);
    end if;
    if exists(select 1 from public.showroom_stock where qr_id=v_qr) then raise exception 'Le chariot % est déjà affecté à un showroom.',coalesce(v_chariot.chassis,v_qr); end if;
    if exists(select 1 from public.showroom_transfer_lines l join public.showroom_transfers t on t.id=l.transfer_id where l.qr_id=v_qr and t.status='En attente de réception') then raise exception 'Le chariot % est déjà dans un transfert showroom en attente.',coalesce(v_chariot.chassis,v_qr); end if;
  end loop;
  v_number:='SH-'||to_char(now(),'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
  insert into public.showroom_transfers(transfer_number,showroom_id,status,notes,created_by,created_by_name)
  values(v_number,p_showroom_id,'En attente de réception',nullif(trim(p_notes),''),auth.uid(),coalesce(nullif(trim(p_created_by_name),''),'Utilisateur SBI')) returning id into v_id;
  insert into public.showroom_transfer_lines(transfer_id,qr_id,chassis,engine,capacity,source_stock)
  select v_id,c.qr_id,c.chassis,c.engine,c.capacity,c.stock
  from public.chariots c where c.qr_id in (select value from jsonb_array_elements_text(p_qr_ids));
  update public.chariots set stock='Transfert showroom' where qr_id in (select value from jsonb_array_elements_text(p_qr_ids));
  return v_id;
end; $$;

create or replace function public.receive_showroom_transfer(p_transfer_id uuid,p_received_by text)
returns integer language plpgsql security definer set search_path=public,auth as $$
declare v_transfer public.showroom_transfers%rowtype; v_line record; v_count integer:=0;
begin
  if auth.uid() is null or not public.is_sbi_admin() then raise exception 'Accès administrateur requis.'; end if;
  select * into v_transfer from public.showroom_transfers where id=p_transfer_id for update;
  if not found then raise exception 'Transfert introuvable.'; end if;
  if v_transfer.status='Réceptionné' then return (select count(*)::integer from public.showroom_stock s join public.showroom_transfer_lines l on l.qr_id=s.qr_id where l.transfer_id=p_transfer_id); end if;
  if v_transfer.status<>'En attente de réception' then raise exception 'Ce transfert ne peut pas être réceptionné.'; end if;
  for v_line in select * from public.showroom_transfer_lines where transfer_id=p_transfer_id order by created_at,id
  loop
    if exists(select 1 from public.showroom_stock where qr_id=v_line.qr_id) then raise exception 'Le chariot % est déjà affecté à un showroom.',v_line.chassis; end if;
    update public.chariots set stock='Showroom' where qr_id=v_line.qr_id and lower(trim(coalesce(status,'')))='en stock' and lower(trim(coalesce(stock,'')))='transfert showroom';
    if not found then raise exception 'Le chariot % n’est plus disponible dans le stock SBI.',v_line.chassis; end if;
    insert into public.showroom_stock(showroom_id,qr_id,chassis,engine,capacity,received_from)
    values(v_transfer.showroom_id,v_line.qr_id,v_line.chassis,v_line.engine,v_line.capacity,'SBI');
    v_count:=v_count+1;
  end loop;
  update public.showroom_transfers set status='Réceptionné',received_at=now(),received_by=coalesce(nullif(trim(p_received_by),''),'Responsable showroom') where id=p_transfer_id;
  return v_count;
end; $$;

create or replace function public.cancel_showroom_transfer(p_transfer_id uuid,p_cancelled_by text)
returns void language plpgsql security definer set search_path=public,auth as $$
declare v_status text;
begin
  if auth.uid() is null or not public.is_sbi_admin() then raise exception 'Accès administrateur requis.'; end if;
  select status into v_status from public.showroom_transfers where id=p_transfer_id for update;
  if not found or v_status<>'En attente de réception' then raise exception 'Seul un transfert en attente peut être annulé.'; end if;
  update public.chariots c set stock=l.source_stock from public.showroom_transfer_lines l where l.transfer_id=p_transfer_id and l.qr_id=c.qr_id and lower(trim(coalesce(c.stock,'')))='transfert showroom';
  update public.showroom_transfers set status='Annulé',cancelled_at=now(),cancelled_by=coalesce(nullif(trim(p_cancelled_by),''),'Utilisateur SBI') where id=p_transfer_id;
end; $$;

revoke all on function public.create_showroom_transfer(uuid,jsonb,text,text) from public,anon;
revoke all on function public.receive_showroom_transfer(uuid,text) from public,anon;
revoke all on function public.cancel_showroom_transfer(uuid,text) from public,anon;
grant execute on function public.create_showroom_transfer(uuid,jsonb,text,text) to authenticated;
grant execute on function public.receive_showroom_transfer(uuid,text) to authenticated;
grant execute on function public.cancel_showroom_transfer(uuid,text) to authenticated;
