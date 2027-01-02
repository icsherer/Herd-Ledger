-- Rollback for 20270102183000_relationship_fks_and_hay_rpcs.sql

drop function if exists public.save_hay_harvest_sale(uuid, uuid, numeric, text, date, numeric, numeric);
drop function if exists public.move_hay_harvest_to_inventory(uuid, numeric, text, uuid, uuid, uuid, date, text, numeric, text, text, text);

alter table public.hay_sales drop constraint if exists hay_sales_user_harvest_fkey;
alter table public.hay_sales
  add constraint hay_sales_harvest_id_fkey foreign key (harvest_id) references public.hay_harvests(id) on delete cascade;

alter table public.hay_harvest_moves drop constraint if exists hay_harvest_moves_user_log_fkey;
alter table public.hay_harvest_moves drop constraint if exists hay_harvest_moves_user_lot_fkey;
alter table public.hay_harvest_moves drop constraint if exists hay_harvest_moves_user_harvest_fkey;
alter table public.hay_harvest_moves
  add constraint hay_harvest_moves_harvest_id_fkey foreign key (harvest_id) references public.hay_harvests(id) on delete cascade;

alter table public.hay_inventory_logs drop constraint if exists hay_inventory_logs_user_lot_fkey;
alter table public.hay_inventory_logs
  add constraint hay_inventory_logs_lot_id_fkey foreign key (lot_id) references public.hay_inventory_lots(id) on delete set null;

alter table public.pasture_feed_logs drop constraint if exists pasture_feed_logs_expense_id_fkey;
alter table public.transactions drop constraint if exists transactions_animal_id_fkey;
alter table public.notes drop constraint if exists notes_animal_id_fkey;
alter table public.feeder_programs drop constraint if exists feeder_programs_animal_id_fkey;
alter table public.expenses drop constraint if exists expenses_animal_id_fkey;
alter table public.gestations drop constraint if exists gestations_calf_animal_id_fkey;
alter table public.gestations drop constraint if exists gestations_sire_animal_id_fkey;
alter table public.gestations drop constraint if exists gestations_animal_id_fkey;
alter table public.tasks drop constraint if exists tasks_animal_id_fkey;

alter table public.expenses drop constraint if exists expenses_user_id_id_key;
alter table public.hay_harvests drop constraint if exists hay_harvests_user_id_id_key;
alter table public.hay_inventory_logs drop constraint if exists hay_inventory_logs_user_id_id_key;
alter table public.hay_inventory_lots drop constraint if exists hay_inventory_lots_user_id_id_key;
alter table public.animals drop constraint if exists animals_user_id_id_key;
