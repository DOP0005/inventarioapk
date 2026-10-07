alter table products add column if not exists category varchar(80);
alter table products add column if not exists image_uri varchar(500);
alter table products alter column image_uri type text;
alter table products add column if not exists unit_kind varchar(20) not null default 'unit';
alter table products add column if not exists attributes jsonb not null default '{}'::jsonb;
alter table products add column if not exists units_per_package numeric(24, 6) not null default 1;
alter table products add column if not exists parent_product_id uuid;

alter table products drop constraint if exists products_unit_kind_check;
alter table products add constraint products_unit_kind_check
  check (unit_kind in ('unit', 'weight', 'volume', 'length'));
