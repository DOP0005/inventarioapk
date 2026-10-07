alter table devices add column if not exists last_pulled_sequence bigint not null default 0;
alter table inventory_counts add column if not exists start_operation_id uuid;
