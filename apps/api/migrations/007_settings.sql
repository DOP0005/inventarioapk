alter table businesses add column if not exists exchange_rate_cup_per_usd numeric(18,6) not null default 350 check(exchange_rate_cup_per_usd>0);
