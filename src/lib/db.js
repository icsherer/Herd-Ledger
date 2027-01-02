// src/lib/db.js
import { supabase } from '../supabase';
import { DEFAULT_SETTINGS, DEFAULT_TAB_VISIBILITY } from './constants';
import { expenseVendorPayee, mergeLegacyExpenseVendors } from './expenseVendor.js';
import { maxUpdatedAt } from './animalSaveStale.js';
import { commitFarmSave, newestFarmUpdatedAt } from './farmSync.js';

export { maxUpdatedAt };

// ── LOAD ──────────────────────────────────────────────────────────────────────

export async function loadAllData(userId) {
  const { data, error } = await supabase.rpc('get_user_data', { p_user_id: userId });
  
  if (error) {
    console.error('[DB] RPC failed, falling back to parallel queries:', error);
    return loadAllDataFallback(userId);
  }

  const animalsRows       = data?.animals || [];
  const tasksRows         = data?.tasks || [];
  const gestRows          = data?.gestations || [];
  const contactRows       = data?.contacts || [];
  const expenseRows       = data?.expenses || [];
  const feederRows        = data?.feeder_programs || [];
  const salesRows         = data?.load_sales || [];
  const notesRows         = data?.notes || [];
  const pastureRows       = data?.pastures || [];
  const feedLogRows       = data?.pasture_feed_logs || [];
  const settingsRow       = data?.user_settings;
  const offspringRawData  = data?.offspring;

  return withRecoveredExpenseVendors(userId, {
    ...buildResult({
      animalsRows, tasksRows, gestRows, contactRows, expenseRows,
      feederRows, salesRows, notesRows, pastureRows, feedLogRows,
      settingsRow, offspringRawData,
    }),
    animalsUpdatedAt: maxUpdatedAt(animalsRows),
    farmUpdatedAt: newestFarmUpdatedAt([animalsRows, pastureRows, notesRows, gestRows, feedLogRows]),
  });
}

async function loadAllDataFallback(userId) {
  const results = await Promise.all([
    supabase.from('animals').select('id,user_id,name,tag,species,breed,sex,dob,notes,extra_data,updated_at,deleted_at').eq('user_id', userId).is('deleted_at', null),
    supabase.from('tasks').select('*').eq('user_id', userId),
    supabase.from('gestations').select('id,user_id,animal_id,sire,notes,status,due_date,breeding_date,gestation_days,delivered_at,created_at_src,due_date_start,due_date_end,breeding_date_end,running_with_bull,sire_animal_id,calf_notes,calf_stillborn,calf_recorded_at,calf_birth_weight,calf_offspring_count,calf_sex,calf_tag,calf_name,calf_animal_id,updated_at,deleted_at').eq('user_id', userId).is('deleted_at', null),
    supabase.from('contacts').select('*').eq('user_id', userId),
    supabase.from('expenses').select('id,user_id,date,amount,animal_id,category,description,vendor_payee,notes,pasture_name,updated_at,deleted_at').eq('user_id', userId).is('deleted_at', null),
    supabase.from('feeder_programs').select('*').eq('user_id', userId),
    supabase.from('load_sales').select('*').eq('user_id', userId),
    supabase.from('notes').select('id,user_id,title,body,date,animal_id,movement_id,updated_at,deleted_at').eq('user_id', userId).is('deleted_at', null),
    supabase.from('pastures').select('*').eq('user_id', userId),
    supabase.from('pasture_feed_logs').select('*').eq('user_id', userId),
    supabase.from('user_settings').select('*').eq('user_id', userId).maybeSingle(),
    supabase.from('user_data').select('data').eq('user_id', userId).eq('key', 'offspring').maybeSingle(),
  ]);
  const labels = [
    'animals', 'tasks', 'gestations', 'contacts', 'expenses', 'feeder_programs',
    'load_sales', 'notes', 'pastures', 'pasture_feed_logs', 'user_settings', 'offspring',
  ];
  const failed = results
    .map((r, i) => (r.error ? `${labels[i]}: ${r.error.message || r.error}` : null))
    .filter(Boolean);
  if (failed.length > 0) {
    throw new Error(`Failed to load farm data (${failed.join('; ')})`);
  }
  const [
    { data: animalsRows },
    { data: tasksRows },
    { data: gestRows },
    { data: contactRows },
    { data: expenseRows },
    { data: feederRows },
    { data: salesRows },
    { data: notesRows },
    { data: pastureRows },
    { data: feedLogRows },
    { data: settingsRow },
    { data: offspringRaw },
  ] = results;
  return withRecoveredExpenseVendors(userId, {
    ...buildResult({
      animalsRows, tasksRows, gestRows, contactRows, expenseRows,
      feederRows, salesRows, notesRows, pastureRows, feedLogRows,
      settingsRow, offspringRawData: offspringRaw?.data,
    }),
    animalsUpdatedAt: maxUpdatedAt(animalsRows),
    farmUpdatedAt: newestFarmUpdatedAt([animalsRows, pastureRows, notesRows, gestRows, feedLogRows]),
  });
}

async function withRecoveredExpenseVendors(userId, result) {
  try {
    const { data, error } = await supabase
      .from('user_data')
      .select('data')
      .eq('user_id', userId)
      .eq('key', 'expenses')
      .maybeSingle();
    if (error || !Array.isArray(data?.data)) return result;
    return { ...result, expenses: mergeLegacyExpenseVendors(result.expenses, data.data) };
  } catch (err) {
    console.error('[DB] legacy expense vendor recovery failed:', err);
    return result;
  }
}

function sanitizeAnimals(animals) {
  return animals.map(a => {
    const isArchived = (a.sale && a.sale.dateSold) || a.deceased || a.butchered || a.transfer;
    let out = { ...a };

    // Rule 3: remove empty sale objects (sale exists but no dateSold)
    if (out.sale && !out.sale.dateSold) {
      out.sale = undefined;
    }

    if (isArchived) {
      // Rule 1: clear current pasture on archived animals
      if (Array.isArray(out.movements) && out.movements.length > 0 && out.movements[0].pastureName) {
        out.movements = [{ ...out.movements[0], pastureName: '' }, ...out.movements.slice(1)];
      }

      // Rule 2: clear bull exposure on archived animals
      if (out.bullExposure !== undefined) {
        out.bullExposure = undefined;
      }
    }

    return out;
  });
}

function buildResult({ animalsRows, tasksRows, gestRows, contactRows, expenseRows,
  feederRows, salesRows, notesRows, pastureRows, feedLogRows, settingsRow, offspringRawData }) {

  const animals = sanitizeAnimals((animalsRows || [])
    .filter(r => !r.deleted_at)
    .map(r => ({
      ...(r.extra_data || {}),
      id: r.id, name: r.name, tag: r.tag, species: r.species,
      breed: r.breed, sex: r.sex, dob: r.dob, notes: r.notes,
    })));

  const tasks = (tasksRows || []).map(r => ({
    id: r.id, name: r.name, dueDate: r.due_date, dueTime: r.due_time,
    animalId: r.animal_id, category: r.category, priority: r.priority,
    recurring: r.recurring, pastureName: r.pasture_name, completed: r.completed,
    notes: r.notes || undefined,
    completedAt: r.completed_at || undefined,
    sourceId: r.source_id || undefined,
    autoGenerated: r.auto_generated || undefined,
  }));

  const gestations = (gestRows || []).filter(r => !r.deleted_at).map(r => {
    const g = {
      id: r.id, animalId: r.animal_id, sire: r.sire, notes: r.notes,
      status: r.status, dueDate: r.due_date, breedingDate: r.breeding_date,
      gestationDays: r.gestation_days != null ? Number(r.gestation_days) : undefined,
      deliveredAt: r.delivered_at,
      createdAt: r.created_at_src,
      dueDateStart: r.due_date_start || null,
      dueDateEnd: r.due_date_end || null,
      breedingDateEnd: r.breeding_date_end || null,
      runningWithBull: r.running_with_bull || false,
      sireAnimalId: r.sire_animal_id || null,
    };
    const hasCalf = r.calf_notes != null || r.calf_stillborn != null ||
                    r.calf_birth_weight != null || r.calf_animal_id != null ||
                    r.calf_sex != null;
    if (hasCalf) {
      g.calf = {
        notes: r.calf_notes, stillborn: r.calf_stillborn,
        recordedAt: r.calf_recorded_at,
        birthWeight: r.calf_birth_weight != null ? Number(r.calf_birth_weight) : undefined,
        offspringCount: r.calf_offspring_count, sex: r.calf_sex,
        tag: r.calf_tag, name: r.calf_name, animalId: r.calf_animal_id,
      };
    }
    return g;
  });

  const contacts = (contactRows || []).map(r => ({
    id: r.id, name: r.name, email: r.email, phone: r.phone,
    ranchCompany: r.ranch_company, notes: r.notes,
  }));

  const expenses = (expenseRows || []).filter(r => !r.deleted_at).map(r => ({
    id: r.id, date: r.date, amount: r.amount != null ? Number(r.amount) : undefined,
    animalId: r.animal_id, category: r.category, description: r.description,
    vendorPayee: expenseVendorPayee(r) || undefined,
    notes: r.notes || undefined,
    pastureName: r.pasture_name || undefined,
  }));

  const feederPrograms = (feederRows || []).map(r => ({
    id: r.id, penName: r.pen_name, animalId: r.animal_id, feedType: r.feed_type,
    startDate: r.start_date,
    adg: r.adg != null ? Number(r.adg) : undefined,
    feedConversionRatio: r.feed_conversion_ratio != null ? Number(r.feed_conversion_ratio) : undefined,
    startingWeight: r.starting_weight != null ? Number(r.starting_weight) : undefined,
    targetWeight: r.target_weight != null ? Number(r.target_weight) : undefined,
    costPerLb: r.cost_per_lb != null ? Number(r.cost_per_lb) : undefined,
    dailyFeedLbs: r.daily_feed_lbs != null ? Number(r.daily_feed_lbs) : undefined,
    additionalExpenses: r.additional_expenses != null ? Number(r.additional_expenses) : undefined,
    marketPricePerLb: r.market_price_per_lb != null ? Number(r.market_price_per_lb) : undefined,
  }));

  const loadSales = (salesRows || []).map(r => ({
    id: r.id, date: r.date, species: r.species, buyerName: r.buyer_name,
    headCount: r.head_count != null ? Number(r.head_count) : undefined,
    priceType: r.price_type,
    type: r.price_type === "flat" ? "flat" : undefined,
    totalAmount: r.total_amount != null ? Number(r.total_amount) : undefined,
    animalIds: r.animal_ids ?? [],
    averageWeight: r.average_weight != null ? Number(r.average_weight) : null,
    priceValue: r.price_value != null ? Number(r.price_value) : null,
    notes: r.notes ?? null,
  }));

  const notes = (notesRows || []).filter(r => !r.deleted_at).map(r => ({
    id: r.id, title: r.title, body: r.body, date: r.date,
    animalId: r.animal_id, movementId: r.movement_id,
  }));

  const pastures = (pastureRows || []).map(r => r.name);
  const pastureBaleCounts = {};
  for (const r of (pastureRows || [])) {
    if (!r?.name || r.total_bales == null || r.total_bales === "") continue;
    const n = Number(r.total_bales);
    if (Number.isFinite(n)) pastureBaleCounts[r.name] = n;
  }

  const pastureFeedLogs = {};
  for (const r of (feedLogRows || [])) {
    if (!pastureFeedLogs[r.pasture_name]) pastureFeedLogs[r.pasture_name] = [];
    pastureFeedLogs[r.pasture_name].push({
      id: r.id,
      cost: r.cost != null ? Number(r.cost) : undefined,
      date: r.date, feedType: r.feed_type,
      quantity: r.quantity != null ? Number(r.quantity) : undefined,
      expenseId: r.expense_id,
      notes: r.notes || undefined,
      daysLasted: r.days_lasted != null ? Number(r.days_lasted) : undefined,
      emptyDate: r.empty_date || undefined,
    });
  }

  const settings = settingsRow ? {
    ...DEFAULT_SETTINGS,
    farmName: settingsRow.farm_name ?? '',
    ownerName: settingsRow.owner_name ?? '',
    defaultSpecies: settingsRow.default_species ?? 'Cattle',
    tabVisibility: settingsRow.tab_visibility ?? { ...DEFAULT_TAB_VISIBILITY },
    farmLogo: settingsRow.farm_logo ?? null,
    animalsViewMode: settingsRow.animals_view_mode ?? 'tile',
    vaccinationProtocols: settingsRow.vaccination_protocols ?? [],
  } : { ...DEFAULT_SETTINGS };

  const offspring = offspringRawData && typeof offspringRawData === 'object'
    ? offspringRawData : {};

  return {
    animals, tasks, gestations, contacts, expenses, feederPrograms,
    loadSales, notes, pastures, pastureBaleCounts, pastureFeedLogs, settings, offspring,
  };
}


// ── SAVE HELPERS ──────────────────────────────────────────────────────────────

async function syncRows(table, userId, rows, idField = 'id', softDelete = false) {
  // Empty state is a real save (user deleted the last record of this type).
  // Skip upserts, but still delete/soft-delete DB rows that are no longer in state.
  // Safe only because a failed load never enables persist (see loadAllData).
  if (rows.length > 0) {
    // Chunk upserts to avoid statement timeouts on large tables
    const CHUNK = 50;
    for (let i = 0; i < rows.length; i += CHUNK) {
      const chunk = rows.slice(i, i + CHUNK);
      const { error } = await supabase.from(table).upsert(chunk, { onConflict: idField });
      if (error) {
        console.error(`[DB] ${table} upsert error:`, error);
        throw error;
      }
    }
  }

  // Soft-delete or hard-delete rows no longer in current state
  let existingQuery = supabase.from(table).select(idField).eq('user_id', userId);
  if (softDelete) existingQuery = existingQuery.is('deleted_at', null);
  const { data: existing, error: existingErr } = await existingQuery;
  if (existingErr) {
    console.error(`[DB] ${table} list error:`, existingErr);
    throw existingErr;
  }
  const currentIds = new Set(rows.map(r => r[idField]));
  const toDelete = (existing || []).map(r => r[idField]).filter(id => !currentIds.has(id));
  if (toDelete.length > 0) {
    if (softDelete) {
      const { error: delErr } = await supabase
        .from(table).update({ deleted_at: new Date().toISOString() })
        .eq('user_id', userId).in(idField, toDelete);
      if (delErr) {
        console.error(`[DB] ${table} soft-delete error:`, delErr);
        throw delErr;
      }
    } else {
      const { error: delErr } = await supabase
        .from(table).delete().eq('user_id', userId).in(idField, toDelete);
      if (delErr) {
        console.error(`[DB] ${table} delete error:`, delErr);
        throw delErr;
      }
    }
  }
}

async function newestTableUpdatedAt(table, userId, liveOnly = false) {
  let query = supabase
    .from(table)
    .select('updated_at')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
    .limit(1);
  if (liveOnly) query = query.is('deleted_at', null);
  const { data, error } = await query.maybeSingle();
  if (error) {
    console.error(`[DB] ${table} stale check error:`, error);
    throw error;
  }
  return data;
}

export async function readFarmWatermark(userId) {
  return fetchFarmUpdatedAt(userId);
}

export async function fetchFarmUpdatedAt(userId) {
  const [animals, pastures, notes, gestations, feedLogs, offspring] = await Promise.all([
    newestTableUpdatedAt('animals', userId, true),
    newestTableUpdatedAt('pastures', userId),
    newestTableUpdatedAt('notes', userId, true),
    newestTableUpdatedAt('gestations', userId, true),
    newestTableUpdatedAt('pasture_feed_logs', userId),
    supabase.from('user_data').select('updated_at').eq('user_id', userId).eq('key', 'offspring').maybeSingle(),
  ]);
  if (offspring.error) {
    console.error('[DB] offspring stale check error:', offspring.error);
    throw offspring.error;
  }
  return newestFarmUpdatedAt([[animals, pastures, notes, gestations, feedLogs, offspring.data]]);
}

async function assertFarmNotStale(userId, { onStaleData, lastLoadedAt } = {}) {
  if (onStaleData == null || lastLoadedAt == null) return false;
  const newest = await readFarmWatermark(userId);
  const decision = await commitFarmSave({
    serverWatermark: newest,
    loadedWatermark: lastLoadedAt,
    write: async () => {},
  });
  // A matching watermark is this tab's own loaded or written data and must save.
  // A newer server watermark means another tab saved first.
  if (decision.skipped) {
    console.warn('[DB] external farm change detected — skipping save, reloading');
    await onStaleData();
    return true;
  }
  return false;
}

export async function persistAnimals(userId, animals, { onStaleData, lastLoadedAt } = {}) {
  if (await assertFarmNotStale(userId, { onStaleData, lastLoadedAt })) {
    return { skipped: true };
  }
  // Re-check immediately before the upsert so a write that landed during row
  // mapping cannot be overwritten by this tab's older snapshot.
  if (await assertFarmNotStale(userId, { onStaleData, lastLoadedAt })) {
    return { skipped: true };
  }

  const writtenAt = new Date().toISOString();
  const rows = animals.map(a => {
    const { id, name, tag, species, breed, sex, dob, notes, ...rest } = a;
    // Strip photo from extra_data — too large to upsert on every save
    const { photo: _photo, ...restNoPhoto } = rest;
    return {
      id, user_id: userId, name: name ?? null, tag: tag ?? null,
      species: species ?? null, breed: breed ?? null, sex: sex ?? null,
      dob: dob || null, notes: notes ?? null,
      extra_data: Object.keys(restNoPhoto).length > 0 ? restNoPhoto : null,
      updated_at: writtenAt,
      deleted_at: null,
    };
  });
  await syncRows('animals', userId, rows, 'id', true);
  return { skipped: false, updatedAt: new Date(writtenAt).getTime() };
}

export async function logAnimalHistory(userId, animals) {
  if (!animals || animals.length === 0) return;
  const now = new Date().toISOString();
  const rows = animals.map(a => ({
    animal_id: a.id,
    user_id: userId,
    action: 'save',
    snapshot: a,
    changed_at: now,
  }));
  const { error } = await supabase.from('animal_history').insert(rows);
  if (error) console.error('[DB] logAnimalHistory error:', error);
}

export async function persistTasks(userId, tasks) {
  const rows = tasks.map(t => ({
    id: t.id, user_id: userId, name: t.name ?? null,
    due_date: t.dueDate || null, due_time: t.dueTime ?? null,
    animal_id: t.animalId ?? null, category: t.category ?? null,
    priority: t.priority ?? null, recurring: t.recurring ?? null,
    pasture_name: t.pastureName ?? null, completed: t.completed ?? false,
    notes: t.notes ?? null,
    completed_at: t.completedAt ?? null,
    source_id: t.sourceId ?? null,
    auto_generated: t.autoGenerated ?? null,
    updated_at: new Date().toISOString(),
  }));
  await syncRows('tasks', userId, rows);
}

export async function persistGestations(userId, gestations, sync = {}) {
  if (await assertFarmNotStale(userId, sync)) return { skipped: true };
  const rows = gestations.map(g => ({
    id: g.id, user_id: userId, animal_id: g.animalId ?? null,
    sire: g.sire ?? null, notes: g.notes ?? null, status: g.status ?? null,
    due_date: g.dueDate || null, breeding_date: g.breedingDate || null,
    due_date_start: g.dueDateStart || null,
    due_date_end: g.dueDateEnd || null,
    breeding_date_end: g.breedingDateEnd || null,
    running_with_bull: g.runningWithBull || false,
    sire_animal_id: g.sireAnimalId || null,
    gestation_days: g.gestationDays ?? null, delivered_at: g.deliveredAt ?? null,
    created_at_src: g.createdAt ?? null,
    calf_notes: g.calf?.notes ?? null,
    calf_stillborn: g.calf?.stillborn ?? null,
    calf_recorded_at: g.calf?.recordedAt ?? null,
    calf_birth_weight: g.calf?.birthWeight ?? null,
    calf_offspring_count: g.calf?.offspringCount ?? null,
    calf_sex: g.calf?.sex ?? null,
    calf_tag: g.calf?.tag ?? null,
    calf_name: g.calf?.name ?? null,
    calf_animal_id: g.calf?.animalId ?? null,
    updated_at: new Date().toISOString(),
    deleted_at: null,
  }));
  const writtenAt = rows[0]?.updated_at || new Date().toISOString();
  await syncRows('gestations', userId, rows, 'id', true);
  return { skipped: false, updatedAt: new Date(writtenAt).getTime() };
}

export async function persistContacts(userId, contacts) {
  const rows = contacts.map(c => ({
    id: c.id, user_id: userId, name: c.name ?? null, email: c.email ?? null,
    phone: c.phone ?? null, ranch_company: c.ranchCompany ?? null, notes: c.notes ?? null,
    updated_at: new Date().toISOString(),
  }));
  await syncRows('contacts', userId, rows);
}

export async function persistExpenses(userId, expenses) {
  const rows = expenses.map(e => ({
    id: e.id, user_id: userId, date: e.date || null, amount: e.amount ?? null,
    animal_id: e.animalId ?? null, category: e.category ?? null,
    description: e.description ?? null,
    vendor_payee: expenseVendorPayee(e) || null,
    notes: (e.notes || "").trim() || null,
    pasture_name: (e.pastureName || "").trim() || null,
    updated_at: new Date().toISOString(),
    deleted_at: null,
  }));
  await syncRows('expenses', userId, rows, 'id', true);
}

export async function persistFeederPrograms(userId, feederPrograms) {
  const rows = feederPrograms.map(f => ({
    id: f.id, user_id: userId, pen_name: f.penName ?? null,
    animal_id: f.animalId ?? null, feed_type: f.feedType ?? null,
    start_date: f.startDate || null, adg: f.adg ?? null,
    feed_conversion_ratio: f.feedConversionRatio ?? null,
    starting_weight: f.startingWeight ?? null,
    target_weight: f.targetWeight ?? null,
    cost_per_lb: f.costPerLb ?? null,
    daily_feed_lbs: f.dailyFeedLbs ?? null,
    additional_expenses: f.additionalExpenses ?? null,
    market_price_per_lb: f.marketPricePerLb ?? null,
    updated_at: new Date().toISOString(),
  }));
  await syncRows('feeder_programs', userId, rows);
}

export async function persistLoadSales(userId, loadSales) {
  const rows = loadSales.map(s => ({
    id: s.id, user_id: userId, date: s.date || null, species: s.species ?? null,
    buyer_name: s.buyerName ?? null, head_count: s.headCount ?? null,
    price_type: s.type === "flat" ? "flat" : (s.priceType ?? null), total_amount: s.totalAmount ?? null,
    animal_ids: s.animalIds ?? [],
    average_weight: s.averageWeight ?? null,
    price_value: s.priceValue ?? null,
    notes: s.notes ?? null,
    updated_at: new Date().toISOString(),
  }));
  await syncRows('load_sales', userId, rows);
}

export async function persistNotes(userId, notes, sync = {}) {
  if (await assertFarmNotStale(userId, sync)) return { skipped: true };
  const rows = notes.map(n => ({
    id: n.id, user_id: userId, title: n.title ?? null, body: n.body ?? null,
    date: n.date || null, animal_id: n.animalId ?? null,
    movement_id: n.movementId ?? null, updated_at: new Date().toISOString(),
    deleted_at: null,
  }));
  const writtenAt = rows[0]?.updated_at || new Date().toISOString();
  await syncRows('notes', userId, rows, 'id', true);
  return { skipped: false, updatedAt: new Date(writtenAt).getTime() };
}

export async function persistPastures(userId, pastures, baleCounts = {}, sync = {}) {
  if (await assertFarmNotStale(userId, sync)) return { skipped: true };
  const counts = baleCounts && typeof baleCounts === "object" ? baleCounts : {};
  const rows = (pastures || []).filter(Boolean).map(name => ({
    id: `${userId}-${name}`, user_id: userId, name,
    total_bales: Object.prototype.hasOwnProperty.call(counts, name) && counts[name] != null
      ? Number(counts[name])
      : null,
    updated_at: new Date().toISOString(),
  }));
  const writtenAt = rows[0]?.updated_at || new Date().toISOString();
  await syncRows('pastures', userId, rows);
  return { skipped: false, updatedAt: new Date(writtenAt).getTime() };
}

export async function persistPastureFeedLogs(userId, pastureFeedLogs, sync = {}) {
  if (await assertFarmNotStale(userId, sync)) return { skipped: true };
  const rows = [];
  for (const [pastureName, logs] of Object.entries(pastureFeedLogs)) {
    if (!Array.isArray(logs)) continue;
    for (const l of logs) {
      rows.push({
        id: l.id, user_id: userId, pasture_name: pastureName,
        cost: l.cost ?? null, date: l.date || null, feed_type: l.feedType ?? null,
        quantity: l.quantity ?? null, expense_id: l.expenseId ?? null,
        notes: l.notes ?? null,
        days_lasted: l.daysLasted != null && l.daysLasted !== "" ? Number(l.daysLasted) : null,
        empty_date: l.emptyDate || null,
        updated_at: new Date().toISOString(),
      });
    }
  }
  const writtenAt = rows[0]?.updated_at || new Date().toISOString();
  await syncRows('pasture_feed_logs', userId, rows);
  return { skipped: false, updatedAt: new Date(writtenAt).getTime() };
}

export async function persistSettings(userId, settings) {
  const { error } = await supabase.from('user_settings').upsert({
    user_id: userId,
    farm_name: settings.farmName ?? '',
    owner_name: settings.ownerName ?? '',
    default_species: settings.defaultSpecies ?? 'Cattle',
    tab_visibility: settings.tabVisibility ?? {},
    farm_logo: settings.farmLogo ?? null,
    animals_view_mode: settings.animalsViewMode ?? 'tile',
    vaccination_protocols: settings.vaccinationProtocols ?? [],
    updated_at: new Date().toISOString(),
  }, { onConflict: 'user_id' });
  if (error) {
    console.error('[DB] user_settings upsert error:', error);
    throw error;
  }
}

export async function saveBillOfSale(supabase, userId, data) {
  const { data: bos, error } = await supabase.from('bill_of_sales').insert({
    user_id: userId,
    ...data,
  }).select().single();
  if (error) throw error;
  return bos;
}

export async function loadBillsOfSale(supabase, userId) {
  const { data, error } = await supabase
    .from('bill_of_sales')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function persistOffspring(userId, offspring, sync = {}) {
  if (await assertFarmNotStale(userId, sync)) return { skipped: true };
  const { error } = await supabase.from('user_data').upsert(
    { user_id: userId, key: 'offspring', data: offspring },
    { onConflict: 'user_id,key' }
  );
  if (error) {
    console.error('[DB] offspring upsert error:', error);
    throw error;
  }
  return { skipped: false, updatedAt: await fetchFarmUpdatedAt(userId) || Date.now() };
}

// ── HAY INVENTORY ─────────────────────────────────────────────────────────────
//
// Run this SQL in Supabase to create the required tables:
//
// create table hay_inventory_lots (
//   id uuid primary key default gen_random_uuid(),
//   user_id uuid not null references auth.users(id) on delete cascade,
//   type text not null default 'Hay',
//   bale_type text not null default 'square',
//   quantity numeric not null default 0,
//   weight_per_bale_lbs numeric not null default 50,
//   cost_per_bale numeric not null default 0,
//   pasture_id text,
//   notes text,
//   created_at timestamptz not null default now()
// );
// alter table hay_inventory_lots enable row level security;
// create policy "Users manage own hay lots" on hay_inventory_lots
//   using (auth.uid() = user_id) with check (auth.uid() = user_id);
//
// create table hay_inventory_logs (
//   id uuid primary key default gen_random_uuid(),
//   user_id uuid not null references auth.users(id) on delete cascade,
//   lot_id uuid references hay_inventory_lots(id) on delete set null,
//   action text not null,
//   quantity numeric not null,
//   date date,
//   pasture_id text,
//   notes text,
//   created_at timestamptz not null default now()
// );
// alter table hay_inventory_logs enable row level security;
// create policy "Users manage own hay logs" on hay_inventory_logs
//   using (auth.uid() = user_id) with check (auth.uid() = user_id);

export async function loadHayInventory(userId) {
  const [{ data: lots, error: e1 }, { data: logs, error: e2 }] = await Promise.all([
    supabase.from('hay_inventory_lots').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
    supabase.from('hay_inventory_logs').select('*').eq('user_id', userId).order('date', { ascending: false }),
  ]);
  if (e1) throw e1;
  if (e2) throw e2;
  return {
    hayLots: (lots || []).map(r => ({
      id: r.id, type: r.type, baleType: r.bale_type,
      quantity: Number(r.quantity), weightPerBale: Number(r.weight_per_bale_lbs),
      costPerBale: Number(r.cost_per_bale), pastureId: r.pasture_id || null,
      notes: r.notes || null, createdAt: r.created_at,
      homeGrown: r.home_grown || false,
      cuttingNumber: r.cutting_number || null,
    })),
    hayLogs: (logs || []).map(r => ({
      id: r.id, lotId: r.lot_id, action: r.action, quantity: Number(r.quantity),
      date: r.date, pastureId: r.pasture_id || null, notes: r.notes || null,
      createdAt: r.created_at,
    })),
  };
}

export async function saveHayLot(userId, lot) {
  const { error } = await supabase.from('hay_inventory_lots').upsert({
    id: lot.id, user_id: userId, type: lot.type, bale_type: lot.baleType,
    quantity: lot.quantity, weight_per_bale_lbs: lot.weightPerBale,
    cost_per_bale: lot.costPerBale, pasture_id: lot.pastureId || null,
    notes: lot.notes || null,
    home_grown: lot.homeGrown || false,
    cutting_number: lot.cuttingNumber || null,
  }, { onConflict: 'id' });
  if (error) {
    console.error('[DB] saveHayLot error:', error);
    throw error;
  }
}

export async function logHayTransaction(userId, log) {
  const { error } = await supabase.from('hay_inventory_logs').insert({
    id: log.id, user_id: userId, lot_id: log.lotId, action: log.action,
    quantity: log.quantity, date: log.date || null,
    pasture_id: log.pastureId || null, notes: log.notes || null,
  });
  if (error) {
    console.error('[DB] logHayTransaction error:', error);
    throw error;
  }
}

export async function updateHayTransaction(userId, log) {
  const { error } = await supabase.from('hay_inventory_logs').update({
    lot_id: log.lotId, action: log.action, quantity: log.quantity,
    date: log.date || null, pasture_id: log.pastureId || null, notes: log.notes || null,
  }).eq('id', log.id).eq('user_id', userId);
  if (error) {
    console.error('[DB] updateHayTransaction error:', error);
    throw error;
  }
}

export async function deleteHayTransaction(userId, logId) {
  const { error } = await supabase.from('hay_inventory_logs').delete()
    .eq('id', logId).eq('user_id', userId);
  if (error) {
    console.error('[DB] deleteHayTransaction error:', error);
    throw error;
  }
}

function mapHarvest(r) {
  return {
    id: r.id,
    fieldName: r.field_name,
    harvestDate: r.harvest_date,
    cuttingNumber: r.cutting_number || null,
    balesProduced: Number(r.bales_produced),
    hayType: r.hay_type,
    hayTypeOther: r.hay_type_other || null,
    baleType: r.bale_type,
    baleTypeOther: r.bale_type_other || null,
    notes: r.notes || null,
    createdAt: r.created_at,
  };
}

function mapHarvestMove(r) {
  return {
    id: r.id,
    harvestId: r.harvest_id,
    quantity: Number(r.quantity),
    pastureId: r.pasture_id || null,
    lotId: r.lot_id || null,
    logId: r.log_id || null,
    movedOn: r.moved_on,
    createdAt: r.created_at,
  };
}

function mapHaySale(r) {
  return {
    id: r.id,
    harvestId: r.harvest_id,
    quantity: Number(r.quantity),
    buyerName: r.buyer_name,
    saleDate: r.sale_date,
    pricePerBale: r.price_per_bale != null ? Number(r.price_per_bale) : null,
    totalAmount: r.total_amount != null ? Number(r.total_amount) : null,
    createdAt: r.created_at,
  };
}

export async function loadHayProduction(userId) {
  const [harvests, moves, sales] = await Promise.all([
    supabase.from('hay_harvests').select('*').eq('user_id', userId).order('harvest_date', { ascending: false }),
    supabase.from('hay_harvest_moves').select('*').eq('user_id', userId).order('moved_on', { ascending: false }),
    supabase.from('hay_sales').select('*').eq('user_id', userId).order('sale_date', { ascending: false }),
  ]);
  if (harvests.error) throw harvests.error;
  if (moves.error) throw moves.error;
  if (sales.error) throw sales.error;
  return {
    hayHarvests: (harvests.data || []).map(mapHarvest),
    hayHarvestMoves: (moves.data || []).map(mapHarvestMove),
    haySales: (sales.data || []).map(mapHaySale),
  };
}

export async function saveHayHarvest(userId, harvest) {
  const { error } = await supabase.from('hay_harvests').upsert({
    id: harvest.id,
    user_id: userId,
    field_name: harvest.fieldName,
    harvest_date: harvest.harvestDate,
    cutting_number: harvest.cuttingNumber || null,
    bales_produced: harvest.balesProduced,
    hay_type: harvest.hayType,
    hay_type_other: harvest.hayTypeOther || null,
    bale_type: harvest.baleType,
    bale_type_other: harvest.baleTypeOther || null,
    notes: harvest.notes || null,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'id' });
  if (error) {
    console.error('[DB] saveHayHarvest error:', error);
    throw error;
  }
}

export async function deleteHayHarvest(userId, harvestId) {
  const { error } = await supabase.from('hay_harvests').delete().eq('id', harvestId).eq('user_id', userId);
  if (error) {
    console.error('[DB] deleteHayHarvest error:', error);
    throw error;
  }
}

export async function moveHayHarvestToInventory(payload) {
  const { error } = await supabase.rpc('move_hay_harvest_to_inventory', payload);
  if (error) {
    console.error('[DB] moveHayHarvestToInventory error:', error);
    throw error;
  }
}

export async function saveHayHarvestSaleRpc(payload) {
  const { error } = await supabase.rpc('save_hay_harvest_sale', payload);
  if (error) {
    console.error('[DB] saveHayHarvestSaleRpc error:', error);
    throw error;
  }
}

export async function saveHayHarvestMove(userId, move) {
  const { error } = await supabase.from('hay_harvest_moves').insert({
    id: move.id,
    user_id: userId,
    harvest_id: move.harvestId,
    quantity: move.quantity,
    pasture_id: move.pastureId || null,
    lot_id: move.lotId || null,
    log_id: move.logId || null,
    moved_on: move.movedOn,
  });
  if (error) {
    console.error('[DB] saveHayHarvestMove error:', error);
    throw error;
  }
}

export async function saveHaySale(userId, sale) {
  const { error } = await supabase.from('hay_sales').upsert({
    id: sale.id,
    user_id: userId,
    harvest_id: sale.harvestId,
    quantity: sale.quantity,
    buyer_name: sale.buyerName,
    sale_date: sale.saleDate,
    price_per_bale: sale.pricePerBale,
    total_amount: sale.totalAmount,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'id' });
  if (error) {
    console.error('[DB] saveHaySale error:', error);
    throw error;
  }
}

export async function deleteHaySale(userId, saleId) {
  const { error } = await supabase.from('hay_sales').delete().eq('id', saleId).eq('user_id', userId);
  if (error) {
    console.error('[DB] deleteHaySale error:', error);
    throw error;
  }
}

export async function deleteHayHarvestMove(userId, moveId) {
  const { error } = await supabase.from('hay_harvest_moves').delete().eq('id', moveId).eq('user_id', userId);
  if (error) {
    console.error('[DB] deleteHayHarvestMove error:', error);
    throw error;
  }
}

export async function deleteHayLot(userId, lotId) {
  const { error } = await supabase.from('hay_inventory_lots').delete()
    .eq('id', lotId).eq('user_id', userId);
  if (error) {
    console.error('[DB] deleteHayLot error:', error);
    throw error;
  }
}

export async function loadSubscription(userId) {
  const { data, error } = await supabase
    .from('subscriptions')
    .select('status, grandfathered, plan')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    console.error('[DB] loadSubscription error:', error);
    return { status: 'free', grandfathered: false, plan: null };
  }
  return {
    status: data?.status ?? 'free',
    grandfathered: data?.grandfathered ?? false,
    plan: data?.plan ?? null,
  };
}