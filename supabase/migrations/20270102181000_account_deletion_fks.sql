-- Account deletion foreign keys.
-- DATA DELETION: backs up, then deletes 514 orphan animal_history rows
-- whose user_id is not in auth.users. Other checked tables currently have 0 orphans.
-- Storage files are not deleted by this SQL.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.animal_history_orphan_backup_20270102 (
  like public.animal_history including all excluding identity
);

insert into private.animal_history_orphan_backup_20270102
select h.*
from public.animal_history h
left join auth.users u on u.id = h.user_id
where u.id is null
  and not exists (
    select 1 from private.animal_history_orphan_backup_20270102 b where b.id = h.id
  );

-- DATA DELETION after backup: orphan history rows for deleted users.
delete from public.animal_history h
where not exists (select 1 from auth.users u where u.id = h.user_id);

alter table public.animals
  add constraint animals_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade not valid;
alter table public.tasks
  add constraint tasks_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade not valid;
alter table public.gestations
  add constraint gestations_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade not valid;
alter table public.contacts
  add constraint contacts_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade not valid;
alter table public.expenses
  add constraint expenses_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade not valid;
alter table public.feeder_programs
  add constraint feeder_programs_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade not valid;
alter table public.load_sales
  add constraint load_sales_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade not valid;
alter table public.notes
  add constraint notes_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade not valid;
alter table public.pastures
  add constraint pastures_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade not valid;
alter table public.pasture_feed_logs
  add constraint pasture_feed_logs_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade not valid;
alter table public.user_settings
  add constraint user_settings_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade not valid;
alter table public.animal_history
  add constraint animal_history_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade not valid;

alter table public.animals validate constraint animals_user_id_fkey;
alter table public.tasks validate constraint tasks_user_id_fkey;
alter table public.gestations validate constraint gestations_user_id_fkey;
alter table public.contacts validate constraint contacts_user_id_fkey;
alter table public.expenses validate constraint expenses_user_id_fkey;
alter table public.feeder_programs validate constraint feeder_programs_user_id_fkey;
alter table public.load_sales validate constraint load_sales_user_id_fkey;
alter table public.notes validate constraint notes_user_id_fkey;
alter table public.pastures validate constraint pastures_user_id_fkey;
alter table public.pasture_feed_logs validate constraint pasture_feed_logs_user_id_fkey;
alter table public.user_settings validate constraint user_settings_user_id_fkey;
alter table public.animal_history validate constraint animal_history_user_id_fkey;

alter table public.user_data drop constraint if exists user_data_user_id_fkey;
alter table public.user_data
  add constraint user_data_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade;

alter table public.offspring drop constraint if exists offspring_user_id_fkey;
alter table public.offspring
  add constraint offspring_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade;
