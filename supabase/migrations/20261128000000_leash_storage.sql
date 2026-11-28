-- Leash app storage: activity log, agent names, sign-in state and rate limits.
--
-- Access model: only the app server talks to these tables, using the service role key.
-- Row Level Security is enabled on every table with no policies, and all privileges are
-- revoked from the anon and authenticated roles, so the public API keys can read or
-- write nothing. The service role bypasses RLS.
--
-- No IP addresses or personal data are stored. Rate-limit keys are HMAC hashes.
-- Safe to run more than once.

-- ---------------------------------------------------------------------------------------
-- Activity log: payments, blocks, deposits, withdrawals, pauses, rule changes, agents.
-- ---------------------------------------------------------------------------------------
create table if not exists public.activity (
  id              bigint generated always as identity primary key,
  created_at      timestamptz not null default now(),
  owner           text not null check (owner ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  agent           text check (agent ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  kind            text not null check (kind in (
                    'payment', 'deposit', 'withdraw', 'pause', 'unpause', 'rules',
                    'leash_created', 'leash_closed', 'leash_upgraded', 'agent_created', 'fee_topup')),
  result          text not null check (result in ('ok', 'blocked', 'failed')),
  amount_lamports bigint check (amount_lamports >= 0),
  recipient       text check (recipient ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  reason          text check (char_length(reason) <= 200),
  signature       text unique check (signature ~ '^[1-9A-HJ-NP-Za-km-z]{64,90}$')
);

create index if not exists activity_owner_agent_time on public.activity (owner, agent, created_at desc);
create index if not exists activity_owner_time on public.activity (owner, created_at desc);

-- ---------------------------------------------------------------------------------------
-- Agent display names and colors, per owner wallet.
-- ---------------------------------------------------------------------------------------
create table if not exists public.agent_names (
  owner      text not null check (owner ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  agent      text not null check (agent ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  name       text not null check (char_length(name) between 1 and 32),
  color      text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  kind       text not null check (kind in ('default', 'managed', 'external')),
  updated_at timestamptz not null default now(),
  primary key (owner, agent)
);

-- ---------------------------------------------------------------------------------------
-- Wallet sign-in: one-time challenges and server-side sessions.
-- ---------------------------------------------------------------------------------------
create table if not exists public.auth_challenges (
  nonce      text primary key check (nonce ~ '^[0-9a-f]{32}$'),
  owner      text not null check (owner ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  message    text not null check (char_length(message) <= 1000),
  expires_at timestamptz not null
);

create table if not exists public.sessions (
  id         text primary key check (id ~ '^[0-9a-f]{32}$'),
  owner      text not null check (owner ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists sessions_owner on public.sessions (owner);

-- ---------------------------------------------------------------------------------------
-- Fixed-window counters shared by every server instance.
-- ---------------------------------------------------------------------------------------
create table if not exists public.rate_limits (
  key      text primary key check (key ~ '^[0-9a-f]{64}$'),
  count    integer not null default 0,
  reset_at timestamptz not null
);

-- Counts one request against `p_key`. Returns whether it is within `p_limit`, and the
-- milliseconds until the window resets.
create or replace function public.leash_rate_limit(p_key text, p_limit integer, p_window_ms integer)
returns table (allowed boolean, retry_after_ms integer)
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
  v_reset timestamptz;
begin
  insert into public.rate_limits as rl (key, count, reset_at)
  values (p_key, 1, now() + make_interval(secs => p_window_ms / 1000.0))
  on conflict (key) do update set
    count    = case when rl.reset_at <= now() then 1 else rl.count + 1 end,
    reset_at = case when rl.reset_at <= now() then excluded.reset_at else rl.reset_at end
  returning rl.count, rl.reset_at into v_count, v_reset;

  allowed := v_count <= p_limit;
  retry_after_ms := greatest(0, ceil(extract(epoch from (v_reset - now())) * 1000))::integer;
  return next;
end;
$$;

-- Takes one unit from every key at once, or from none if any key is at its limit
-- (used for the daily AI budget: global and per wallet).
create or replace function public.leash_take_budget(p_keys text[], p_limits integer[], p_window_ms integer)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  i integer;
  v_count integer;
begin
  if array_length(p_keys, 1) is distinct from array_length(p_limits, 1) then
    raise exception 'keys and limits must have the same length';
  end if;

  for i in 1 .. coalesce(array_length(p_keys, 1), 0) loop
    insert into public.rate_limits (key, count, reset_at)
    values (p_keys[i], 0, now() + make_interval(secs => p_window_ms / 1000.0))
    on conflict (key) do nothing;

    update public.rate_limits
       set count = 0, reset_at = now() + make_interval(secs => p_window_ms / 1000.0)
     where key = p_keys[i] and reset_at <= now();

    select count into v_count from public.rate_limits where key = p_keys[i] for update;
    if v_count >= p_limits[i] then
      return false;
    end if;
  end loop;

  update public.rate_limits set count = count + 1 where key = any (p_keys);
  return true;
end;
$$;

-- Removes expired challenges, sessions and counters. Called now and then by the server.
create or replace function public.leash_cleanup()
returns void
language sql
set search_path = ''
as $$
  delete from public.auth_challenges where expires_at < now();
  delete from public.sessions where expires_at < now();
  delete from public.rate_limits where reset_at < now() - interval '1 day';
$$;

-- ---------------------------------------------------------------------------------------
-- Lock everything down: RLS on, no policies, server role only.
-- ---------------------------------------------------------------------------------------
alter table public.activity        enable row level security;
alter table public.agent_names     enable row level security;
alter table public.auth_challenges enable row level security;
alter table public.sessions        enable row level security;
alter table public.rate_limits     enable row level security;

revoke all on table public.activity, public.agent_names, public.auth_challenges, public.sessions, public.rate_limits
  from public, anon, authenticated;
grant select, insert, update, delete
  on table public.activity, public.agent_names, public.auth_challenges, public.sessions, public.rate_limits
  to service_role;
grant usage, select on sequence public.activity_id_seq to service_role;

revoke all on function public.leash_rate_limit(text, integer, integer) from public, anon, authenticated;
revoke all on function public.leash_take_budget(text[], integer[], integer) from public, anon, authenticated;
revoke all on function public.leash_cleanup() from public, anon, authenticated;
grant execute on function public.leash_rate_limit(text, integer, integer) to service_role;
grant execute on function public.leash_take_budget(text[], integer[], integer) to service_role;
grant execute on function public.leash_cleanup() to service_role;
