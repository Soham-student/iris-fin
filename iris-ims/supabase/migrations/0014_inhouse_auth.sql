-- In-house member onboarding/reset links and TOTP authenticator app (2FA) support.
-- Supabase Auth stays active for password verification and OAuth (e.g. Google),
-- while member setup/reset links never depend on Supabase emails.

create table if not exists ims.auth_tokens (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references ims.members(id) on delete cascade,
  purpose text not null check (purpose in ('setup', 'reset')),
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_by uuid references ims.members(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists auth_tokens_member_idx on ims.auth_tokens(member_id, purpose) where used_at is null;

alter table ims.auth_tokens enable row level security;
-- No policies for authenticated/anon: accessed only via server-side privileged connection.

create table if not exists ims.mfa_totp (
  member_id uuid primary key references ims.members(id) on delete cascade,
  secret_enc text not null,
  enabled boolean not null default false,
  verified_at timestamptz,
  recovery_hashes text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table ims.mfa_totp enable row level security;
-- No policies for authenticated/anon: secrets and hashes never leave the server.

alter table ims.settings add column if not exists require_mfa boolean not null default false;
