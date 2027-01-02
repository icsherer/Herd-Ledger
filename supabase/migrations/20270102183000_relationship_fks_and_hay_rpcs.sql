-- Relationship foreign keys and atomic hay RPCs.
-- No row deletes. notes.animal_id has 22 orphans, so that FK stays NOT VALID.
-- bill_of_sales.buyer_contact_id is uuid and contacts.id is text, so no FK is added.

alter table public.animals add constraint animals_user_id_id_key unique (user_id, id);
alter table public.hay_inventory_lots add constraint hay_inventory_lots_user_id_id_key unique (user_id, id);
alter table public.hay_inventory_logs add constraint hay_inventory_logs_user_id_id_key unique (user_id, id);
alter table public.hay_harvests add constraint hay_harvests_user_id_id_key unique (user_id, id);
alter table public.expenses add constraint expenses_user_id_id_key unique (user_id, id);

alter table public.tasks
  add constraint tasks_animal_id_fkey foreign key (animal_id) references public.animals(id) on delete set null not valid;
alter table public.gestations
  add constraint gestations_animal_id_fkey foreign key (animal_id) references public.animals(id) on delete set null not valid;
alter table public.gestations
  add constraint gestations_sire_animal_id_fkey foreign key (sire_animal_id) references public.animals(id) on delete set null not valid;
alter table public.gestations
  add constraint gestations_calf_animal_id_fkey foreign key (calf_animal_id) references public.animals(id) on delete set null not valid;
alter table public.expenses
  add constraint expenses_animal_id_fkey foreign key (animal_id) references public.animals(id) on delete set null not valid;
alter table public.feeder_programs
  add constraint feeder_programs_animal_id_fkey foreign key (animal_id) references public.animals(id) on delete set null not valid;
alter table public.notes
  add constraint notes_animal_id_fkey foreign key (animal_id) references public.animals(id) on delete set null not valid;
alter table public.transactions
  add constraint transactions_animal_id_fkey foreign key (animal_id) references public.animals(id) on delete set null not valid;
alter table public.pasture_feed_logs
  add constraint pasture_feed_logs_expense_id_fkey foreign key (expense_id) references public.expenses(id) on delete set null not valid;

alter table public.tasks validate constraint tasks_animal_id_fkey;
alter table public.gestations validate constraint gestations_animal_id_fkey;
alter table public.gestations validate constraint gestations_sire_animal_id_fkey;
alter table public.gestations validate constraint gestations_calf_animal_id_fkey;
alter table public.expenses validate constraint expenses_animal_id_fkey;
alter table public.feeder_programs validate constraint feeder_programs_animal_id_fkey;
-- notes_animal_id_fkey is intentionally left NOT VALID because 22 notes point at missing animals.
alter table public.transactions validate constraint transactions_animal_id_fkey;
alter table public.pasture_feed_logs validate constraint pasture_feed_logs_expense_id_fkey;

alter table public.hay_inventory_logs drop constraint if exists hay_inventory_logs_lot_id_fkey;
alter table public.hay_inventory_logs
  add constraint hay_inventory_logs_user_lot_fkey
  foreign key (user_id, lot_id) references public.hay_inventory_lots(user_id, id)
  on delete set null (lot_id);

alter table public.hay_harvest_moves drop constraint if exists hay_harvest_moves_harvest_id_fkey;
alter table public.hay_harvest_moves
  add constraint hay_harvest_moves_user_harvest_fkey
  foreign key (user_id, harvest_id) references public.hay_harvests(user_id, id)
  on delete cascade;
alter table public.hay_harvest_moves
  add constraint hay_harvest_moves_user_lot_fkey
  foreign key (user_id, lot_id) references public.hay_inventory_lots(user_id, id)
  on delete set null (lot_id);
alter table public.hay_harvest_moves
  add constraint hay_harvest_moves_user_log_fkey
  foreign key (user_id, log_id) references public.hay_inventory_logs(user_id, id)
  on delete set null (log_id);

alter table public.hay_sales drop constraint if exists hay_sales_harvest_id_fkey;
alter table public.hay_sales
  add constraint hay_sales_user_harvest_fkey
  foreign key (user_id, harvest_id) references public.hay_harvests(user_id, id)
  on delete restrict;

create or replace function public.move_hay_harvest_to_inventory(
  p_harvest_id uuid,
  p_quantity numeric,
  p_pasture_id text,
  p_lot_id uuid,
  p_log_id uuid,
  p_move_id uuid,
  p_moved_on date,
  p_bale_type text,
  p_weight_per_bale numeric,
  p_lot_notes text,
  p_log_notes text,
  p_cutting_number text
) returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_harvest public.hay_harvests%rowtype;
  v_moved numeric;
  v_sold numeric;
begin
  if v_user is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'quantity must be positive';
  end if;

  select * into v_harvest
  from public.hay_harvests
  where id = p_harvest_id and user_id = v_user
  for update;
  if not found then
    raise exception 'harvest not found' using errcode = '42501';
  end if;

  select coalesce(sum(quantity), 0) into v_moved from public.hay_harvest_moves where harvest_id = p_harvest_id and user_id = v_user;
  select coalesce(sum(quantity), 0) into v_sold from public.hay_sales where harvest_id = p_harvest_id and user_id = v_user;
  if v_moved + v_sold + p_quantity > v_harvest.bales_produced then
    raise exception 'moved and sold bales cannot exceed bales produced';
  end if;

  insert into public.hay_inventory_lots (
    id, user_id, type, bale_type, quantity, weight_per_bale_lbs, cost_per_bale,
    pasture_id, notes, home_grown, cutting_number
  ) values (
    p_lot_id, v_user, 'Hay', p_bale_type, p_quantity, p_weight_per_bale, 0,
    p_pasture_id, p_lot_notes, true, p_cutting_number
  );

  insert into public.hay_inventory_logs (
    id, user_id, lot_id, action, quantity, date, pasture_id, notes
  ) values (
    p_log_id, v_user, p_lot_id, 'delivery', p_quantity, p_moved_on, p_pasture_id, p_log_notes
  );

  insert into public.hay_harvest_moves (
    id, user_id, harvest_id, quantity, pasture_id, lot_id, log_id, moved_on
  ) values (
    p_move_id, v_user, p_harvest_id, p_quantity, p_pasture_id, p_lot_id, p_log_id, p_moved_on
  );
end;
$$;

create or replace function public.save_hay_harvest_sale(
  p_sale_id uuid,
  p_harvest_id uuid,
  p_quantity numeric,
  p_buyer_name text,
  p_sale_date date,
  p_price_per_bale numeric,
  p_total_amount numeric
) returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_harvest public.hay_harvests%rowtype;
  v_moved numeric;
  v_sold numeric;
  v_existing numeric := 0;
begin
  if v_user is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'quantity must be positive';
  end if;
  if p_buyer_name is null or btrim(p_buyer_name) = '' then
    raise exception 'buyer is required';
  end if;

  select * into v_harvest
  from public.hay_harvests
  where id = p_harvest_id and user_id = v_user
  for update;
  if not found then
    raise exception 'harvest not found' using errcode = '42501';
  end if;

  select coalesce(quantity, 0) into v_existing
  from public.hay_sales
  where id = p_sale_id and user_id = v_user and harvest_id = p_harvest_id;

  select coalesce(sum(quantity), 0) into v_moved from public.hay_harvest_moves where harvest_id = p_harvest_id and user_id = v_user;
  select coalesce(sum(quantity), 0) into v_sold from public.hay_sales where harvest_id = p_harvest_id and user_id = v_user;
  if v_moved + v_sold - coalesce(v_existing, 0) + p_quantity > v_harvest.bales_produced then
    raise exception 'moved and sold bales cannot exceed bales produced';
  end if;

  insert into public.hay_sales (
    id, user_id, harvest_id, quantity, buyer_name, sale_date, price_per_bale, total_amount, updated_at
  ) values (
    p_sale_id, v_user, p_harvest_id, p_quantity, btrim(p_buyer_name), p_sale_date, p_price_per_bale, p_total_amount, now()
  )
  on conflict (id) do update set
    quantity = excluded.quantity,
    buyer_name = excluded.buyer_name,
    sale_date = excluded.sale_date,
    price_per_bale = excluded.price_per_bale,
    total_amount = excluded.total_amount,
    updated_at = now()
  where public.hay_sales.user_id = v_user and public.hay_sales.harvest_id = p_harvest_id;
end;
$$;

revoke all on function public.move_hay_harvest_to_inventory(uuid, numeric, text, uuid, uuid, uuid, date, text, numeric, text, text, text) from public, anon;
revoke all on function public.save_hay_harvest_sale(uuid, uuid, numeric, text, date, numeric, numeric) from public, anon;
grant execute on function public.move_hay_harvest_to_inventory(uuid, numeric, text, uuid, uuid, uuid, date, text, numeric, text, text, text) to authenticated, service_role;
grant execute on function public.save_hay_harvest_sale(uuid, uuid, numeric, text, date, numeric, numeric) to authenticated, service_role;
