-- Access only through sbi-share-chariot. No public table access or stored bearer URLs.
create table public.sbi_chariot_shares (
  id uuid primary key default gen_random_uuid(),
  qr_id text not null,
  chariot_id bigint not null,
  audience text not null check (audience in ('client','production','full','legacy_block')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);
create index sbi_chariot_shares_lookup on public.sbi_chariot_shares(qr_id, created_at desc);
create unique index sbi_chariot_shares_legacy on public.sbi_chariot_shares(qr_id)
  where audience = 'legacy_block';
alter table public.sbi_chariot_shares enable row level security;
revoke all on public.sbi_chariot_shares from public, anon, authenticated;
grant select, insert, update on public.sbi_chariot_shares to service_role;
