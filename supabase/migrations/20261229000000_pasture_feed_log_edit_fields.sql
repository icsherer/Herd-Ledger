-- Fields the feed form and Mark Empty already keep in memory.
-- Without these columns, edits to notes and days lasted disappear on reload.
alter table public.pasture_feed_logs add column if not exists notes text;
alter table public.pasture_feed_logs add column if not exists days_lasted integer;
alter table public.pasture_feed_logs add column if not exists empty_date date;
