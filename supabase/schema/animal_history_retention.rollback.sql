-- Rollback for 20270102182000_animal_history_retention.sql
-- Does not drop the backup table.
-- Restore deleted rows only if needed:
-- insert into public.animal_history select * from private.animal_history_retention_backup_20270102
-- on conflict (id) do nothing;

select cron.unschedule('prune-animal-history');
drop function if exists private.prune_animal_history();
