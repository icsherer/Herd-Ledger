-- Database hygiene: grants, indexes, RLS initplans, checks, welcome-email vault hook.
-- Does not delete rows. Apply after creating the Vault secret described in the PR.
-- subscriptions grants and policies are intentionally unchanged.

-- #7 Grants. No app feature reads public tables as anon.
revoke all on all tables in schema public from anon;

revoke truncate, references, trigger on all tables in schema public from authenticated;

grant select, insert, update, delete on table
  public.animal_history,
  public.animals,
  public.bill_of_sales,
  public.contacts,
  public.expenses,
  public.feeder_programs,
  public.gestations,
  public.hay_harvest_moves,
  public.hay_harvests,
  public.hay_inventory_logs,
  public.hay_inventory_lots,
  public.hay_sales,
  public.load_sales,
  public.notes,
  public.offspring,
  public.pasture_feed_logs,
  public.pastures,
  public.tasks,
  public.transactions,
  public.user_data,
  public.user_settings
to authenticated;

-- animal_history is insert/select only in practice; keep delete revoked for authenticated.
revoke delete, update on table public.animal_history from authenticated;
grant select, insert on table public.animal_history to authenticated;

-- subscriptions stays: anon none, authenticated SELECT only.
revoke all on table public.subscriptions from anon;
revoke all on table public.subscriptions from authenticated;
grant select on table public.subscriptions to authenticated;

alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke truncate, references, trigger on tables from authenticated;
alter default privileges for role postgres in schema public grant select, insert, update, delete on tables to authenticated;

-- supabase_admin owns some default privileges. This may require the dashboard SQL role.
do $$
begin
  execute 'alter default privileges for role supabase_admin in schema public revoke all on tables from anon';
  execute 'alter default privileges for role supabase_admin in schema public revoke truncate, references, trigger on tables from authenticated';
  execute 'alter default privileges for role supabase_admin in schema public grant select, insert, update, delete on tables to authenticated';
exception
  when insufficient_privilege then
    raise notice 'supabase_admin default privileges were not changed; run those three ALTER DEFAULT PRIVILEGES statements as supabase_admin';
end $$;

-- get_user_data stays executable by authenticated and service_role only.
revoke execute on function public.get_user_data(uuid) from public, anon;
grant execute on function public.get_user_data(uuid) to authenticated, service_role;

-- #8 Indexes
create index if not exists bill_of_sales_user_id_idx on public.bill_of_sales (user_id);
create index if not exists hay_inventory_logs_user_id_idx on public.hay_inventory_logs (user_id);
create index if not exists hay_inventory_lots_user_id_idx on public.hay_inventory_lots (user_id);
create index if not exists offspring_user_id_idx on public.offspring (user_id);
create index if not exists hay_inventory_logs_lot_id_idx on public.hay_inventory_logs (lot_id);

-- #8 Rewrite the 19 policies that call auth.uid() directly. Same logic, initplan form.
drop policy if exists "Users insert own history" on public.animal_history;
create policy "Users insert own history" on public.animal_history for insert
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users see own history" on public.animal_history;
create policy "Users see own history" on public.animal_history for select
  using ((select auth.uid()) = user_id);

drop policy if exists "animals_user_policy" on public.animals;
create policy "animals_user_policy" on public.animals for all
  using ((select auth.uid()) = user_id);

drop policy if exists "Users manage own BOSs" on public.bill_of_sales;
create policy "Users manage own BOSs" on public.bill_of_sales for all
  using ((select auth.uid()) = user_id);

drop policy if exists "contacts_user_policy" on public.contacts;
create policy "contacts_user_policy" on public.contacts for all
  using ((select auth.uid()) = user_id);

drop policy if exists "expenses_user_policy" on public.expenses;
create policy "expenses_user_policy" on public.expenses for all
  using ((select auth.uid()) = user_id);

drop policy if exists "feeder_programs_user_policy" on public.feeder_programs;
create policy "feeder_programs_user_policy" on public.feeder_programs for all
  using ((select auth.uid()) = user_id);

drop policy if exists "gestations_user_policy" on public.gestations;
create policy "gestations_user_policy" on public.gestations for all
  using ((select auth.uid()) = user_id);

drop policy if exists "Users manage own hay logs" on public.hay_inventory_logs;
create policy "Users manage own hay logs" on public.hay_inventory_logs for all
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage own hay lots" on public.hay_inventory_lots;
create policy "Users manage own hay lots" on public.hay_inventory_lots for all
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "load_sales_user_policy" on public.load_sales;
create policy "load_sales_user_policy" on public.load_sales for all
  using ((select auth.uid()) = user_id);

drop policy if exists "notes_user_policy" on public.notes;
create policy "notes_user_policy" on public.notes for all
  using ((select auth.uid()) = user_id);

drop policy if exists "Users own their offspring" on public.offspring;
create policy "Users own their offspring" on public.offspring for all
  using ((select auth.uid()) = user_id);

drop policy if exists "pasture_feed_logs_user_policy" on public.pasture_feed_logs;
create policy "pasture_feed_logs_user_policy" on public.pasture_feed_logs for all
  using ((select auth.uid()) = user_id);

drop policy if exists "pastures_user_policy" on public.pastures;
create policy "pastures_user_policy" on public.pastures for all
  using ((select auth.uid()) = user_id);

drop policy if exists "tasks_user_policy" on public.tasks;
create policy "tasks_user_policy" on public.tasks for all
  using ((select auth.uid()) = user_id);

drop policy if exists "Users manage own transactions" on public.transactions;
create policy "Users manage own transactions" on public.transactions for all
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users own their data" on public.user_data;
create policy "Users own their data" on public.user_data for all
  using ((select auth.uid()) = user_id);

drop policy if exists "user_settings_user_policy" on public.user_settings;
create policy "user_settings_user_policy" on public.user_settings for all
  using ((select auth.uid()) = user_id);

-- #9 Constraints. Live rows were checked: bill_of_sales is empty, hay amounts are non-negative,
-- and hay_inventory_logs.action is only delivery, usage, or adjustment. Usage quantity 0 is allowed.
alter table public.bill_of_sales alter column user_id set not null;

alter table public.hay_inventory_lots
  add constraint hay_inventory_lots_quantity_nonnegative check (quantity >= 0),
  add constraint hay_inventory_lots_weight_nonnegative check (weight_per_bale_lbs >= 0),
  add constraint hay_inventory_lots_cost_nonnegative check (cost_per_bale >= 0);

alter table public.hay_sales
  add constraint hay_sales_price_nonnegative check (price_per_bale is null or price_per_bale >= 0),
  add constraint hay_sales_total_nonnegative check (total_amount is null or total_amount >= 0);

alter table public.hay_inventory_logs
  add constraint hay_inventory_logs_action_allowed check (action in ('delivery', 'usage', 'adjustment')),
  add constraint hay_inventory_logs_quantity_nonnegative check (quantity >= 0);

-- #4 Welcome email trigger. The service-role key is read from Vault, never stored in the trigger.
create or replace function public.send_welcome_email_hook()
returns trigger
language plpgsql
security definer
set search_path = public, vault, net, supabase_functions
as $$
declare
  secret text;
  request_id bigint;
  payload jsonb;
begin
  select decrypted_secret into secret
  from vault.decrypted_secrets
  where name = 'welcome_email_service_role_key'
  limit 1;

  if secret is null or secret = '' then
    raise exception 'Vault secret welcome_email_service_role_key is missing';
  end if;

  payload := jsonb_build_object(
    'old_record', old,
    'record', new,
    'type', tg_op,
    'table', tg_table_name,
    'schema', tg_table_schema
  );

  select net.http_post(
    url := 'https://ugjtrdnqrlanrenhsddf.supabase.co/functions/v1/send-welcome-email',
    body := payload,
    params := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || secret
    ),
    timeout_milliseconds := 5000
  ) into request_id;

  insert into supabase_functions.hooks (hook_table_id, hook_name, request_id)
  values (tg_relid, tg_name, request_id);

  return new;
end;
$$;

revoke all on function public.send_welcome_email_hook() from public, anon, authenticated;

drop trigger if exists "send-welcome-email" on auth.users;
create trigger "send-welcome-email"
  after insert on auth.users
  for each row
  execute function public.send_welcome_email_hook();
