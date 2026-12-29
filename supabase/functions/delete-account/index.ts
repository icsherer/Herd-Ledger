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
