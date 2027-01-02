-- Rollback for 20270102180000_database_hygiene.sql
-- Restores previous grants, policies, and the previous welcome-email trigger shape.
-- The previous trigger arguments contained a service-role key. Recreate that trigger
-- only from the dashboard or a secret you paste yourself. This file does not contain the key.

drop trigger if exists "send-welcome-email" on auth.users;
drop function if exists public.send_welcome_email_hook();
-- Recreate the previous trigger from the dashboard webhook UI, or with the current key:
-- create trigger "send-welcome-email" after insert on auth.users
-- for each row execute function supabase_functions.http_request(
--   'https://ugjtrdnqrlanrenhsddf.supabase.co/functions/v1/send-welcome-email',
--   'POST',
--   '{"Content-type":"application/json","Authorization":"Bearer <service-role-key>"}',
--   '{}',
--   '5000'
-- );

alter table public.hay_inventory_logs drop constraint if exists hay_inventory_logs_quantity_nonnegative;
alter table public.hay_inventory_logs drop constraint if exists hay_inventory_logs_action_allowed;
alter table public.hay_sales drop constraint if exists hay_sales_total_nonnegative;
alter table public.hay_sales drop constraint if exists hay_sales_price_nonnegative;
alter table public.hay_inventory_lots drop constraint if exists hay_inventory_lots_cost_nonnegative;
alter table public.hay_inventory_lots drop constraint if exists hay_inventory_lots_weight_nonnegative;
alter table public.hay_inventory_lots drop constraint if exists hay_inventory_lots_quantity_nonnegative;
alter table public.bill_of_sales alter column user_id drop not null;

drop policy if exists "Users insert own history" on public.animal_history;
create policy "Users insert own history" on public.animal_history for insert with check (auth.uid() = user_id);
drop policy if exists "Users see own history" on public.animal_history;
create policy "Users see own history" on public.animal_history for select using (auth.uid() = user_id);
drop policy if exists "animals_user_policy" on public.animals;
create policy "animals_user_policy" on public.animals for all using (auth.uid() = user_id);
drop policy if exists "Users manage own BOSs" on public.bill_of_sales;
create policy "Users manage own BOSs" on public.bill_of_sales for all using (auth.uid() = user_id);
drop policy if exists "contacts_user_policy" on public.contacts;
create policy "contacts_user_policy" on public.contacts for all using (auth.uid() = user_id);
drop policy if exists "expenses_user_policy" on public.expenses;
create policy "expenses_user_policy" on public.expenses for all using (auth.uid() = user_id);
drop policy if exists "feeder_programs_user_policy" on public.feeder_programs;
create policy "feeder_programs_user_policy" on public.feeder_programs for all using (auth.uid() = user_id);
drop policy if exists "gestations_user_policy" on public.gestations;
create policy "gestations_user_policy" on public.gestations for all using (auth.uid() = user_id);
drop policy if exists "Users manage own hay logs" on public.hay_inventory_logs;
create policy "Users manage own hay logs" on public.hay_inventory_logs for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users manage own hay lots" on public.hay_inventory_lots;
create policy "Users manage own hay lots" on public.hay_inventory_lots for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "load_sales_user_policy" on public.load_sales;
create policy "load_sales_user_policy" on public.load_sales for all using (auth.uid() = user_id);
drop policy if exists "notes_user_policy" on public.notes;
create policy "notes_user_policy" on public.notes for all using (auth.uid() = user_id);
drop policy if exists "Users own their offspring" on public.offspring;
create policy "Users own their offspring" on public.offspring for all using (auth.uid() = user_id);
drop policy if exists "pasture_feed_logs_user_policy" on public.pasture_feed_logs;
create policy "pasture_feed_logs_user_policy" on public.pasture_feed_logs for all using (auth.uid() = user_id);
drop policy if exists "pastures_user_policy" on public.pastures;
create policy "pastures_user_policy" on public.pastures for all using (auth.uid() = user_id);
drop policy if exists "tasks_user_policy" on public.tasks;
create policy "tasks_user_policy" on public.tasks for all using (auth.uid() = user_id);
drop policy if exists "Users manage own transactions" on public.transactions;
create policy "Users manage own transactions" on public.transactions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users own their data" on public.user_data;
create policy "Users own their data" on public.user_data for all using (auth.uid() = user_id);
drop policy if exists "user_settings_user_policy" on public.user_settings;
create policy "user_settings_user_policy" on public.user_settings for all using (auth.uid() = user_id);

drop index if exists public.hay_inventory_logs_lot_id_idx;
drop index if exists public.offspring_user_id_idx;
drop index if exists public.hay_inventory_lots_user_id_idx;
drop index if exists public.hay_inventory_logs_user_id_idx;
drop index if exists public.bill_of_sales_user_id_idx;

grant all on all tables in schema public to anon, authenticated;
revoke all on table public.subscriptions from anon;
revoke all on table public.subscriptions from authenticated;
grant select on table public.subscriptions to authenticated;

alter default privileges for role postgres in schema public grant all on tables to anon, authenticated;
