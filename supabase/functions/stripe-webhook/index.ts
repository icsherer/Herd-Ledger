// Deploy: supabase functions deploy stripe-webhook --no-verify-jwt

const STRIPE_SECRET_KEY = Deno.env.get("STRIPE_SECRET_KEY")!;
const STRIPE_WEBHOOK_SECRET = Deno.env.get("STRIPE_WEBHOOK_SECRET")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SVC_ROLE_KEY")!;

// ---------------------------------------------------------------------------
// Stripe webhook signature verification (HMAC-SHA256)
// ---------------------------------------------------------------------------
async function verifyStripeSignature(
  payload: string,
  header: string,
  secret: string,
): Promise<void> {
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  const timestamp = parts["t"];
  const expectedSig = parts["v1"];

  if (!timestamp || !expectedSig) {
    throw new Error("Malformed Stripe-Signature header");
  }

  const tolerance = 300; // 5 minutes
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > tolerance) {
    throw new Error("Stripe webhook timestamp too old");
  }

  const signedPayload = `${timestamp}.${payload}`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(signedPayload),
  );
  const computed = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  if (computed !== expectedSig) {
    throw new Error("Stripe signature mismatch");
  }
}

// ---------------------------------------------------------------------------
// Get supabase user_id from Stripe customer metadata
// ---------------------------------------------------------------------------
async function getUserIdFromCustomer(customerId: string): Promise<string | null> {
  const res = await fetch(`https://api.stripe.com/v1/customers/${customerId}`, {
    headers: { Authorization: `Bearer ${STRIPE_SECRET_KEY}` },
  });
  if (!res.ok) return null;
  const customer = await res.json();
  return customer?.metadata?.supabase_user_id ?? null;
}

function stripeGet(path: string) {
  return fetch(`https://api.stripe.com/v1${path}`, {
    headers: { Authorization: `Bearer ${STRIPE_SECRET_KEY}` },
  });
}

function isLiveStatus(status: string | null | undefined): boolean {
  return status === "active" || status === "trialing";
}

/** Stripe API 2026-03-25.dahlia moved current_period_end onto subscription items. */
function planFromSubscription(subscription: Record<string, unknown> | null | undefined): string {
  const items = subscription?.["items"] as { data?: Array<Record<string, unknown>> } | undefined;
  const item = items?.data?.[0];
  const price = item?.["price"] as Record<string, unknown> | undefined;
  const plan = item?.["plan"] as Record<string, unknown> | undefined;
  const recurring = price?.["recurring"] as Record<string, unknown> | undefined;
  const interval = (recurring?.["interval"] || plan?.["interval"] || price?.["interval"]) as string | undefined;
  if (interval === "year") return "annual";
  if (interval === "month") return "monthly";
  return "pro";
}

function subscriptionPeriodEnd(subscription: Record<string, unknown> | null | undefined): number | null {
  if (!subscription) return null;
  const top = subscription["current_period_end"];
  if (typeof top === "number") return top;
  const items = subscription["items"] as { data?: Array<Record<string, unknown>> } | undefined;
  const itemEnd = items?.data?.[0]?.["current_period_end"];
  return typeof itemEnd === "number" ? itemEnd : null;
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

async function findLiveSubscriptionForUser(
  customerId: string,
  userId: string,
  excludeSubscriptionId?: string | null,
): Promise<Record<string, unknown> | null> {
  for (const cid of await listCustomerIdsForUser(customerId, userId)) {
    const res = await stripeGet(`/subscriptions?customer=${encodeURIComponent(cid)}&status=all&limit=100`);
    if (!res.ok) continue;
    const json = await res.json();
    const live = (json.data || []).find((s: { id?: string; status?: string }) =>
      isLiveStatus(s.status) && s.id !== excludeSubscriptionId
    );
    if (live) return live;
  }
  return null;
}

async function upsertFromStripeSubscription(
  userId: string,
  customerId: string,
  subscription: Record<string, unknown>,
): Promise<void> {
  const status = subscription["status"] as string;
  const periodEnd = subscriptionPeriodEnd(subscription);
  const trialEnd = subscription["trial_end"] as number | null;
  await upsertSubscription({
    user_id: userId,
    plan: isLiveStatus(status) ? planFromSubscription(subscription) : "free",
    stripe_customer_id: (subscription["customer"] as string) || customerId,
    stripe_subscription_id: subscription["id"],
    status,
    current_period_end: periodEnd
      ? new Date(periodEnd * 1000).toISOString()
      : null,
    trial_ends_at: trialEnd
      ? new Date(trialEnd * 1000).toISOString()
      : null,
  });
}

// ---------------------------------------------------------------------------
// Safer upsert into subscriptions (explicit conflict on user_id)
// ---------------------------------------------------------------------------
async function upsertSubscription(data: Record<string, unknown>): Promise<void> {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/subscriptions?on_conflict=user_id`,
    {
      method: "POST",
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify(data),
    },
  );

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Supabase upsert failed: ${err}`);
  }
}

// ---------------------------------------------------------------------------
// Main handler
// ---------------------------------------------------------------------------
Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  const sigHeader = req.headers.get("stripe-signature");
  if (!sigHeader) {
    return new Response(JSON.stringify({ error: "Missing Stripe-Signature header" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const rawBody = await req.text();

  try {
    await verifyStripeSignature(rawBody, sigHeader, STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    console.error("Signature verification failed:", err);
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  let event: { type: string; data: { object: Record<string, unknown> } };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object;
        const customerId = session["customer"] as string;
        const subscriptionId = session["subscription"] as string;

        const userId = await getUserIdFromCustomer(customerId);
        if (!userId) {
          console.error("No supabase_user_id on Stripe customer", customerId);
          break;
        }

        const subRes = await fetch(
          `https://api.stripe.com/v1/subscriptions/${subscriptionId}`,
          { headers: { Authorization: `Bearer ${STRIPE_SECRET_KEY}` } },
        );
        const subscription = subRes.ok ? await subRes.json() : null;

        await upsertSubscription({
          user_id: userId,
          plan: planFromSubscription(subscription),
          status: subscription?.status ?? "active",
          stripe_customer_id: customerId,
          stripe_subscription_id: subscriptionId,
          trial_ends_at: subscription?.trial_end
            ? new Date(subscription.trial_end * 1000).toISOString()
            : null,
          current_period_end: (() => {
            const periodEnd = subscriptionPeriodEnd(subscription);
            return periodEnd ? new Date(periodEnd * 1000).toISOString() : null;
          })(),
        });

        console.log("checkout.session.completed — activated", userId);
        break;
      }

      case "customer.subscription.updated": {
        const sub = event.data.object;
        const customerId = sub["customer"] as string;
        const subscriptionId = sub["id"] as string;
        const status = sub["status"] as string;
        const periodEnd = subscriptionPeriodEnd(sub);
        const trialEnd = sub["trial_end"] as number | null;

        const userId = await getUserIdFromCustomer(customerId);
        if (!userId) {
          console.error("No supabase_user_id on Stripe customer", customerId);
          break;
        }

        // A canceled/duplicate subscription must not overwrite another live one.
        if (!isLiveStatus(status)) {
          const live = await findLiveSubscriptionForUser(customerId, userId, subscriptionId);
          if (live) {
            await upsertFromStripeSubscription(userId, customerId, live);
            console.log("customer.subscription.updated — kept live subscription", live["id"], userId);
            break;
          }
        }

        // Keep the real Stripe status instead of collapsing to "free"
        await upsertSubscription({
          user_id: userId,
          plan: isLiveStatus(status) ? planFromSubscription(sub) : "free",
          stripe_customer_id: customerId,
          stripe_subscription_id: subscriptionId,
          status, // preserve real status (active, trialing, past_due, canceled, etc.)
          current_period_end: periodEnd
            ? new Date(periodEnd * 1000).toISOString()
            : null,
          trial_ends_at: trialEnd
            ? new Date(trialEnd * 1000).toISOString()
            : null,
        });

        console.log("customer.subscription.updated — status:", status, userId);
        break;
      }

      case "customer.subscription.deleted": {
        const sub = event.data.object;
        const customerId = sub["customer"] as string;

        const userId = await getUserIdFromCustomer(customerId);
        if (!userId) {
          console.error("No supabase_user_id on Stripe customer", customerId);
          break;
        }

        const deletedId = sub["id"] as string;
        const live = await findLiveSubscriptionForUser(customerId, userId, deletedId);
        if (live) {
          await upsertFromStripeSubscription(userId, customerId, live);
          console.log("customer.subscription.deleted — kept remaining live subscription", live["id"], userId);
          break;
        }

        await upsertSubscription({
          user_id: userId,
          plan: "free",
          stripe_customer_id: customerId,
          status: "canceled",
          stripe_subscription_id: null,
          current_period_end: null,
          trial_ends_at: null,
        });

        console.log("customer.subscription.deleted — set to canceled", userId);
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