create table if not exists inventory_movements (
  id uuid primary key,
  business_id uuid not null references businesses(id),
  product_id uuid not null,
  device_id uuid not null references devices(id),
  movement_type varchar(30) not null,
  quantity_delta numeric(24, 6) not null,
  original_currency char(3),
  original_unit_cost_minor bigint,
  exchange_rate_cup_per_usd numeric(18, 6),
  unit_cost_cup_minor bigint,
  operation_id uuid not null unique,
  occurred_at timestamptz not null,
  created_at timestamptz not null default now(),
  foreign key (business_id, product_id) references products(business_id, id)
);

create table if not exists device_product_stock (
  business_id uuid not null,
  device_id uuid not null references devices(id),
  product_id uuid not null,
  quantity numeric(24, 6) not null default 0 check (quantity >= 0),
  average_cost_cup_minor bigint not null default 0 check (average_cost_cup_minor >= 0),
  updated_at timestamptz not null default now(),
  primary key (business_id, device_id, product_id),
  foreign key (business_id, product_id) references products(business_id, id)
);

create index if not exists inventory_movements_business_product_idx
  on inventory_movements (business_id, product_id, occurred_at);
