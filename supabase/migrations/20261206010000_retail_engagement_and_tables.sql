-- Additive, idempotent migration for retail engagement (loyalty, gift cards, automatic promos)
-- and dining tables, scoped to active business memberships.

create table if not exists public.loyalty_programs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null unique references public.businesses(id) on delete cascade,
  enabled boolean not null default true,
  earn_peso_per_point numeric(10, 2) not null default 10 check (earn_peso_per_point > 0),
  redeem_peso_per_point numeric(10, 2) not null default 1 check (redeem_peso_per_point > 0),
  reward_threshold integer not null default 300 check (reward_threshold > 0),
  reward_description text not null default 'Free drink or reward voucher',
  updated_at timestamptz not null default now()
);

create table if not exists public.loyalty_ledger (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  customer_name text not null default '',
  sale_id uuid references public.sales(id) on delete set null,
  points integer not null,
  note text not null default '',
  created_by uuid,
  created_at timestamptz not null default now()
);

create index if not exists idx_loyalty_ledger_biz_customer
  on public.loyalty_ledger (business_id, customer_id, created_at desc);

create table if not exists public.gift_cards (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  code text not null,
  recipient_name text,
  initial_balance numeric(14, 2) not null check (initial_balance > 0),
  remaining_balance numeric(14, 2) not null check (remaining_balance >= 0),
  payment_method text not null default 'Cash',
  status text not null default 'active' check (status in ('active', 'used', 'void')),
  issued_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, code)
);

create index if not exists idx_gift_cards_biz_status
  on public.gift_cards (business_id, status, created_at desc);

create table if not exists public.gift_card_redemptions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  gift_card_id uuid not null references public.gift_cards(id) on delete cascade,
  sale_id uuid references public.sales(id) on delete set null,
  amount numeric(14, 2) not null check (amount > 0),
  redeemed_by uuid,
  created_at timestamptz not null default now()
);

create index if not exists idx_gift_card_redemptions_card
  on public.gift_card_redemptions (gift_card_id, created_at desc);

create table if not exists public.shop_promotions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  promo_type text not null check (promo_type in ('percent', 'amount', 'bxgy')),
  value numeric(14, 2) not null default 0 check (value >= 0),
  scope text not null default 'all',
  scope_label text not null default 'All items',
  schedule text not null default 'every_day',
  time_window text,
  active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_shop_promotions_biz_active
  on public.shop_promotions (business_id, active, created_at desc);

create table if not exists public.dining_tables (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  table_number text not null,
  seats integer not null default 4 check (seats > 0),
  status text not null default 'Free' check (status in ('Free', 'Busy', 'Bill asked')),
  kitchen_note text,
  sent_to_kitchen boolean not null default false,
  items jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists idx_dining_tables_biz
  on public.dining_tables (business_id, table_number);

alter table public.loyalty_programs enable row level security;
alter table public.loyalty_ledger enable row level security;
alter table public.gift_cards enable row level security;
alter table public.gift_card_redemptions enable row level security;
alter table public.shop_promotions enable row level security;
alter table public.dining_tables enable row level security;

drop policy if exists "Business members manage loyalty_programs" on public.loyalty_programs;
create policy "Business members manage loyalty_programs"
  on public.loyalty_programs
  for all
  to authenticated
  using (
    exists (
      select 1 from public.user_businesses ub
      where ub.business_id = loyalty_programs.business_id
        and ub.user_id = auth.uid()
        and ub.status = 'active'
    )
  )
  with check (
    exists (
      select 1 from public.user_businesses ub
      where ub.business_id = loyalty_programs.business_id
        and ub.user_id = auth.uid()
        and ub.status = 'active'
    )
  );

drop policy if exists "Business members manage loyalty_ledger" on public.loyalty_ledger;
create policy "Business members manage loyalty_ledger"
  on public.loyalty_ledger
  for all
  to authenticated
  using (
    exists (
      select 1 from public.user_businesses ub
      where ub.business_id = loyalty_ledger.business_id
        and ub.user_id = auth.uid()
        and ub.status = 'active'
    )
  )
  with check (
    exists (
      select 1 from public.user_businesses ub
      where ub.business_id = loyalty_ledger.business_id
        and ub.user_id = auth.uid()
        and ub.status = 'active'
    )
  );

drop policy if exists "Business members manage gift_cards" on public.gift_cards;
create policy "Business members manage gift_cards"
  on public.gift_cards
  for all
  to authenticated
  using (
    exists (
      select 1 from public.user_businesses ub
      where ub.business_id = gift_cards.business_id
        and ub.user_id = auth.uid()
        and ub.status = 'active'
    )
  )
  with check (
    exists (
      select 1 from public.user_businesses ub
      where ub.business_id = gift_cards.business_id
        and ub.user_id = auth.uid()
        and ub.status = 'active'
    )
  );

drop policy if exists "Business members manage gift_card_redemptions" on public.gift_card_redemptions;
create policy "Business members manage gift_card_redemptions"
  on public.gift_card_redemptions
  for all
  to authenticated
  using (
    exists (
      select 1 from public.user_businesses ub
      where ub.business_id = gift_card_redemptions.business_id
        and ub.user_id = auth.uid()
        and ub.status = 'active'
    )
  )
  with check (
    exists (
      select 1 from public.user_businesses ub
      where ub.business_id = gift_card_redemptions.business_id
        and ub.user_id = auth.uid()
        and ub.status = 'active'
    )
  );

drop policy if exists "Business members manage shop_promotions" on public.shop_promotions;
create policy "Business members manage shop_promotions"
  on public.shop_promotions
  for all
  to authenticated
  using (
    exists (
      select 1 from public.user_businesses ub
      where ub.business_id = shop_promotions.business_id
        and ub.user_id = auth.uid()
        and ub.status = 'active'
    )
  )
  with check (
    exists (
      select 1 from public.user_businesses ub
      where ub.business_id = shop_promotions.business_id
        and ub.user_id = auth.uid()
        and ub.status = 'active'
    )
  );

drop policy if exists "Business members manage dining_tables" on public.dining_tables;
create policy "Business members manage dining_tables"
  on public.dining_tables
  for all
  to authenticated
  using (
    exists (
      select 1 from public.user_businesses ub
      where ub.business_id = dining_tables.business_id
        and ub.user_id = auth.uid()
        and ub.status = 'active'
    )
  )
  with check (
    exists (
      select 1 from public.user_businesses ub
      where ub.business_id = dining_tables.business_id
        and ub.user_id = auth.uid()
        and ub.status = 'active'
    )
  );
