-- Rollback for 20270102181000_account_deletion_fks.sql
-- Restores NO ACTION foreign keys on user_data and offspring.
-- Does not drop the backup table. Restore deleted history rows only if needed:
-- insert into public.animal_history select * from private.animal_history_orphan_backup_20270102;

alter table public.animals drop constraint if exists animals_user_id_fkey;
alter table public.tasks drop constraint if exists tasks_user_id_fkey;
alter table public.gestations drop constraint if exists gestations_user_id_fkey;
alter table public.contacts drop constraint if exists contacts_user_id_fkey;
alter table public.expenses drop constraint if exists expenses_user_id_fkey;
alter table public.feeder_programs drop constraint if exists feeder_programs_user_id_fkey;
alter table public.load_sales drop constraint if exists load_sales_user_id_fkey;
alter table public.notes drop constraint if exists notes_user_id_fkey;
alter table public.pastures drop constraint if exists pastures_user_id_fkey;
alter table public.pasture_feed_logs drop constraint if exists pasture_feed_logs_user_id_fkey;
alter table public.user_settings drop constraint if exists user_settings_user_id_fkey;
alter table public.animal_history drop constraint if exists animal_history_user_id_fkey;

alter table public.user_data drop constraint if exists user_data_user_id_fkey;
alter table public.user_data
  add constraint user_data_user_id_fkey foreign key (user_id) references auth.users(id);

alter table public.offspring drop constraint if exists offspring_user_id_fkey;
alter table public.offspring
  add constraint offspring_user_id_fkey foreign key (user_id) references auth.users(id);
