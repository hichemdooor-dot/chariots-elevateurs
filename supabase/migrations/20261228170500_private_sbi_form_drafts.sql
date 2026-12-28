-- Private form drafts only. Each editing session owns a separate document.
create table public.sbi_form_drafts (
  user_id uuid not null references auth.users(id) on delete cascade,
  draft_id uuid not null,
  page text not null check(length(page) between 1 and 768),
  revision bigint not null check(revision > 0),
  fields jsonb not null check(jsonb_typeof(fields)='array'),
  edited_at timestamptz not null,
  primary key(user_id, draft_id)
);
create index sbi_form_drafts_recent on public.sbi_form_drafts(user_id,page,edited_at desc);
alter table public.sbi_form_drafts enable row level security;
revoke all on public.sbi_form_drafts from anon, authenticated, public;
grant select,insert,update on public.sbi_form_drafts to authenticated;
create policy own_drafts on public.sbi_form_drafts for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create function public.sbi_draft_revision_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.page <> old.page or new.draft_id <> old.draft_id or new.revision < old.revision
     or (new.revision = old.revision and new.fields <> old.fields) then
    raise exception 'Stale or conflicting draft';
  end if;
  return new;
end;
$$;
revoke all on function public.sbi_draft_revision_guard() from public, anon, authenticated;
create trigger guard_draft_revision before update on public.sbi_form_drafts
for each row execute function public.sbi_draft_revision_guard();
