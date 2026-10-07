create table if not exists businesses (
  id uuid primary key,
  name varchar(120) not null,
  exchange_rate_cup_per_usd numeric(18, 6) not null default 1 check (exchange_rate_cup_per_usd > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists activation_codes (
  id uuid primary key,
  code_hash char(64) not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by_business_id uuid references businesses(id),
  created_at timestamptz not null default now()
);

create table if not exists users (
  id uuid primary key,
  business_id uuid not null references businesses(id),
  username varchar(50) not null,
  password_hash text not null,
  role varchar(20) not null check (role in ('owner', 'seller', 'warehouse')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, username)
);

create table if not exists devices (
  id uuid primary key,
  business_id uuid not null references businesses(id),
  name varchar(80) not null,
  is_active boolean not null default true,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists sessions (
  id uuid primary key,
  token_hash char(64) not null unique,
  business_id uuid not null references businesses(id),
  user_id uuid not null references users(id),
  device_id uuid not null references devices(id),
  validated_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists sessions_token_active_idx
  on sessions (token_hash, expires_at)
  where revoked_at is null;
