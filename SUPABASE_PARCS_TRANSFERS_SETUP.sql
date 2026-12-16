-- SBI: automatic registration of received forklifts from Production to Preparation Sortie.
-- Existing SBI tables and columns are left unchanged.

create table if not exists public.transferts_parcs (
  id uuid primary key default gen_random_uuid(),
  transfer_number text not null unique,
  source_location text not null default 'Parc Production',
  destination_location text not null default 'Préparation Sortie',
  status text not null default 'En attente de réception'
    check (status in ('En attente de réception','Réceptionné')),
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_by_name text not null,
  dispatched_at timestamptz not null default now(),
  received_at timestamptz,
  received_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.transferts_parcs_lignes (
  id uuid primary key default gen_random_uuid(),
  transfer_id uuid not null references public.transferts_parcs(id) on delete cascade,
  chassis text not null,
  qr_id text,
  status text not null default 'En attente',
  created_at timestamptz not null default now(),
  unique (transfer_id, chassis)
);

create index if not exists transferts_parcs_status_date_idx on public.transferts_parcs(status, dispatched_at desc);
create index if not exists transferts_parcs_lignes_transfer_idx on public.transferts_parcs_lignes(transfer_id);

alter table public.transferts_parcs enable row level security;
alter table public.transferts_parcs_lignes enable row level security;

drop policy if exists "SBI admins manage parc transfers" on public.transferts_parcs;
create policy "SBI admins manage parc transfers" on public.transferts_parcs for all to authenticated
  using (public.is_sbi_admin()) with check (public.is_sbi_admin());

drop policy if exists "SBI admins manage parc transfer lines" on public.transferts_parcs_lignes;
create policy "SBI admins manage parc transfer lines" on public.transferts_parcs_lignes for all to authenticated
  using (public.is_sbi_admin()) with check (public.is_sbi_admin());

grant select, insert, update, delete on public.transferts_parcs to authenticated;
grant select, insert, update, delete on public.transferts_parcs_lignes to authenticated;

create or replace function public.create_parc_transfer(p_chassis text[], p_created_by_name text, p_notes text default null)
returns uuid language plpgsql security definer set search_path = public, auth as $$
declare
  v_id uuid;
  v_number text;
  v_clean text[];
  v_chassis text;
begin
  if auth.uid() is null or not public.is_sbi_admin() then raise exception 'Accès administrateur requis.'; end if;
  if coalesce(array_length(p_chassis,1),0)=0 then raise exception 'Saisissez au moins un numéro de châssis.'; end if;
  select array_agg(trim(x)) into v_clean from unnest(p_chassis) x where trim(coalesce(x,'')) <> '';
  if coalesce(array_length(v_clean,1),0)=0 then raise exception 'Saisissez au moins un numéro de châssis.'; end if;
  if (select count(*) from unnest(v_clean) x) <> (select count(distinct upper(trim(x))) from unnest(v_clean) x) then
    raise exception 'Un même numéro de châssis apparaît plusieurs fois dans la liste.';
  end if;
  if exists(select 1 from public.chariots c join unnest(v_clean) x on upper(trim(coalesce(c.chassis,'')))=upper(trim(x))) then
    raise exception 'Au moins un châssis existe déjà dans le stock SBI. Vérifiez la liste avant de continuer.';
  end if;
  v_number := 'TR-' || to_char(now(),'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
  insert into public.transferts_parcs(transfer_number,source_location,destination_location,status,notes,created_by,created_by_name)
  values(v_number,'Parc Production','Préparation Sortie','En attente de réception',nullif(trim(p_notes),''),auth.uid(),coalesce(nullif(trim(p_created_by_name),''),'Utilisateur SBI'))
  returning id into v_id;
  foreach v_chassis in array v_clean loop
    insert into public.transferts_parcs_lignes(transfer_id,chassis) values(v_id,trim(v_chassis));
  end loop;
  return v_id;
end;
$$;

create or replace function public.receive_parc_transfer(p_transfer_id uuid,p_received_by text)
returns integer language plpgsql security definer set search_path = public, auth as $$
declare
  v_transfer public.transferts_parcs%rowtype;
  v_line record;
  v_next bigint;
  v_qr text;
  v_count integer := 0;
begin
  if auth.uid() is null or not public.is_sbi_admin() then raise exception 'Accès administrateur requis.'; end if;
  select * into v_transfer from public.transferts_parcs where id=p_transfer_id for update;
  if not found then raise exception 'Transfert introuvable.'; end if;
  if v_transfer.status='Réceptionné' then
    return (select count(*)::integer from public.transferts_parcs_lignes where transfer_id=p_transfer_id and qr_id is not null);
  end if;
  if not exists(select 1 from public.transferts_parcs_lignes where transfer_id=p_transfer_id) then raise exception 'Ce transfert ne contient aucun châssis.'; end if;
  perform pg_advisory_xact_lock(hashtext('sbi_chariot_qr_sequence'));
  select coalesce(max(substring(qr_id from 4)::bigint),0)+1 into v_next
  from public.chariots where qr_id ~ '^CH-[0-9]+$';
  for v_line in select * from public.transferts_parcs_lignes where transfer_id=p_transfer_id order by created_at,id loop
    if v_line.qr_id is null then
      if exists(select 1 from public.chariots where upper(trim(coalesce(chassis,'')))=upper(trim(v_line.chassis))) then
        raise exception 'Le châssis % existe déjà dans SBI. Réception annulée sans modification.',v_line.chassis;
      end if;
      v_qr := 'CH-' || lpad(v_next::text,4,'0');
      insert into public.chariots(qr_id,stock,chassis,status) values(v_qr,'Préparation Sortie',trim(v_line.chassis),'En stock');
      update public.transferts_parcs_lignes set qr_id=v_qr,status='Enregistré' where id=v_line.id;
      v_next:=v_next+1;v_count:=v_count+1;
    end if;
  end loop;
  update public.transferts_parcs set status='Réceptionné',received_at=now(),received_by=coalesce(nullif(trim(p_received_by),''),'Responsable réception') where id=p_transfer_id;
  return v_count;
end;
$$;

revoke all on function public.create_parc_transfer(text[],text,text) from public,anon;
revoke all on function public.receive_parc_transfer(uuid,text) from public,anon;
grant execute on function public.create_parc_transfer(text[],text,text) to authenticated;
grant execute on function public.receive_parc_transfer(uuid,text) to authenticated;
