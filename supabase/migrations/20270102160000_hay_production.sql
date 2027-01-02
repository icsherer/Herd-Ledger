-- Hay Production: harvests, moves into Hay & Forage inventory, and hay sales.
-- Does not alter existing tables. Apply this before the Hay Production tab can sync for signed-in users.

create table if not exists public.hay_harvests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  field_name text not null,
  harvest_date date not null,
  cutting_number text,
  bales_produced numeric not null check (bales_produced > 0),
  hay_type text not null,
  hay_type_other text,
  bale_type text not null,
  bale_type_other text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.hay_harvest_moves (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  harvest_id uuid not null references public.hay_harvests(id) on delete cascade,
  quantity numeric not null check (quantity > 0),
  pasture_id text,
  lot_id uuid,
  log_id uuid,
  moved_on date not null,
  created_at timestamptz not null default now()
);

create table if not exists public.hay_sales (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  harvest_id uuid not null references public.hay_harvests(id) on delete cascade,
  quantity numeric not null check (quantity > 0),
  buyer_name text not null,
  sale_date date not null,
  price_per_bale numeric,
  total_amount numeric,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists hay_harvests_user_id_idx on public.hay_harvests (user_id);
create index if not exists hay_harvest_moves_user_id_idx on public.hay_harvest_moves (user_id);
create index if not exists hay_harvest_moves_harvest_id_idx on public.hay_harvest_moves (harvest_id);
create index if not exists hay_sales_user_id_idx on public.hay_sales (user_id);
create index if not exists hay_sales_harvest_id_idx on public.hay_sales (harvest_id);

alter table public.hay_harvests enable row level security;
alter table public.hay_harvest_moves enable row level security;
alter table public.hay_sales enable row level security;

create policy "Users manage own hay harvests"
  on public.hay_harvests
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users manage own hay harvest moves"
  on public.hay_harvest_moves
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users manage own hay sales"
  on public.hay_sales
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
