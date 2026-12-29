-- Current bale count for a pasture. Set by the true-up on the Pastures screen.
alter table public.pastures add column if not exists total_bales integer;
