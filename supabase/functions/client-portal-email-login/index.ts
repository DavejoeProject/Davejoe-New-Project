import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

/**
 * DAVEJOE INTERIORS OMS V3.0 — CLIENT PORTAL EMAIL-ONLY AUTHENTICATION
 *
 * Issues a genuine Supabase Auth session (JWT access + refresh tokens) for a
 * verified, active, non-staff Client / Project Partner contact using ONLY
 * their registered email address (zero OTP / password step).
 *
 * Security boundaries enforced server-side:
 *  - `SUPABASE_SERVICE_ROLE_KEY` remains strictly inside this Edge Function.
 *  - Never creates new Auth users, profiles, or client records.
 *  - Strictly blocks internal staff accounts (Management, Executive Director,
 *    Admin, Technical, Supervisor, Procurement, Accounts, Artisan, Social Media,
 *    Store Manager) from authenticating via the client portal endpoint.
 *  - Requires:
 *      1. Active `public.client_contacts` record matching the normalized email
 *      2. Linked `user_id` matching an active, unbanned `auth.users` account
 *         whose email matches the normalized email
 *      3. `public.profiles.status = 'active'`
 *      4. Parent `public.clients.portal_enabled = true`
 *      5. At least one active, non-revoked `public.client_project_access` row
 *  - Sliding-window rate limiting + timing floor to mitigate abuse.
 */

const INTERNAL_STAFF_SLUGS = new Set([
  "executive_director",
  "management",
  "admin",
  "accounts",
  "procurement",
  "technical",
  "supervisor",
  "artisan",
  "social_media_manager",
  "store_manager",
]);

const RATE_WINDOW_MS = 60_000;
const MAX_ATTEMPTS_PER_KEY = 10;
const attemptBuckets = new Map<string, number[]>();

function isRateLimited(key: string): boolean {
  const now = Date.now();
  const recent = (attemptBuckets.get(key) ?? []).filter(
    (ts) => now - ts < RATE_WINDOW_MS,
  );
  if (recent.length >= MAX_ATTEMPTS_PER_KEY) {
    attemptBuckets.set(key, recent);
    return true;
  }
  recent.push(now);
  attemptBuckets.set(key, recent);
  return false;
}

const allowedOrigins = (Deno.env.get("ALLOWED_ORIGINS") ?? "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

function isOriginAllowed(origin: string | null): boolean {
  if (!origin) return false;
  if (allowedOrigins.length > 0) {
    return allowedOrigins.includes(origin);
  }
  return (
    origin.startsWith("http://localhost:") ||
    origin.startsWith("https://localhost:") ||
    origin.endsWith(".vercel.app") ||
    origin.endsWith(".run.app")
  );
}

function getCorsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  if (origin && isOriginAllowed(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

async function ensureMinimumElapsed(startedAt: number, minMs = 220) {
  const elapsed = Date.now() - startedAt;
  if (elapsed < minMs) {
    await new Promise((resolve) => setTimeout(resolve, minMs - elapsed));
  }
}

Deno.serve(async (req: Request) => {
  const startedAt = Date.now();
  const origin = req.headers.get("Origin");
  const corsHeaders = getCorsHeaders(origin);

  const jsonResponse = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
      },
    });

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !anonKey || !serviceKey) {
    return jsonResponse(
      { error: "Client authentication service is not configured." },
      500,
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid request payload." }, 400);
  }

  const rawEmail = typeof body.email === "string" ? body.email : "";
  const normalizedEmail = rawEmail.trim().toLowerCase();

  if (
    !normalizedEmail ||
    normalizedEmail.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
  ) {
    return jsonResponse(
      { error: "Please enter a valid registered email address." },
      400,
    );
  }

  const clientIp =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (
    isRateLimited(`ip:${clientIp}`) ||
    isRateLimited(`email:${normalizedEmail}`)
  ) {
    await ensureMinimumElapsed(startedAt);
    return jsonResponse(
      {
        error:
          "Too many access attempts. Please wait a minute before trying again.",
      },
      429,
    );
  }

  const adminClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Check active client contacts bound to an auth user
  const { data: contacts, error: contactErr } = await adminClient
    .from("client_contacts")
    .select(
      "id, client_id, user_id, email, is_active, is_primary_contact, clients!inner(id, portal_enabled)",
    )
    .ilike("email", normalizedEmail)
    .eq("is_active", true);

  if (contactErr || !contacts || contacts.length === 0) {
    // Check if an internal staff account exists with this email to provide safe staff redirection
    const { data: staffProfiles } = await adminClient
      .from("profiles")
      .select("id")
      .ilike("email", normalizedEmail)
      .limit(1);

    if (staffProfiles && staffProfiles.length > 0) {
      const { data: rolesRows } = await adminClient
        .from("user_roles")
        .select("roles(slug)")
        .eq("user_id", staffProfiles[0].id);

      const hasStaffRole = (rolesRows ?? []).some((row: any) => {
        const roleObj = Array.isArray(row.roles) ? row.roles[0] : row.roles;
        return INTERNAL_STAFF_SLUGS.has(
          String(roleObj?.slug || "").toLowerCase().trim(),
        );
      });

      if (hasStaffRole) {
        await ensureMinimumElapsed(startedAt);
        return jsonResponse(
          {
            error:
              "This email belongs to a Davejoe staff account. Please sign in through the staff login page.",
            is_internal_staff: true,
          },
          403,
        );
      }
    }

    await ensureMinimumElapsed(startedAt);
    return jsonResponse(
      {
        error:
          "Project portal access is not available for this email address. Please verify the registered email or contact your Davejoe Interiors representative.",
      },
      403,
    );
  }

  // 2. Find an eligible linked contact with portal_enabled + active project access + active non-staff profile
  let eligibleUserId: string | null = null;
  let eligibleAuthEmail: string | null = null;
  let detectedStaffConflict = false;

  for (const contact of contacts as any[]) {
    const clientRel = Array.isArray(contact.clients)
      ? contact.clients[0]
      : contact.clients;

    if (!contact.user_id || clientRel?.portal_enabled === false) {
      continue;
    }

    if (String(contact.email || "").trim().toLowerCase() !== normalizedEmail) {
      continue;
    }

    // Verify active profile
    const { data: profile } = await adminClient
      .from("profiles")
      .select("id, status")
      .eq("id", contact.user_id)
      .maybeSingle();

    if (!profile || String(profile.status || "").toLowerCase() !== "active") {
      continue;
    }

    // Enforce strict staff-vs-client session isolation
    const { data: roleRows } = await adminClient
      .from("user_roles")
      .select("roles(slug)")
      .eq("user_id", contact.user_id);

    const hasStaffRole = (roleRows ?? []).some((row: any) => {
      const roleObj = Array.isArray(row.roles) ? row.roles[0] : row.roles;
      return INTERNAL_STAFF_SLUGS.has(
        String(roleObj?.slug || "").toLowerCase().trim(),
      );
    });

    if (hasStaffRole) {
      detectedStaffConflict = true;
      continue;
    }

    // Verify at least one active, non-revoked project access row
    const { data: accessRows } = await adminClient
      .from("client_project_access")
      .select("id")
      .eq("client_contact_id", contact.id)
      .eq("client_id", contact.client_id)
      .eq("is_active", true)
      .is("revoked_at", null)
      .limit(1);

    if (!accessRows || accessRows.length === 0) {
      continue;
    }

    // Verify underlying auth.users record exists, matches email, and is not deleted/banned
    const { data: authUserRes, error: authUserErr } =
      await adminClient.auth.admin.getUserById(contact.user_id);

    const authUser = authUserRes?.user;
    if (
      authUserErr ||
      !authUser ||
      !authUser.email ||
      authUser.email.trim().toLowerCase() !== normalizedEmail
    ) {
      continue;
    }

    const bannedUntil = (authUser as any).banned_until
      ? new Date((authUser as any).banned_until).getTime()
      : 0;
    if (bannedUntil > Date.now()) {
      continue;
    }

    eligibleUserId = authUser.id;
    eligibleAuthEmail = authUser.email;
    break;
  }

  if (!eligibleUserId || !eligibleAuthEmail) {
    await ensureMinimumElapsed(startedAt);
    if (detectedStaffConflict) {
      return jsonResponse(
        {
          error:
            "This email belongs to a Davejoe staff account. Please sign in through the staff login page.",
          is_internal_staff: true,
        },
        403,
      );
    }
    return jsonResponse(
      {
        error:
          "Project portal access is not available for this email address. Please verify the registered email or contact your Davejoe Interiors representative.",
      },
      403,
    );
  }

  // 3. Mint a real Supabase Auth session server-side without sending/requiring OTP
  const { data: linkData, error: linkError } =
    await adminClient.auth.admin.generateLink({
      type: "magiclink",
      email: eligibleAuthEmail,
    });

  const hashedToken = linkData?.properties?.hashed_token;
  if (linkError || !hashedToken) {
    await ensureMinimumElapsed(startedAt);
    return jsonResponse(
      { error: "Unable to initiate client portal session. Please try again." },
      500,
    );
  }

  const { data: sessionData, error: sessionErr } =
    await authClient.auth.verifyOtp({
      token_hash: hashedToken,
      type: "magiclink",
    });

  if (
    sessionErr ||
    !sessionData?.session?.access_token ||
    !sessionData?.session?.refresh_token
  ) {
    await ensureMinimumElapsed(startedAt);
    return jsonResponse(
      { error: "Unable to complete client portal session. Please try again." },
      500,
    );
  }

  // Best-effort audit log entry
  try {
    await adminClient.from("audit_logs").insert({
      actor_id: eligibleUserId,
      action: "client_portal.email_login",
      module: "client_portal",
      table_name: "profiles",
      record_id: eligibleUserId,
      new_values: {
        auth_method: "email_only",
        email: normalizedEmail,
      },
    });
  } catch {
    // Non-fatal
  }

  return jsonResponse({
    access_token: sessionData.session.access_token,
    refresh_token: sessionData.session.refresh_token,
    expires_in: sessionData.session.expires_in,
    token_type: sessionData.session.token_type,
  });
});
