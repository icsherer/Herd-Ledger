-- Lock down public.subscriptions and public.get_user_data.
-- Policies, grants, and function security only. No table/column or data changes.

-- 1. subscriptions: drop the open ALL policy that applied to every role.
drop policy if exists "Service role manages subscriptions" on public.subscriptions;

-- Replace the own-row SELECT policy so it applies only to signed-in users.
drop policy if exists "Users can view own subscription" on public.subscriptions;
create policy "Users can view own subscription"
  on public.subscriptions
  as permissive
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- anon gets nothing; authenticated can only SELECT (RLS limits that to their own row).
revoke all on table public.subscriptions from anon;
revoke all on table public.subscriptions from authenticated;
grant select on table public.subscriptions to authenticated;

-- service_role keeps full access (and bypasses RLS).
grant select, insert, update, delete on table public.subscriptions to service_role;

-- 2. get_user_data: only the signed-in owner, or service_role, may read a user's data.
create or replace function public.get_user_data(p_user_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  result jsonb;
  caller_role text;
begin
  caller_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
    ''
  );

  if caller_role is distinct from 'service_role'
     and (auth.uid() is null or p_user_id is distinct from auth.uid()) then
    raise exception 'not authorized'
      using errcode = '42501';
  end if;

  select jsonb_build_object(
    'animals',          (select jsonb_agg(row_to_json(r)) from (select id,user_id,name,tag,species,breed,sex,dob,notes,extra_data,updated_at,deleted_at from animals where user_id = p_user_id and deleted_at is null) r),
    'tasks',            (select jsonb_agg(row_to_json(r)) from (select * from tasks where user_id = p_user_id) r),
    'gestations',       (select jsonb_agg(row_to_json(r)) from (select * from gestations where user_id = p_user_id and (deleted_at is null or deleted_at is not distinct from null)) r),
    'contacts',         (select jsonb_agg(row_to_json(r)) from (select * from contacts where user_id = p_user_id) r),
    'expenses',         (select jsonb_agg(row_to_json(r)) from (select * from expenses where user_id = p_user_id and (deleted_at is null or deleted_at is not distinct from null)) r),
    'feeder_programs',  (select jsonb_agg(row_to_json(r)) from (select * from feeder_programs where user_id = p_user_id) r),
    'load_sales',       (select jsonb_agg(row_to_json(r)) from (select * from load_sales where user_id = p_user_id) r),
    'notes',            (select jsonb_agg(row_to_json(r)) from (select * from notes where user_id = p_user_id and (deleted_at is null or deleted_at is not distinct from null)) r),
    'pastures',         (select jsonb_agg(row_to_json(r)) from (select * from pastures where user_id = p_user_id) r),
    'pasture_feed_logs',(select jsonb_agg(row_to_json(r)) from (select * from pasture_feed_logs where user_id = p_user_id) r),
    'user_settings',    (select row_to_json(r) from (select * from user_settings where user_id = p_user_id) r),
    'offspring',        (select data from user_data where user_id = p_user_id and key = 'offspring')
  ) into result;
  return result;
end;
$function$;

revoke execute on function public.get_user_data(uuid) from public, anon;
grant execute on function public.get_user_data(uuid) to authenticated, service_role;

-- 3. Signup trigger function is not a public RPC. The trigger still fires.
revoke execute on function public.handle_new_user_subscription() from public, anon, authenticated;
