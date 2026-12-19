import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.120.1";

/**
 * FQR staff invitations. Only a confirmed restaurant owner may use this endpoint.
 * The elevated key is read from Supabase Edge Function secrets, never the browser.
 */
const origins = new Set([
  "https://fqr.shahdhairyah.in",
  "https://fqr.sdhairyah.workers.dev",
  "http://localhost:5173",
  "http://localhost:4173",
]);
const roles = new Set(["manager", "cashier", "kitchen", "server"]);
const inviteRedirect = "https://fqr.shahdhairyah.in/reset-password";
type Outcome = { status?: string; message?: string; error?: string };
function response(body: Outcome, status: number, origin: string) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Vary": "Origin",
      ...(origins.has(origin) ? { "Access-Control-Allow-Origin": origin } : {}),
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    },
  });
}
function serviceKey(): string | undefined {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  try {
    const secrets = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    return typeof secrets.default === "string" ? secrets.default : undefined;
  } catch { return undefined; }
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") || "";
  if (origin && !origins.has(origin)) {
    return response({ error: "This website origin is not allowed." }, 403, origin);
  }
  if (req.method === "OPTIONS") return response({}, 200, origin);
  if (req.method !== "POST") return response({ error: "Method not allowed." }, 405, origin);

  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.match(/^Bearer (.+)$/i)?.[1] || "";
  if (!token || token.split(".").length !== 3) {
    return response({ error: "Sign in to your restaurant owner account first." }, 401, origin);
  }

  const url = Deno.env.get("SUPABASE_URL");
  const key = serviceKey();
  if (!url || !key) {
    return response({ error: "Staff invitation service is not configured." }, 503, origin);
  }
  const admin = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  try {
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    const actor = authData?.user;
    if (authError || !actor?.id || !actor.email_confirmed_at) {
      return response({ error: "Your session is invalid or unconfirmed. Sign in again." }, 401, origin);
    }

    const raw = await req.text();
    if (raw.length > 4096) return response({ error: "Request too large." }, 413, origin);
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return response({ error: "Invalid request data." }, 400, origin);
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return response({ error: "Invalid request data." }, 400, origin);
    }

    const restaurantId = typeof body.restaurant_id === "string" ? body.restaurant_id : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const role = typeof body.role === "string" ? body.role : "";
    if (!/^[a-f0-9-]{36}$/i.test(restaurantId) ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
        !roles.has(role)) {
      return response({ error: "Enter a valid email address and staff role." }, 400, origin);
    }

    const { data: owner, error: permissionError } = await admin
      .from("restaurant_members").select("role")
      .eq("restaurant_id", restaurantId)
      .eq("user_id", actor.id)
      .maybeSingle();
    if (permissionError || owner?.role !== "owner") {
      return response({ error: "Only the restaurant owner can invite staff." }, 403, origin);
    }

    // Limit new invitations to reduce accidental mass mailings on shared email quotas.
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { count: recent, error: quotaError } = await admin
      .from("activity_logs").select("id", { count: "exact", head: true })
      .eq("restaurant_id", restaurantId)
      .eq("action", "staff.invited")
      .gte("created_at", since);
    if (quotaError) return response({ error: "Unable to verify invitation limits." }, 503, origin);
    if ((recent || 0) >= 25) {
      return response({ error: "Daily invitation limit reached (25). Try again tomorrow." }, 429, origin);
    }

    // A previously registered and confirmed user is simply added to the team.
    // A new address receives a Supabase invitation email and sets its own password.
    const { data: existing, error: profileError } = await admin
      .from("staff_profiles").select("id,email,email_confirmed")
      .eq("email", email).limit(1);
    if (profileError) return response({ error: "Could not check staff accounts." }, 503, origin);

    let targetId = existing?.[0]?.id as string | undefined;
    let mode: "invited" | "existing" | "unconfirmed" = "existing";

    if (!targetId) {
      const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
        redirectTo: inviteRedirect,
      });
      if (error) {
        const errorCode = typeof error.code === "string" ? error.code : "";
        const isRateLimit = error.status === 429 ||
          errorCode === "over_email_send_rate_limit" ||
          /rate limit|too many email/i.test(error.message);
        const isUnauthorizedAddress = /email address not authorized/i.test(error.message);
        const alreadyExists = /already|registered|exists/i.test(error.message);
        // Do not send the underlying provider error text or any SMTP credentials to the browser.
        if (isRateLimit) {
          return response({
            error: "Supabase email sending limit reached. No invitation email was sent. Configure custom SMTP in Supabase Auth, or retry after the provider limit resets.",
          }, 429, origin);
        }
        if (isUnauthorizedAddress) {
          return response({
            error: "Supabase's default email service cannot send to this address. Configure custom SMTP in Supabase Authentication > SMTP Settings.",
          }, 403, origin);
        }
        return response({
          error: alreadyExists
            ? "This account already exists. Ask the staff member to confirm their email, then try again."
            : "Supabase could not deliver the invitation. Check Auth email logs and SMTP settings.",
        }, alreadyExists ? 409 : 502, origin);
      }
      targetId = data.user?.id;
      if (!targetId) {
        return response({ error: "Invitation was requested but no user ID was returned." }, 502, origin);
      }
      mode = "invited";
    } else if (!existing[0].email_confirmed) {
      mode = "unconfirmed";
    }

    const { data: membership } = await admin
      .from("restaurant_members").select("user_id").eq("restaurant_id", restaurantId)
      .eq("user_id", targetId).maybeSingle();
    if (membership) return response({ error: "This email is already on the restaurant team." }, 409, origin);

    const { error: insertError } = await admin
      .from("restaurant_members")
      .insert({ restaurant_id: restaurantId, user_id: targetId, role });
    if (insertError) {
      return response({ error: insertError.code === "23505"
        ? "This email is already on the restaurant team."
        : "The account exists, but adding restaurant access failed. Retry after checking the team." },
        insertError.code === "23505" ? 409 : 500, origin);
    }

    const { error: auditError } = await admin.from("activity_logs").insert({
      restaurant_id: restaurantId, actor_id: actor.id,
      action: mode === "invited" ? "staff.invited" : "staff.added",
      entity_type: "staff", entity_id: targetId,
      details: { role, email, mode },
    });
    if (auditError) console.error("FQR staff invitation audit insert failed", auditError.code);

    return response({
      status: mode,
      message: mode === "invited"
        ? "Invitation email sent. The member can set their own password after opening the email link."
        : mode === "unconfirmed"
          ? "Account added, but the email address is not confirmed yet. Ask the member to complete their existing confirmation email."
          : "Existing confirmed account added. The member can sign in with their usual password.",
    }, 200, origin);
  } catch (error) {
    console.error("FQR invite-staff unexpected error", error instanceof Error ? error.name : "Unknown");
    return response({ error: "Unexpected invitation error. Try again or check Supabase function logs." }, 500, origin);
  }
});
