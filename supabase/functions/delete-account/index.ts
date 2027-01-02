import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function stripeGet(secret: string, path: string) {
  return fetch(`https://api.stripe.com/v1${path}`, {
    headers: { Authorization: `Bearer ${secret}` },
  });
}

function stripeDelete(secret: string, path: string) {
  return fetch(`https://api.stripe.com/v1${path}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${secret}` },
  });
}

async function collectCustomerIds(
  supabaseUrl: string,
  serviceRoleKey: string,
  stripeSecret: string,
  userId: string,
): Promise<string[]> {
  const ids = new Set<string>();
  const subRes = await fetch(
    `${supabaseUrl}/rest/v1/subscriptions?user_id=eq.${userId}&select=stripe_customer_id`,
    {
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
      },
    },
  );
  if (subRes.ok) {
    const rows = await subRes.json();
    if (rows?.[0]?.stripe_customer_id) ids.add(rows[0].stripe_customer_id);
  }

  const query = encodeURIComponent(`metadata['supabase_user_id']:'${userId}'`);
  const searchRes = await stripeGet(stripeSecret, `/customers/search?query=${query}&limit=100`);
  if (searchRes.ok) {
    const json = await searchRes.json();
    for (const c of json.data || []) {
      if (c?.id) ids.add(c.id);
    }
  }
  return [...ids];
}

const STORAGE_BUCKETS = ["animal-photos", "animal-documents", "horse-documents"];

function storageObjectPath(stored: string, bucket: string): string | null {
  const trimmed = stored.trim();
  if (!trimmed) return null;
  if (!/^https?:\/\//i.test(trimmed)) return trimmed.replace(/^\/+/, "");
  try {
    const url = new URL(trimmed);
    const markers = [
      `/storage/v1/object/public/${bucket}/`,
      `/storage/v1/object/sign/${bucket}/`,
      `/storage/v1/object/authenticated/${bucket}/`,
      `/storage/v1/object/${bucket}/`,
    ];
    for (const marker of markers) {
      const idx = url.pathname.indexOf(marker);
      if (idx === -1) continue;
      const path = decodeURIComponent(url.pathname.slice(idx + marker.length));
      return path || null;
    }
  } catch {
    return null;
  }
  return null;
}

async function removeUserStorageFiles(
  supabaseUrl: string,
  serviceRoleKey: string,
  userId: string,
): Promise<void> {
  const animalsRes = await fetch(
    `${supabaseUrl}/rest/v1/animals?user_id=eq.${userId}&select=id,extra_data`,
    {
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
      },
    },
  );
  if (!animalsRes.ok) {
    throw new Error(`Failed to load animals for storage cleanup: ${await animalsRes.text()}`);
  }
  const animals = await animalsRes.json();
  const pathsByBucket: Record<string, Set<string>> = {
    "animal-photos": new Set(),
    "animal-documents": new Set(),
    "horse-documents": new Set(),
  };

  for (const animal of animals || []) {
    const extra = animal?.extra_data || {};
    if (typeof extra.photoUrl === "string") {
      const photoPath = storageObjectPath(extra.photoUrl, "animal-photos");
      if (photoPath) pathsByBucket["animal-photos"].add(photoPath);
    }
    for (const doc of extra.documents || []) {
      const stored = doc?.storagePath || doc?.fileUrl || doc?.publicUrl || doc?.url;
      if (typeof stored !== "string") continue;
      const bucket = stored.includes("/horse-documents/") ? "horse-documents" : "animal-documents";
      const path = storageObjectPath(stored, bucket);
      if (path) pathsByBucket[bucket].add(path);
    }
    if (animal?.id) {
      for (const bucket of STORAGE_BUCKETS) {
        const listRes = await fetch(`${supabaseUrl}/storage/v1/object/list/${bucket}`, {
          method: "POST",
          headers: {
            apikey: serviceRoleKey,
            Authorization: `Bearer ${serviceRoleKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ prefix: String(animal.id), limit: 1000 }),
        });
        if (!listRes.ok) continue;
        const listed = await listRes.json();
        for (const item of listed || []) {
          if (!item?.name) continue;
          const name = String(item.name);
          pathsByBucket[bucket].add(name.includes("/") ? name : `${animal.id}/${name}`);
        }
      }
    }
  }

  for (const bucket of STORAGE_BUCKETS) {
    const paths = [...pathsByBucket[bucket]];
    if (paths.length === 0) continue;
    const removeRes = await fetch(`${supabaseUrl}/storage/v1/object/${bucket}`, {
      method: "DELETE",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ prefixes: paths }),
    });
    if (!removeRes.ok) {
      throw new Error(`Failed to delete ${bucket} files: ${await removeRes.text()}`);
    }
  }
}

const ACCOUNT_TABLES = [
  "animal_history",
  "hay_sales",
  "hay_harvest_moves",
  "hay_harvests",
  "hay_inventory_logs",
  "hay_inventory_lots",
  "pasture_feed_logs",
  "transactions",
  "bill_of_sales",
  "expenses",
  "feeder_programs",
  "gestations",
  "tasks",
  "notes",
  "load_sales",
  "contacts",
  "pastures",
  "offspring",
  "user_settings",
  "user_data",
  "animals",
  "subscriptions",
];

async function deleteUserRows(
  supabaseUrl: string,
  serviceRoleKey: string,
  userId: string,
): Promise<void> {
  for (const table of ACCOUNT_TABLES) {
    const res = await fetch(
      `${supabaseUrl}/rest/v1/${table}?user_id=eq.${userId}`,
      {
        method: "DELETE",
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          Prefer: "return=minimal",
        },
      },
    );
    if (!res.ok) {
      throw new Error(`Failed to delete ${table}: ${await res.text()}`);
    }
  }
}

async function removeOwnedStorageFiles(
  supabaseUrl: string,
  serviceRoleKey: string,
  userId: string,
): Promise<void> {
  for (const bucket of STORAGE_BUCKETS) {
    const paths: string[] = [];
    const folders = [""];
    while (folders.length > 0) {
      const prefix = folders.pop() || "";
      const listRes = await fetch(`${supabaseUrl}/storage/v1/object/list/${bucket}`, {
        method: "POST",
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ prefix, limit: 1000 }),
      });
      if (!listRes.ok) {
        throw new Error(`Failed to list ${bucket}: ${await listRes.text()}`);
      }
      const listed = await listRes.json();
      for (const item of listed || []) {
        if (!item?.name) continue;
        const path = prefix ? `${prefix}/${item.name}` : String(item.name);
        if (item.id == null && !item.metadata) {
          folders.push(path);
          continue;
        }
        if (!item.owner || item.owner === userId || item.owner_id === userId) {
          // Only delete files owned by this user. Ownerless files are left in place.
          if (item.owner === userId || item.owner_id === userId) paths.push(path);
        }
      }
    }
    if (paths.length === 0) continue;
    const removeRes = await fetch(`${supabaseUrl}/storage/v1/object/${bucket}`, {
      method: "DELETE",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ prefixes: paths }),
    });
    if (!removeRes.ok) {
      throw new Error(`Failed to delete ${bucket} files: ${await removeRes.text()}`);
    }
  }
}

async function storedCustomerId(
  supabaseUrl: string,
  serviceRoleKey: string,
  userId: string,
): Promise<string | null> {
  const subRes = await fetch(
    `${supabaseUrl}/rest/v1/subscriptions?user_id=eq.${userId}&select=stripe_customer_id`,
    {
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
      },
    },
  );
  if (!subRes.ok) return null;
  const rows = await subRes.json();
  return rows?.[0]?.stripe_customer_id ?? null;
}

async function cancelStripeSubscriptionsForUser(
  supabaseUrl: string,
  serviceRoleKey: string,
  userId: string,
): Promise<void> {
  const stripeSecret = Deno.env.get("STRIPE_SECRET_KEY");
  const stored = await storedCustomerId(supabaseUrl, serviceRoleKey, userId);
  if (!stripeSecret) {
    if (stored) throw new Error("STRIPE_SECRET_KEY is not configured");
    return;
  }

  const customerIds = await collectCustomerIds(supabaseUrl, serviceRoleKey, stripeSecret, userId);
  for (const customerId of customerIds) {
    const listRes = await stripeGet(
      stripeSecret,
      `/subscriptions?customer=${encodeURIComponent(customerId)}&status=all&limit=100`,
    );
    if (!listRes.ok) {
      const err = await listRes.text();
      throw new Error(`Failed to list Stripe subscriptions for ${customerId}: ${err}`);
    }
    const json = await listRes.json();
    for (const sub of json.data || []) {
      if (!sub?.id || sub.status === "canceled") continue;
      const cancelRes = await stripeDelete(stripeSecret, `/subscriptions/${sub.id}`);
      if (!cancelRes.ok) {
        const err = await cancelRes.text();
        throw new Error(`Failed to cancel Stripe subscription ${sub.id}: ${err}`);
      }
    }
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return new Response(JSON.stringify({ error: "Missing or invalid Authorization header" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const accessToken = authHeader.slice(7);

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  // Verify the JWT and get the user id using a user-scoped client
  const userClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false },
  });

  const { data: { user }, error: userError } = await userClient.auth.getUser();
  if (userError || !user) {
    return new Response(JSON.stringify({ error: "Invalid or expired token" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Use the admin client to delete the user from auth
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  try {
    await removeOwnedStorageFiles(supabaseUrl, serviceRoleKey, user.id);
    await removeUserStorageFiles(supabaseUrl, serviceRoleKey, user.id);
  } catch (err) {
    console.error("delete-account storage cleanup failed", err);
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    await deleteUserRows(supabaseUrl, serviceRoleKey, user.id);
  } catch (err) {
    console.error("delete-account data cleanup failed", err);
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Cancel Stripe only after files and rows are gone, and before the auth user is deleted.
  // If Stripe fails, the auth user remains so the person is not left without an account
  // while a subscription is still active. Retrying delete-account finishes the remaining steps.
  try {
    await cancelStripeSubscriptionsForUser(supabaseUrl, serviceRoleKey, user.id);
  } catch (err) {
    console.error("delete-account Stripe cancel failed", err);
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const { error: deleteError } = await adminClient.auth.admin.deleteUser(user.id);
  if (deleteError) {
    return new Response(JSON.stringify({ error: deleteError.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  return new Response(JSON.stringify({ success: true }), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
