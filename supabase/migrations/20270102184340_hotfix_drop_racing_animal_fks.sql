-- Records the live hotfix already applied as version 20270102184340.
-- These foreign keys, added in relationship_fks_and_hay_rpcs, rejected real saves
-- because the app writes notes, calves, tasks, and expenses before the related
-- animal or expense row exists. Hay composite foreign keys are unchanged.
-- Do not re-add these constraints until the client saves the parent row first.

alter table public.expenses drop constraint if exists expenses_animal_id_fkey;
alter table public.feeder_programs drop constraint if exists feeder_programs_animal_id_fkey;
alter table public.gestations drop constraint if exists gestations_animal_id_fkey;
alter table public.gestations drop constraint if exists gestations_calf_animal_id_fkey;
alter table public.gestations drop constraint if exists gestations_sire_animal_id_fkey;
alter table public.notes drop constraint if exists notes_animal_id_fkey;
alter table public.pasture_feed_logs drop constraint if exists pasture_feed_logs_expense_id_fkey;
alter table public.tasks drop constraint if exists tasks_animal_id_fkey;
alter table public.transactions drop constraint if exists transactions_animal_id_fkey;
