export const schema = `
pragma journal_mode = WAL;
pragma foreign_keys = ON;

create table if not exists products (
  id text primary key,
  business_id text not null,
  sku text not null,
  name text not null,
  sale_price_cup_minor text not null,
  minimum_stock text not null,
  base_unit text not null,
  barcode text,
  category text,
  image_uri text,
  unit_kind text not null default 'unit',
  attributes text not null default '{}',
  units_per_package text not null default '1',
  parent_product_id text,
  version integer not null default 1,
  created_at text not null,
  unique (business_id, sku)
);

create unique index if not exists products_business_barcode_idx
  on products (business_id, barcode)
  where barcode is not null;

create table if not exists sync_outbox (
  operation_id text primary key,
  business_id text not null,
  device_id text not null,
  related_device_id text,
  user_id text not null,
  schema_version integer not null,
  operation_type text not null,
  occurred_at text not null,
  payload text not null,
  status text not null default 'pending',
  rejection_code text,
  rejection_message text,
  attempt_count integer not null default 0,
  last_attempt_at text
);

create index if not exists sync_outbox_pending_idx
  on sync_outbox (status, occurred_at);

create table if not exists sync_metadata (
  key text primary key,
  value text not null
);

create table if not exists inventory_movements (
  id text primary key,
  operation_id text not null unique,
  business_id text not null,
  product_id text not null,
  device_id text not null,
  movement_type text not null,
  quantity_delta text not null,
  original_currency text,
  original_unit_cost_minor text,
  exchange_rate_cup_per_usd text,
  unit_cost_cup_minor text,
  occurred_at text not null
);

create table if not exists device_product_stock (
  business_id text not null,
  device_id text not null,
  product_id text not null,
  quantity text not null default '0',
  average_cost_cup_minor text not null default '0',
  primary key (business_id, device_id, product_id)
);

create table if not exists cash_sessions (
  id text primary key,
  business_id text not null,
  device_id text not null,
  user_id text not null,
  opening_cup_minor text not null,
  opening_usd_minor text not null,
  declared_cup_minor text,
  declared_usd_minor text,
  expected_cup_minor text,
  expected_usd_minor text,
  status text not null,
  opened_at text not null,
  closed_at text,
  opened_operation_id text not null unique,
  closed_operation_id text unique
);

create unique index if not exists one_open_cash_session_per_device_idx
  on cash_sessions (business_id, device_id) where status = 'open';

create table if not exists sales (
  id text primary key,
  business_id text not null,
  device_id text not null,
  user_id text not null,
  cash_session_id text not null,
  total_cup_minor text not null,
  exchange_rate_cup_per_usd text not null,
  status text not null,
  operation_id text not null unique,
  occurred_at text not null,
  reversed_at text,
  reversal_operation_id text unique,
  reversal_reason text
);

create table if not exists sale_lines (
  id text primary key,
  sale_id text not null,
  product_id text not null,
  quantity text not null,
  unit_price_cup_minor text not null,
  unit_cost_cup_minor text not null,
  line_total_cup_minor text not null
);

create table if not exists sale_payments (
  id text primary key,
  sale_id text not null,
  method text not null,
  currency text not null,
  amount_minor text not null,
  cup_equivalent_minor text not null
);

create table if not exists cash_movements (
  id text primary key,
  business_id text not null,
  cash_session_id text not null,
  user_id text not null,
  sale_id text,
  movement_type text not null,
  currency text not null,
  amount_minor text not null,
  operation_id text not null,
  reason text,
  occurred_at text not null
);

create index if not exists sales_business_occurred_idx on sales (business_id, occurred_at);
create index if not exists cash_movements_session_idx on cash_movements (cash_session_id, occurred_at);

create table if not exists pending_transfers (
  operation_id text primary key,
  transfer_id text not null,
  product_id text not null,
  to_device_id text not null,
  quantity text not null,
  created_at text not null
);
`;
