create table if not exists cash_sessions (
  id uuid primary key,
  business_id uuid not null references businesses(id),
  device_id uuid not null references devices(id),
  user_id uuid not null references users(id),
  opening_cup_minor bigint not null check (opening_cup_minor >= 0),
  opening_usd_minor bigint not null check (opening_usd_minor >= 0),
  declared_cup_minor bigint check (declared_cup_minor >= 0),
  declared_usd_minor bigint check (declared_usd_minor >= 0),
  expected_cup_minor bigint,
  expected_usd_minor bigint,
  status varchar(10) not null check (status in ('open', 'closed')),
  opened_at timestamptz not null,
  closed_at timestamptz,
  opened_operation_id uuid not null unique,
  closed_operation_id uuid unique
);

create unique index if not exists one_open_cash_session_per_device_idx
  on cash_sessions (business_id, device_id) where status = 'open';

create table if not exists sales (
  id uuid primary key,
  business_id uuid not null references businesses(id),
  device_id uuid not null references devices(id),
  user_id uuid not null references users(id),
  cash_session_id uuid not null references cash_sessions(id),
  total_cup_minor bigint not null check (total_cup_minor >= 0),
  exchange_rate_cup_per_usd numeric(18, 6) not null check (exchange_rate_cup_per_usd > 0),
  status varchar(12) not null check (status in ('completed', 'reversed')),
  operation_id uuid not null unique,
  occurred_at timestamptz not null,
  reversed_at timestamptz,
  reversal_operation_id uuid unique,
  reversal_reason varchar(240)
);

create table if not exists sale_lines (
  id uuid primary key,
  sale_id uuid not null references sales(id),
  product_id uuid not null,
  quantity numeric(24, 6) not null check (quantity > 0),
  unit_price_cup_minor bigint not null check (unit_price_cup_minor >= 0),
  unit_cost_cup_minor bigint not null check (unit_cost_cup_minor >= 0),
  line_total_cup_minor bigint not null check (line_total_cup_minor >= 0)
);

create table if not exists sale_payments (
  id uuid primary key,
  sale_id uuid not null references sales(id),
  method varchar(12) not null check (method in ('cash', 'transfer')),
  currency char(3) not null check (currency in ('CUP', 'USD')),
  amount_minor bigint not null check (amount_minor > 0),
  cup_equivalent_minor bigint not null check (cup_equivalent_minor >= 0)
);

create table if not exists cash_movements (
  id uuid primary key,
  business_id uuid not null references businesses(id),
  cash_session_id uuid not null references cash_sessions(id),
  user_id uuid not null references users(id),
  sale_id uuid references sales(id),
  movement_type varchar(16) not null check (movement_type in ('opening', 'sale', 'manual_in', 'manual_out', 'refund')),
  currency char(3) not null check (currency in ('CUP', 'USD')),
  amount_minor bigint not null check (amount_minor > 0),
  operation_id uuid not null,
  reason varchar(240),
  occurred_at timestamptz not null,
  unique (operation_id, movement_type, currency, sale_id)
);

create index if not exists sales_business_occurred_idx on sales (business_id, occurred_at);
create index if not exists cash_movements_session_idx on cash_movements (cash_session_id, occurred_at);
