// Deploy: supabase functions deploy stripe-webhook --no-verify-jwt

import Stripe from "npm:stripe@17.7.0";

const STRIPE_SECRET_KEY = Deno.env.get("STRIPE_SECRET_KEY")!;
const STRIPE_WEBHOOK_SECRET = Deno.env.get("STRIPE_WEBHOOK_SECRET")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SVC_ROLE_KEY")!;

const stripe = new Stripe(STRIPE_SECRET_KEY, {
  httpClient: Stripe.createFetchHttpClient(),
});
const cryptoProvider = Stripe.createSubtleCryptoProvider();

function stripeGet(path: string) {
  return fetch(`https://api.stripe.com/v1${path}`, {
    headers: { Authorization: `Bearer ${STRIPE_SECRET_KEY}` },
  });
}

function countV1Signatures(header: string): number {
  return header.split(",").filter((part) => part.trim().startsWith("v1=")).length;
}

function isLiveStatus(status: string | null | undefined): boolean {
  return status === "active" || status === "trialing";
}

function isScheduledToCancel(subscription: Record<string, unknown>): boolean {
  if (subscription["cancel_at_period_end"] === true) return true;
  const cancelAt = subscription["cancel_at"];
  return typeof cancelAt === "number" && cancelAt > 0;
}

function planFromSubscription(subscription: Record<string, unknown> | null | undefined): string {
  const items = subscription?.["items"] as { data?: Array<Record<string, unknown>> } | undefined;
  const item = items?.data?.[0];
  const price = item?.["price"] as Record<string, unknown> | string | undefined;
  const plan = item?.["plan"] as Record<string, unknown> | undefined;
  const priceObj = price && typeof price === "object" ? price : undefined;
  const recurring = priceObj?.["recurring"] as Record<string, unknown> | undefined;
  const interval = (recurring?.["interval"] || plan?.["interval"] || priceObj?.["interval"]) as string | undefined;
  if (interval === "year") return "annual";
  if (interval === "month") return "monthly";
  return "pro";
}

/** Stripe API 2026-03-25.dahlia moved current_period_end onto subscription items. */
function subscriptionPeriodEnd(subscription: Record<string, unknown> | null | undefined): number | null {
  if (!subscription) return null;
  const top = subscription["current_period_end"];
  if (typeof top === "number") return top;
  const items = subscription["items"] as { data?: Array<Record<string, unknown>> } | undefined;
  const itemEnd = items?.data?.[0]?.["current_period_end"];
  return typeof itemEnd === "number" ? itemEnd : null;
}

async function getCustomer(customerId: string): Promise<Record<string, unknown> | null> {
  const res = await stripeGet(`/customers/${customerId}`);
  if (!res.ok) return null;
  return await res.json();
}

async function getUserIdFromCustomer(customerId: string): Promise<string | null> {
  const customer = await getCustomer(customerId);
  const metadata = customer?.["metadata"] as Record<string, string> | undefined;
  if (metadata?.supabase_user_id) return metadata.supabase_user_id;

  const storedRes = await fetch(
    `${SUPABASE_URL}/rest/v1/subscriptions?stripe_customer_id=eq.${encodeURIComponent(customerId)}&select=user_id`,
    {
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      },
    },
  );
  if (!storedRes.ok) return null;
  const rows = await storedRes.json();
  return rows?.[0]?.user_id ?? null;
}

async function listCustomerIdsForUser(customerId: string, userId: string): Promise<string[]> {
  const ids = new Set<string>([customerId]);
  const query = encodeURIComponent(`metadata['supabase_user_id']:'${userId}'`);
  const searchRes = await stripeGet(`/customers/search?query=${query}&limit=100`);
  if (searchRes.ok) {
    const json = await searchRes.json();
    for (const c of json.data || []) {
      if (c?.id) ids.add(c.id);
    }
  }

  const customer = await getCustomer(customerId);
  const email = typeof customer?.["email"] === "string" ? customer["email"] as string : "";
  if (email) {
    const emailRes = await stripeGet(`/customers?email=${encodeURIComponent(email)}&limit=100`);
    if (emailRes.ok) {
      const json = await emailRes.json();
      for (const c of json.data || []) {
        const metaId = c?.metadata?.supabase_user_id;
        if (c?.id && (!metaId || metaId === userId)) ids.add(c.id);
      }
    }
  }

  const storedRes = await fetch(
    `${SUPABASE_URL}/rest/v1/subscriptions?user_id=eq.${userId}&select=stripe_customer_id`,
    {
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      },
    },
  );
  if (storedRes.ok) {
    const rows = await storedRes.json();
    if (rows?.[0]?.stripe_customer_id) ids.add(rows[0].stripe_customer_id);
  }
  return [...ids];
}

async function storedSubscriptionId(userId: string): Promise<string | null> {
  const storedRes = await fetch(
    `${SUPABASE_URL}/rest/v1/subscriptions?user_id=eq.${userId}&select=stripe_subscription_id`,
    {
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      },
    },
  );
  if (!storedRes.ok) return null;
  const rows = await storedRes.json();
  return rows?.[0]?.stripe_subscription_id ?? null;
}

async function listLiveSubscriptionsForUser(
  customerId: string,
  userId: string,
): Promise<Record<string, unknown>[]> {
  const live: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  for (const cid of await listCustomerIdsForUser(customerId, userId)) {
    const res = await stripeGet(`/subscriptions?customer=${encodeURIComponent(cid)}&status=all&limit=100`);
    if (!res.ok) continue;
    const json = await res.json();
    for (const sub of json.data || []) {
      const id = typeof sub?.id === "string" ? sub.id : "";
      if (!id || seen.has(id) || !isLiveStatus(sub.status)) continue;
      seen.add(id);
      live.push(sub);
    }
  }
  return live;
}

function pickPreferredLiveSubscription(
  live: Record<string, unknown>[],
  storedId: string | null,
): Record<string, unknown> | null {
  if (live.length === 0) return null;

  const continuing = live.filter((sub) => !isScheduledToCancel(sub));
  const pool = continuing.length > 0 ? continuing : live;

  if (storedId) {
    const stored = pool.find((sub) => sub["id"] === storedId);
    if (stored) return stored;
  }

  return pool.slice().sort((a, b) => {
    const endA = subscriptionPeriodEnd(a) ?? 0;
    const endB = subscriptionPeriodEnd(b) ?? 0;
    return endB - endA;
  })[0] ?? null;
}

async function findLiveSubscriptionForUser(
  customerId: string,
  userId: string,
): Promise<Record<string, unknown> | null> {
  const live = await listLiveSubscriptionsForUser(customerId, userId);
  const storedId = await storedSubscriptionId(userId);
  return pickPreferredLiveSubscription(live, storedId);
}

async function retrieveSubscription(subscriptionId: string): Promise<Record<string, unknown> | null> {
  const res = await stripeGet(`/subscriptions/${subscriptionId}`);
  if (!res.ok) return null;
  return await res.json();
}

// Write billing fields only. Never send grandfathered — Pro is also granted when that flag is true.
async function writeSubscription(userId: string, data: Record<string, unknown>): Promise<void> {
  const payload = { ...data };
  delete payload.grandfathered;

  const existingRes = await fetch(
    `${SUPABASE_URL}/rest/v1/subscriptions?user_id=eq.${userId}&select=user_id,grandfathered`,
    {
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      },
    },
  );
  if (!existingRes.ok) {
    const err = await existingRes.text();
    throw new Error(`Supabase subscription lookup failed: ${err}`);
  }
  const rows = await existingRes.json();

  if (rows?.[0]) {
    const patchRes = await fetch(
      `${SUPABASE_URL}/rest/v1/subscriptions?user_id=eq.${userId}`,
      {
        method: "PATCH",
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify(payload),
      },
    );
    if (!patchRes.ok) {
      const err = await patchRes.text();
      throw new Error(`Supabase subscription update failed: ${err}`);
    }
    return;
  }

  const insertRes = await fetch(`${SUPABASE_URL}/rest/v1/subscriptions`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify({ user_id: userId, ...payload }),
  });
  if (!insertRes.ok) {
    const err = await insertRes.text();
    throw new Error(`Supabase subscription insert failed: ${err}`);
  }
}

async function upsertFromStripeSubscription(
  userId: string,
  customerId: string,
  subscription: Record<string, unknown>,
): Promise<void> {
  let full = subscription;
  if (!subscriptionPeriodEnd(subscription) || planFromSubscription(subscription) === "pro") {
    const retrieved = await retrieveSubscription(String(subscription["id"]));
    if (retrieved) full = retrieved;
  }
  const status = full["status"] as string;
  const periodEnd = subscriptionPeriodEnd(full);
  const trialEnd = full["trial_end"] as number | null;
  await writeSubscription(userId, {
    plan: isLiveStatus(status) ? planFromSubscription(full) : "free",
    stripe_customer_id: (full["customer"] as string) || customerId,
    stripe_subscription_id: full["id"],
    status,
    current_period_end: periodEnd
      ? new Date(periodEnd * 1000).toISOString()
      : null,
    trial_ends_at: trialEnd
      ? new Date(trialEnd * 1000).toISOString()
      : null,
  });
}

async function reconcileUserAccess(userId: string, customerId: string): Promise<void> {
  const live = await findLiveSubscriptionForUser(customerId, userId);
  if (live) {
    await upsertFromStripeSubscription(userId, customerId, live);
    console.log(
      "Kept live subscription",
      live["id"],
      "for",
      userId,
      isScheduledToCancel(live) ? "(cancel scheduled; no continuing sub)" : "(continuing)",
    );
    return;
  }

  await writeSubscription(userId, {
    plan: "free",
    stripe_customer_id: customerId,
    status: "canceled",
    stripe_subscription_id: null,
    current_period_end: null,
    trial_ends_at: null,
  });
  console.log("No active/trialing subscription remains — downgraded", userId);
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  const sigHeader = req.headers.get("stripe-signature");
  if (!sigHeader) {
    console.error("Signature verification failed: missing Stripe-Signature header");
    return new Response(JSON.stringify({ error: "Missing Stripe-Signature header" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (!STRIPE_WEBHOOK_SECRET) {
    console.error("Signature verification failed: STRIPE_WEBHOOK_SECRET is not set");
    return new Response(JSON.stringify({ error: "Webhook secret is not configured" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  const rawBody = await req.text();

  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(
      rawBody,
      sigHeader,
      STRIPE_WEBHOOK_SECRET,
      undefined,
      cryptoProvider,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("Signature verification failed:", {
      reason: message,
      v1SignatureCount: countV1Signatures(sigHeader),
      secretConfigured: true,
      secretLooksLikeWhsec: STRIPE_WEBHOOK_SECRET.startsWith("whsec_"),
    });
    return new Response(JSON.stringify({ error: message }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object as unknown as Record<string, unknown>;
        const customerId = session["customer"] as string;
        if (!customerId) {
          console.error("checkout.session.completed missing customer");
          break;
        }

        const userId = await getUserIdFromCustomer(customerId);
        if (!userId) {
          console.error("No supabase_user_id on Stripe customer", customerId);
          break;
        }

        await reconcileUserAccess(userId, customerId);
        console.log("checkout.session.completed — reconciled", userId);
        break;
      }

      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const sub = event.data.object as unknown as Record<string, unknown>;
        const customerId = sub["customer"] as string;
        if (!customerId) {
          console.error(event.type, "missing customer");
          break;
        }

        const userId = await getUserIdFromCustomer(customerId);
        if (!userId) {
          console.error("No supabase_user_id on Stripe customer", customerId);
          break;
        }

        await reconcileUserAccess(userId, customerId);
        console.log(event.type, "— reconciled", userId, "event status:", sub["status"]);
        break;
      }

      default:
        console.log("Unhandled Stripe event type:", event.type);
    }

    return new Response(JSON.stringify({ received: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("stripe-webhook handler error", err);
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
});
