-- SBI global interface customization settings
-- Applied to the SBI Supabase project.
create table if not exists public.sbi_interface_settings (
  id boolean primary key default true check (id = true),
  settings jsonb not null default '{}'::jsonb,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);

alter table public.sbi_interface_settings enable row level security;
grant select on public.sbi_interface_settings to authenticated;
grant insert, update on public.sbi_interface_settings to authenticated;

drop policy if exists "Authenticated users can read SBI interface settings" on public.sbi_interface_settings;
create policy "Authenticated users can read SBI interface settings"
  on public.sbi_interface_settings for select to authenticated
  using (true);

drop policy if exists "SBI admin can insert interface settings" on public.sbi_interface_settings;
create policy "SBI admin can insert interface settings"
  on public.sbi_interface_settings for insert to authenticated
  with check (lower(coalesce(auth.jwt() ->> 'email','')) = 'hichemdooor@gmail.com');

drop policy if exists "SBI admin can update interface settings" on public.sbi_interface_settings;
create policy "SBI admin can update interface settings"
  on public.sbi_interface_settings for update to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email','')) = 'hichemdooor@gmail.com')
  with check (lower(coalesce(auth.jwt() ->> 'email','')) = 'hichemdooor@gmail.com');
