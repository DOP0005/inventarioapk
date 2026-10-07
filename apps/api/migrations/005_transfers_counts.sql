alter table inventory_movements add column if not exists related_device_id uuid;
alter table inventory_movements drop constraint if exists inventory_movements_operation_id_key;
drop index if exists inventory_movement_operation_device_type_idx;
create unique index if not exists inventory_movement_operation_device_product_type_idx
  on inventory_movements (operation_id, device_id, product_id, movement_type);

create table if not exists inventory_transfers (
  id uuid primary key,
  business_id uuid not null references businesses(id),
  product_id uuid not null,
  from_device_id uuid not null references devices(id),
  to_device_id uuid not null references devices(id),
  quantity numeric(24, 6) not null check (quantity > 0),
  unit_cost_cup_minor bigint not null check (unit_cost_cup_minor >= 0),
  operation_id uuid not null unique,
  created_at timestamptz not null default now(),
  foreign key (business_id, product_id) references products(business_id, id),
  check (from_device_id <> to_device_id)
);

create table if not exists inventory_counts (
  id uuid primary key,
  business_id uuid not null references businesses(id),
  started_by_user_id uuid not null references users(id),
  status varchar(20) not null check (status in ('awaiting_devices', 'counting', 'confirmed', 'cancelled')),
  started_at timestamptz not null default now(),
  confirmed_at timestamptz
);

create unique index if not exists one_active_count_per_business_idx
  on inventory_counts (business_id)
  where status in ('awaiting_devices', 'counting');

create table if not exists inventory_count_devices (
  count_id uuid not null references inventory_counts(id) on delete cascade,
  device_id uuid not null references devices(id),
  acknowledged_at timestamptz,
  primary key (count_id, device_id)
);

create table if not exists inventory_count_lines (
  count_id uuid not null references inventory_counts(id) on delete cascade,
  product_id uuid not null,
  system_quantity numeric(24, 6) not null,
  counted_quantity numeric(24, 6) not null,
  difference numeric(24, 6) not null,
  primary key (count_id, product_id)
);
