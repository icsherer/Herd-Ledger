-- Additive columns for UI fields that were kept in app state but never saved.
-- Nullable, no drops/renames, no data rewrites. Existing RLS policies stay in place
-- because they key off user_id, not these columns.

alter table public.tasks add column if not exists notes text;
alter table public.tasks add column if not exists completed_at timestamptz;
alter table public.tasks add column if not exists source_id text;
alter table public.tasks add column if not exists auto_generated boolean;

alter table public.expenses add column if not exists notes text;
alter table public.expenses add column if not exists pasture_name text;

alter table public.feeder_programs add column if not exists starting_weight numeric;
alter table public.feeder_programs add column if not exists target_weight numeric;
alter table public.feeder_programs add column if not exists cost_per_lb numeric;
alter table public.feeder_programs add column if not exists daily_feed_lbs numeric;
alter table public.feeder_programs add column if not exists additional_expenses numeric;
alter table public.feeder_programs add column if not exists market_price_per_lb numeric;

alter table public.hay_inventory_lots add column if not exists home_grown boolean;
alter table public.hay_inventory_lots add column if not exists cutting_number text;
