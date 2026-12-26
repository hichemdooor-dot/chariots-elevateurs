create table public.sbi_user_themes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  theme text not null check (theme in ('dark','light'))
);
alter table public.sbi_user_themes enable row level security;
revoke all on public.sbi_user_themes from public, anon, authenticated;
grant select, insert, update on public.sbi_user_themes to authenticated;
create policy own_theme on public.sbi_user_themes for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
