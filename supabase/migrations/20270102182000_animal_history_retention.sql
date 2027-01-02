-- Animal history retention.
-- DATA DELETION: backs up, then deletes history rows older than 90 days,
-- while keeping the latest snapshot for each user and animal.
-- The app does not display animal_history. The previous client cleanup also used 90 days.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.animal_history_retention_backup_20270102 (
  like public.animal_history including all excluding identity
);

insert into private.animal_history_retention_backup_20270102
select h.*
from public.animal_history h
where h.changed_at < now() - interval '90 days'
  and h.id not in (
    select distinct on (user_id, animal_id) id
    from public.animal_history
    order by user_id, animal_id, changed_at desc, id desc
  )
  and not exists (
    select 1 from private.animal_history_retention_backup_20270102 b where b.id = h.id
  );

-- DATA DELETION after backup.
delete from public.animal_history h
where h.changed_at < now() - interval '90 days'
  and h.id not in (
    select distinct on (user_id, animal_id) id
    from public.animal_history
    order by user_id, animal_id, changed_at desc, id desc
  );

create or replace function private.prune_animal_history()
returns integer
language plpgsql
security definer
set search_path = public, private
as $$
declare
  deleted_count integer;
begin
  delete from public.animal_history h
  where h.changed_at < now() - interval '90 days'
    and h.id not in (
      select distinct on (user_id, animal_id) id
      from public.animal_history
      order by user_id, animal_id, changed_at desc, id desc
    );
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

revoke all on function private.prune_animal_history() from public, anon, authenticated;

-- pg_cron is available (1.6.4) but not installed. Enable it, then schedule daily retention.
create extension if not exists pg_cron with schema pg_catalog;

select cron.schedule(
  'prune-animal-history',
  '15 3 * * *',
  $$select private.prune_animal_history()$$
);
