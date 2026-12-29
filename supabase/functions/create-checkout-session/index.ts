// Deploy: supabase functions deploy create-checkout-session --no-verify-jwt

const STRIPE_SECRET_KEY = Deno.env.get("STRIPE_SECRET_KEY")!;
const STRIPE_PRICE_MONTHLY = Deno.env.get("STRIPE_PRICE_MONTHLY")!;
const STRIPE_PRICE_ANNUAL = Deno.env.get("STRIPE_PRICE_ANNUAL")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SVC_ROLE_KEY")!;

function stripePost(path: string, params: Record<string, string>) {
  const body = new URLSearchParams(params).toString();
  return fetch(`https://api.stripe.com/v1${path}`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${STRIPE_SECRET_KEY}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
}

function stripeGet(path: string) {
  return fetch(`https://api.stripe.com/v1${path}`, {
    headers: { "Authorization": `Bearer ${STRIPE_SECRET_KEY}` },
  });
}

const supabaseHeaders = {
  "apikey": SUPABASE_SERVICE_ROLE_KEY,
  "Authorization": `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
};

async function storedCustomerId(userId: string): Promise<string | null> {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/subscriptions?user_id=eq.${userId}&select=stripe_customer_id`,
    { headers: supabaseHeaders },
  );
  if (!res.ok) return null;
  const rows = await res.json();
  return rows?.[0]?.stripe_customer_id ?? null;
}

async function rememberCustomerId(userId: string, customerId: string): Promise<void> {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/subscriptions?user_id=eq.${userId}&select=stripe_customer_id`,
    { headers: supabaseHeaders },
  );
  const rows = res.ok ? await res.json() : [];
  if (rows?.[0]) {
    if (rows[0].stripe_customer_id === customerId) return;
    await fetch(
      `${SUPABASE_URL}/rest/v1/subscriptions?user_id=eq.${userId}`,
      {
        method: "PATCH",
        headers: { ...supabaseHeaders, "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({ stripe_customer_id: customerId }),
      },
    );
    return;
  }
  await fetch(`${SUPABASE_URL}/rest/v1/subscriptions`, {
    method: "POST",
    headers: { ...supabaseHeaders, "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ user_id: userId, stripe_customer_id: customerId, status: "free" }),
  });
}

async function listCustomersByEmail(email: string): Promise<Array<{ id: string; metadata?: Record<string, string> }>> {
  if (!email) return [];
  const res = await stripeGet(`/customers?email=${encodeURIComponent(email)}&limit=100`);
  if (!res.ok) return [];
  const json = await res.json();
  return json.data || [];
}

async function searchCustomersByUserId(userId: string): Promise<Array<{ id: string; metadata?: Record<string, string> }>> {
  const query = encodeURIComponent(`metadata['supabase_user_id']:'${userId}'`);
  const res = await stripeGet(`/customers/search?query=${query}&limit=100`);
  if (!res.ok) return [];
  const json = await res.json();
  return json.data || [];
}

async function liveSubscriptionForCustomer(customerId: string): Promise<Record<string, unknown> | null> {
  const res = await stripeGet(`/subscriptions?customer=${encodeURIComponent(customerId)}&status=all&limit=100`);
  if (!res.ok) return null;
  const json = await res.json();
  return (json.data || []).find((s: { status?: string }) => s.status === "active" || s.status === "trialing") ?? null;
}

async function collectCandidateCustomers(userId: string, email: string): Promise<string[]> {
  const ids = new Set<string>();
  const stored = await storedCustomerId(userId);
  if (stored) ids.add(stored);
  for (const c of await searchCustomersByUserId(userId)) {
    if (c?.id) ids.add(c.id);
  }
  for (const c of await listCustomersByEmail(email)) {
    const metaId = c?.metadata?.supabase_user_id;
    if (c?.id && (!metaId || metaId === userId)) ids.add(c.id);
  }
  return [...ids];
}

async function findLiveSubscription(userId: string, email: string): Promise<{ customerId: string; subscription: Record<string, unknown> } | null> {
  for (const customerId of await collectCandidateCustomers(userId, email)) {
    const subscription = await liveSubscriptionForCustomer(customerId);
    if (subscription) return { customerId, subscription };
  }
  return null;
}

async function getOrCreateStripeCustomer(userId: string, email: string): Promise<string> {
  const stored = await storedCustomerId(userId);
  if (stored) return stored;

  const searched = await searchCustomersByUserId(userId);
  const byMeta = searched.find((c) => c?.id);
  if (byMeta?.id) return byMeta.id;

  const byEmail = (await listCustomersByEmail(email)).find((c) => {
    const metaId = c?.metadata?.supabase_user_id;
    return c?.id && (!metaId || metaId === userId);
  });
  if (byEmail?.id) return byEmail.id;

  const createRes = await stripePost("/customers", {
    email,
    "metadata[supabase_user_id]": userId,
  });
  if (!createRes.ok) {
    const err = await createRes.text();
    throw new Error(`Stripe create customer failed: ${err}`);
  }
  const customer = await createRes.json();
  return customer.id;
}

async function createPortalUrl(customerId: string): Promise<string> {
  const portalRes = await stripePost("/billing_portal/sessions", {
    customer: customerId,
    return_url: "https://app.herdledger.app/account",
  });
  if (!portalRes.ok) {
    const err = await portalRes.text();
    throw new Error(`Stripe portal session failed: ${err}`);
  }
  const portal = await portalRes.json();
  return portal.url;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "authorization, content-type",
      },
    });
  }

  try {
    // Authenticate user via Supabase JWT
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Missing authorization header" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }
    const jwt = authHeader.slice(7);

    const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        "apikey": SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": `Bearer ${jwt}`,
      },
    });
    if (!userRes.ok) {
      return new Response(JSON.stringify({ error: "Invalid or expired token" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }
    const user = await userRes.json();
    const userId: string = user.id;
    const email: string = user.email;

    // Determine plan
    const url = new URL(req.url);
    const plan = url.searchParams.get("plan") === "annual" ? "annual" : "monthly";
    const priceId = plan === "annual" ? STRIPE_PRICE_ANNUAL : STRIPE_PRICE_MONTHLY;

    if (!priceId) {
      return new Response(JSON.stringify({ error: `Missing price env var for plan: ${plan}` }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }

    const live = await findLiveSubscription(userId, email);
    if (live) {
      await rememberCustomerId(userId, live.customerId);
      const portalUrl = await createPortalUrl(live.customerId);
      return new Response(JSON.stringify({ url: portalUrl }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
        },
      });
    }

    const stripeCustomerId = await getOrCreateStripeCustomer(userId, email);
    await rememberCustomerId(userId, stripeCustomerId);

    // Create checkout session
    const sessionRes = await stripePost("/checkout/sessions", {
      "customer": stripeCustomerId,
      "mode": "subscription",
      "line_items[0][price]": priceId,
      "line_items[0][quantity]": "1",
      "subscription_data[trial_period_days]": "30",
      "subscription_data[metadata][supabase_user_id]": userId,
      "success_url": "https://app.herdledger.app?subscription=success",
      "cancel_url": "https://app.herdledger.app?subscription=cancelled",
    });

    if (!sessionRes.ok) {
      const err = await sessionRes.text();
      throw new Error(`Stripe create session failed: ${err}`);
    }

    const session = await sessionRes.json();

    return new Response(JSON.stringify({ url: session.url }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
      },
    });
  } catch (err) {
    console.error("create-checkout-session error", err);
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
});
