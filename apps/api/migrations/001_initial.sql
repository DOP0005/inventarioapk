create table if not exists sync_operations (
  server_sequence bigint generated always as identity primary key,
  operation_id uuid not null unique,
  business_id uuid not null,
  device_id uuid not null,
  user_id uuid not null,
  schema_version integer not null,
  operation_type text not null,
  occurred_at timestamptz not null,
  received_at timestamptz not null default now(),
  payload jsonb not null
);

create index if not exists sync_operations_business_sequence_idx
  on sync_operations (business_id, server_sequence);

create table if not exists products (
  id uuid not null,
  business_id uuid not null,
  sku varchar(80) not null,
  name varchar(160) not null,
  sale_price_cup_minor bigint not null check (sale_price_cup_minor >= 0),
  minimum_stock numeric(24, 6) not null check (minimum_stock >= 0),
  base_unit varchar(30) not null,
  barcode varchar(80),
  version integer not null default 1,
  created_by_operation_id uuid not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (business_id, id),
  unique (business_id, sku)
);

create unique index if not exists products_business_barcode_idx
  on products (business_id, barcode)
  where barcode is not null;
