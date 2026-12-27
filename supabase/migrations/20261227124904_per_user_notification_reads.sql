create table public.notification_reads (
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 notification_id bigint not null references public.maintenance(id) on delete cascade,
 read_at timestamptz not null default now(),
 primary key(user_id, notification_id)
);
create index notification_reads_event_idx on public.notification_reads(notification_id);
alter table public.notification_reads enable row level security;
revoke all on public.notification_reads from public, anon, authenticated;
grant select on public.notification_reads to authenticated;
grant insert(notification_id) on public.notification_reads to authenticated;
create policy own_read_marks on public.notification_reads for select to authenticated
 using (user_id=(select auth.uid()));
create policy record_own_reads on public.notification_reads for insert to authenticated
 with check (user_id=(select auth.uid()));

-- Ignore obsolete IDs from browser caches and make retries harmless.
create function public.sbi_mark_notifications_read(event_ids bigint[], expected_user uuid)
returns void language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if auth.uid() is distinct from expected_user then raise exception 'Session modifiée'; end if;
 insert into public.notification_reads(notification_id)
 select id from public.maintenance where id=any(event_ids)
 on conflict(user_id,notification_id) do nothing;
end;
$$;
revoke all on function public.sbi_mark_notifications_read(bigint[],uuid) from public, anon;
grant execute on function public.sbi_mark_notifications_read(bigint[],uuid) to authenticated;
alter publication supabase_realtime add table public.notification_reads;
