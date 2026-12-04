-- Phase 1: accounts, append-only audit log, demo settings.
-- All data is fictional demo data. Row-level security is enabled with NO policies on every table:
-- Supabase's public REST API (anon / authenticated keys) can therefore read or write nothing.
-- Only the API server, connecting with the database role, touches these tables.

create table app_users (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('office', 'driver')),
  username text not null,                       -- office: login name; driver: employee / vendor ID
  display_name text not null,
  role text not null check (role in ('dispatcher', 'approver', 'accounts', 'workshop', 'admin', 'vendor', 'driver')),
  branch text,
  vendor_ref text,                              -- seeded vendor id, e.g. V-01 (vendor master arrives in a later phase)
  driver_ref text,                              -- seeded driver id, e.g. D-12 (driver master arrives in a later phase)
  secret_hash text not null,                    -- bcrypt of the password (office) or PIN (driver). Never the plain value.
  status text not null default 'active' check (status in ('active', 'inactive')),
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  constraint app_users_kind_role check ((kind = 'driver' and role = 'driver') or (kind = 'office' and role <> 'driver'))
);
create unique index app_users_username_uq on app_users (lower(username));

create table audit_log (
  id bigint generated always as identity primary key,
  ts timestamptz not null default now(),
  actor_id uuid,
  actor_name text not null,
  actor_role text not null,
  entity text not null,
  entity_id text not null,
  entity_label text not null default '',
  action text not null,
  field text,
  old_value text,
  new_value text,
  reason text,
  device text,
  ip text
);
create index audit_log_entity_idx on audit_log (entity, entity_id, ts desc);
create index audit_log_ts_idx on audit_log (ts desc);

-- The audit log is append-only: rows can be added, never changed or removed.
-- The demo reset clears it with TRUNCATE, a deliberate operation that is audited separately.
create function audit_log_immutable() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'audit_log is append-only';
end $$;
create trigger audit_log_append_only before update or delete on audit_log
  for each row execute function audit_log_immutable();

create table demo_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

alter table app_users enable row level security;
alter table audit_log enable row level security;
alter table demo_settings enable row level security;
