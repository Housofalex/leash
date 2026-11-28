-- App-managed agent keys, encrypted by the app server before they are stored.
--
-- secret_enc is "v1:" + base64url(iv | auth tag | ciphertext) from AES-256-GCM. The key lives
-- only in the server's AGENT_KEYS_ENCRYPTION_KEY env var, never in the database, and the
-- ciphertext is bound to its address and owner, so a row cannot be copied onto another one.
-- Same lockdown as the other tables: RLS on, no policies, server role only. Safe to run again.

create table if not exists public.managed_agents (
  address    text primary key check (address ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  owner      text not null check (owner ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  secret_enc text not null check (secret_enc ~ '^v1:[A-Za-z0-9_-]+$' and char_length(secret_enc) between 100 and 400),
  created_at timestamptz not null default now()
);

create index if not exists managed_agents_owner on public.managed_agents (owner);

alter table public.managed_agents enable row level security;
revoke all on table public.managed_agents from public, anon, authenticated;
grant select, insert, delete on table public.managed_agents to service_role;
