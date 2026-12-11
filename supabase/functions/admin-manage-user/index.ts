
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const defaultAllowedOrigins = [
  "https://davejoe-new-project.vercel.app",
  "https://davejoe.app",
  "http://localhost:3000",
  "http://localhost:5173",
  "http://127.0.0.1:3000",
  "http://127.0.0.1:5173",
];

const allowedOrigins = (
  Deno.env.get("ALLOWED_ORIGINS") ??
  defaultAllowedOrigins.join(",")
)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const vercelPreviewOriginRegex =
  /^https:\/\/davejoe-new-project(?:-[a-z0-9-]+)?\.vercel\.app$/i;
const localDevOriginRegex =
  /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

function isOriginAllowed(origin: string | null): boolean {
  if (!origin) return false;
  if (allowedOrigins.includes(origin)) return true;
  if (vercelPreviewOriginRegex.test(origin)) return true;
  if (localDevOriginRegex.test(origin)) return true;
  return false;
}

const baseCorsHeaders = {
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-application-name, x-supabase-api-version, x-region",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin",
};

function getCorsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = { ...baseCorsHeaders };

  if (origin && isOriginAllowed(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  } else {
    headers["Access-Control-Allow-Origin"] =
      allowedOrigins[0] ?? "https://davejoe-new-project.vercel.app";
  }

  return headers;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  const corsHeaders = getCorsHeaders(origin);

  const response = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
      },
    });

  // Handle preflight OPTIONS request
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
  }

  try {
    if (req.method !== "POST") {
      return response({ error: "Method not allowed." }, 405);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !anonKey || !serviceKey) {
      return response({ error: "Server configuration is incomplete." }, 500);
    }

    const authorization =
      req.headers.get("Authorization") ?? req.headers.get("authorization");

    if (!authorization || !/^Bearer\s+/i.test(authorization)) {
      return response({ error: "Authentication required." }, 401);
    }

    const token = authorization.replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      return response({ error: "Authentication required." }, 401);
    }

  // Validate the caller's JWT using Supabase Auth.
  const authClient = createClient(supabaseUrl, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const { data: authData, error: authError } =
    await authClient.auth.getUser(token);

  if (authError || !authData.user) {
    return response({ error: "Invalid or expired session." }, 401);
  }

  const requester = authData.user;

  // This privileged client must remain server-side only.
  const adminClient = createClient(supabaseUrl, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  // Verify the caller is active.
  const { data: requesterProfile, error: profileError } =
    await adminClient
      .from("profiles")
      .select("id, status")
      .eq("id", requester.id)
      .maybeSingle();

  if (
    profileError ||
    !requesterProfile ||
    requesterProfile.status !== "active"
  ) {
    return response({ error: "Active staff account required." }, 403);
  }

  // Verify the caller's current role assignments.
  const { data: requesterRoles, error: rolesError } =
    await adminClient
      .from("user_roles")
      .select("role_id, roles(id, slug)")
      .eq("user_id", requester.id);

  if (rolesError) {
    return response({ error: "Could not verify your role." }, 500);
  }

  const slugs = (requesterRoles ?? []).map((row: any) => {
    const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
    return String(role?.slug ?? "").toLowerCase().trim();
  }).filter(Boolean);

  const isManagement = slugs.includes("management");
  const isExecutiveDirector = slugs.includes("executive_director");
  const isAdmin = slugs.includes("admin");
  const isAccounts = slugs.includes("accounts");
  const isLeadership = isManagement || isExecutiveDirector;

  const REHAB_SCOPED_ROLE_SLUGS = ["rehab_inventory_cs", "rehab_machine_operator"];
  const isRehabScopedRoleSlug = (slug: string) =>
    REHAB_SCOPED_ROLE_SLUGS.includes(slug.toLowerCase().trim());

  const isLeadershipRoleSlug = (slug: string) =>
    slug === "management" || slug === "executive_director";

  const normalizeCompanySlug = (raw: string): string => {
    const normalized = raw.toLowerCase().trim().replace(/[\s_]+/g, "-");
    if (normalized === "rehab-global-resources" || normalized === "rehab-global") {
      return "rehab_global";
    }
    if (normalized === "davejoe-interiors" || normalized === "davejoe") {
      return "davejoe_interiors";
    }
    return raw.toLowerCase().trim();
  };

  const getCompanyLookupAliases = (canonicalOrRaw: string): string[] => {
    const canonical = normalizeCompanySlug(canonicalOrRaw);
    if (canonical === "rehab_global") {
      return ["rehab-global-resources", "rehab_global", "rehab-global"];
    }
    if (canonical === "davejoe_interiors") {
      return ["davejoe-interiors", "davejoe_interiors", "davejoe"];
    }
    return [canonicalOrRaw.toLowerCase().trim()];
  };

  const selectPreferredCompanyRow = (rows: any[], canonicalSlug: string) => {
    if (!rows || rows.length === 0) return null;
    const preferredOrder = getCompanyLookupAliases(canonicalSlug);
    for (const candidateSlug of preferredOrder) {
      const found = rows.find((r) => String(r?.slug ?? "").toLowerCase().trim() === candidateSlug);
      if (found) return found;
    }
    return rows[0];
  };

  // Check requester's effective permissions (role_permissions + active user_permissions)
  const requesterRoleIds = (requesterRoles ?? [])
    .map((row: any) => {
      const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
      return role?.id ?? row.role_id ?? null;
    })
    .filter(Boolean);

  const [{ data: reqRolePerms }, { data: reqUserPerms }] = await Promise.all([
    requesterRoleIds.length > 0
      ? adminClient
          .from("role_permissions")
          .select("permissions(name, code)")
          .in("role_id", requesterRoleIds)
      : Promise.resolve({ data: [] as any[] }),
    adminClient
      .from("user_permissions")
      .select("is_active, expires_at, permissions(name, code)")
      .eq("user_id", requester.id)
      .eq("is_active", true),
  ]);

  const requesterPermSet = new Set<string>();
  for (const row of reqRolePerms ?? []) {
    const p = Array.isArray((row as any).permissions) ? (row as any).permissions[0] : (row as any).permissions;
    if (p?.code) requesterPermSet.add(String(p.code).toLowerCase().trim());
    if (p?.name) requesterPermSet.add(String(p.name).toLowerCase().trim());
  }
  const nowTs = Date.now();
  for (const row of reqUserPerms ?? []) {
    if ((row as any).expires_at && new Date((row as any).expires_at).getTime() <= nowTs) continue;
    const p = Array.isArray((row as any).permissions) ? (row as any).permissions[0] : (row as any).permissions;
    if (p?.code) requesterPermSet.add(String(p.code).toLowerCase().trim());
    if (p?.name) requesterPermSet.add(String(p.name).toLowerCase().trim());
  }

  const isRehabStaffManager = isAccounts && requesterPermSet.has("rehab.staff.manage");

  const getTargetRoleSlugs = async (targetUserId: string): Promise<string[]> => {
    const { data: targetRoles } = await adminClient
      .from("user_roles")
      .select("roles(slug)")
      .eq("user_id", targetUserId);
    return (targetRoles ?? [])
      .map((row: any) => {
        const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
        return String(role?.slug ?? "").toLowerCase().trim();
      })
      .filter(Boolean);
  };

  const targetHoldsLeadershipRole = async (targetUserId: string): Promise<boolean> => {
    const targetSlugs = await getTargetRoleSlugs(targetUserId);
    return targetSlugs.some((slug) => isLeadershipRoleSlug(slug));
  };

  const targetIsRehabStaffOnly = async (targetUserId: string): Promise<boolean> => {
    const targetSlugs = await getTargetRoleSlugs(targetUserId);
    if (targetSlugs.length === 0) return false;
    return targetSlugs.every((slug) => isRehabScopedRoleSlug(slug));
  };

  let body: Record<string, unknown>;

  try {
    body = await req.json();
  } catch {
    return response({ error: "Invalid JSON request." }, 400);
  }

const action =
  typeof body.action === "string" ? body.action.trim() : "invite_user";

const allowedActions = [
  "create_user",
  "invite_user",
  "create_client_partner",
  "update_profile",
  "update_status",
  "assign_role",
  "remove_role",
  "assign_role_permission",
  "remove_role_permission",
  "assign_user_permission",
  "remove_user_permission",
  "grant_company_access",
  "revoke_company_access",
  "diagnose_user",
  "repair_user",
];

if (!allowedActions.includes(action)) {
  return response({ error: "Unsupported administration action." }, 400);
}

const isSelfNameUpdate =
  action === "update_profile" &&
  typeof body.user_id === "string" &&
  body.user_id.trim() === requester.id &&
  typeof body.job_title !== "string";

const rehabManagerAllowedActions = [
  "create_user",
  "update_profile",
  "update_status",
  "assign_role",
  "remove_role",
  "grant_company_access",
  "revoke_company_access",
];

if (!isLeadership && !isAdmin && !isRehabStaffManager && !isSelfNameUpdate) {
  return response(
    { error: "You are not authorized to perform this administrative action." },
    403,
  );
}

if (!isLeadership && !isAdmin && isRehabStaffManager && !isSelfNameUpdate) {
  if (!rehabManagerAllowedActions.includes(action)) {
    return response(
      { error: "Scoped Rehab staff governance accounts can only provision and manage Rehab operational staff." },
      403,
    );
  }
}

if (action === "update_profile") {
  const userId =
    typeof body.user_id === "string" ? body.user_id.trim() : "";

  const firstName =
    typeof body.first_name === "string" ? body.first_name.trim() : undefined;

  const lastName =
    typeof body.last_name === "string" ? body.last_name.trim() : undefined;

  const jobTitle =
    typeof body.job_title === "string" ? body.job_title.trim() : undefined;

  if (!userId) {
    return response({ error: "Target user ID is required." }, 400);
  }

  if (
    firstName === undefined &&
    lastName === undefined &&
    jobTitle === undefined
  ) {
    return response(
      { error: "No supported profile changes were supplied." },
      400,
    );
  }

  if (
    (firstName !== undefined && !firstName) ||
    (lastName !== undefined && !lastName)
  ) {
    return response(
      { error: "First and last names cannot be blank." },
      400,
    );
  }

  const { data: targetProfile, error: targetError } = await adminClient
    .from("profiles")
    .select("id, first_name, last_name, display_name, job_title")
    .eq("id", userId)
    .maybeSingle();

  if (targetError) {
    return response({ error: "Could not load the target profile." }, 500);
  }

  if (!targetProfile) {
    return response({ error: "Target staff profile not found." }, 404);
  }

// All users may update their own names, but not their own job title.
if (userId === requester.id && jobTitle !== undefined) {
  return response(
    { error: "You may update your own name, but not your job title." },
    403,
  );
}

if (!isLeadership && userId !== requester.id) {
  if (!isAdmin && isRehabStaffManager) {
    if (!(await targetIsRehabStaffOnly(userId))) {
      return response(
        { error: "Rehab staff governance accounts can only modify Rehab operational staff profiles." },
        403,
      );
    }
  } else if (await targetHoldsLeadershipRole(userId)) {
    return response(
      { error: "Admins cannot modify Management or Executive Director profiles." },
      403,
    );
  }
}

  const updates: Record<string, string> = {};

  if (firstName !== undefined) updates.first_name = firstName;
  if (lastName !== undefined) updates.last_name = lastName;

  const nextFirstName = firstName ?? targetProfile.first_name ?? "";
  const nextLastName = lastName ?? targetProfile.last_name ?? "";

  if (firstName !== undefined || lastName !== undefined) {
    updates.display_name = [nextFirstName, nextLastName]
      .filter(Boolean)
      .join(" ");
  }

  if (jobTitle !== undefined) updates.job_title = jobTitle;

  const oldValues = {
    first_name: targetProfile.first_name,
    last_name: targetProfile.last_name,
    display_name: targetProfile.display_name,
    job_title: targetProfile.job_title,
  };

  const newValues = {
    ...oldValues,
    ...updates,
  };

  const { error: updateError } = await adminClient
    .from("profiles")
    .update(updates)
    .eq("id", userId);

  if (updateError) {
    return response({ error: "Could not update the staff profile." }, 500);
  }

  return response({
    success: true,
    message: "Staff profile updated.",
    oldValues,
    newValues,
  });
}

if (action === "update_status") {
  const userId =
    typeof body.user_id === "string" ? body.user_id.trim() : "";

  const newStatus =
    typeof body.status === "string" ? body.status.trim() : "";

  const allowedStatuses = ["active", "inactive", "suspended", "pending"];

  if (!userId || !allowedStatuses.includes(newStatus)) {
    return response({ error: "A valid user ID and account status are required." }, 400);
  }

  // Prevent an administrator from accidentally disabling their own account.
  if (userId === requester.id && newStatus !== "active") {
    return response({ error: "You cannot deactivate or suspend your own account through this action." }, 403);
  }

  const { data: targetProfile, error: targetError } = await adminClient
    .from("profiles")
    .select("id, status")
    .eq("id", userId)
    .maybeSingle();

  if (targetError) {
    return response({ error: "Could not load the target account." }, 500);
  }

  if (!targetProfile) {
    return response({ error: "Target staff account not found." }, 404);
  }

  if (!isLeadership) {
    if (!isAdmin && isRehabStaffManager) {
      if (!(await targetIsRehabStaffOnly(userId))) {
        return response(
          { error: "Rehab staff governance accounts can only change statuses for Rehab operational staff." },
          403,
        );
      }
    } else if (await targetHoldsLeadershipRole(userId)) {
      return response(
        { error: "Admins cannot modify Management or Executive Director account statuses." },
        403,
      );
    }
  }

  const { error: updateError } = await adminClient
    .from("profiles")
    .update({ status: newStatus, updated_at: new Date().toISOString() })
    .eq("id", userId);

  if (updateError) {
    return response({ error: "Could not update the account status in database profiles." }, 500);
  }

  // Synchronize Supabase Auth Account restrictions via Auth Admin API
  try {
    if (newStatus === "active") {
      // Lift any temporary or permanent bans and ensure email is confirmed so the user can authenticate
      await adminClient.auth.admin.updateUserById(userId, {
        ban_duration: "none",
        email_confirm: true,
        app_metadata: { status: "active" },
      });
    } else if (newStatus === "suspended") {
      // Apply temporary suspension ban (invalidates refresh tokens and blocks sign-in)
      await adminClient.auth.admin.updateUserById(userId, {
        ban_duration: "876600h",
        app_metadata: { status: "suspended" },
      });
    } else if (newStatus === "inactive") {
      // Deactivate account access via Auth ban and metadata
      await adminClient.auth.admin.updateUserById(userId, {
        ban_duration: "876600h",
        app_metadata: { status: "inactive" },
      });
    } else if (newStatus === "pending") {
      await adminClient.auth.admin.updateUserById(userId, {
        ban_duration: "none",
        app_metadata: { status: "pending" },
      });
    }
  } catch (authAdminErr) {
    console.warn("[admin-manage-user] Auth admin ban update notice:", authAdminErr);
  }

  // Write audit log entry
  try {
    await adminClient.from("audit_logs").insert({
      actor_id: requester.id,
      action: "admin.user_status_changed",
      module: "administration",
      table_name: "profiles",
      record_id: userId,
      old_values: { status: targetProfile.status },
      new_values: { status: newStatus },
      created_at: new Date().toISOString(),
    });
  } catch (auditErr) {
    console.warn("[admin-manage-user] Audit log write notice:", auditErr);
  }

  return response({
    success: true,
    message: `Account status updated to ${newStatus}.`,
    oldValues: {
      status: targetProfile.status,
    },
    newValues: {
      status: newStatus,
    },
  });
}



if (action === "assign_role" || action === "remove_role") {
  const userId =
    typeof body.user_id === "string" ? body.user_id.trim() : "";

  const roleSlug =
    typeof body.role_slug === "string" ? body.role_slug.trim() : "";

  if (!userId || !roleSlug) {
    return response({ error: "Target user ID and role slug are required." }, 400);
  }

if (userId === requester.id) {
  return response(
    { error: "You cannot change your own role assignments." },
    403,
  );
}

  if (!isLeadership) {
    if (!isAdmin && isRehabStaffManager) {
      if (!isRehabScopedRoleSlug(roleSlug)) {
        return response(
          { error: "Accounts officers with Rehab staff governance may only assign or remove Rehab operational roles." },
          403,
        );
      }
      const existingTargetSlugs = await getTargetRoleSlugs(userId);
      if (existingTargetSlugs.some((s) => !isRehabScopedRoleSlug(s))) {
        return response(
          { error: "Accounts officers with Rehab staff governance cannot modify Davejoe or Leadership staff accounts." },
          403,
        );
      }
    } else {
      if (isLeadershipRoleSlug(roleSlug.toLowerCase())) {
        return response(
          { error: "Admins cannot assign or remove Management or Executive Director roles." },
          403,
        );
      }
      if (await targetHoldsLeadershipRole(userId)) {
        return response(
          { error: "Admins cannot modify role assignments on Management or Executive Director accounts." },
          403,
        );
      }
    }
  }
  const { data: targetRole, error: targetRoleError } = await adminClient
    .from("roles")
    .select("id, slug")
    .eq("slug", roleSlug)
    .maybeSingle();

  if (targetRoleError) {
    return response({ error: "Could not verify the selected role." }, 500);
  }

  if (!targetRole) {
    return response({ error: "Selected role does not exist." }, 404);
  }

  const { data: targetProfile, error: targetProfileError } = await adminClient
    .from("profiles")
    .select("id, status")
    .eq("id", userId)
    .maybeSingle();

  if (targetProfileError) {
    return response({ error: "Could not verify the target account." }, 500);
  }

  if (!targetProfile) {
    return response({ error: "Target account not found." }, 404);
  }

  if (action === "assign_role") {
    const { data: existing, error: existingError } = await adminClient
      .from("user_roles")
      .select("id")
      .eq("user_id", userId)
      .eq("role_id", targetRole.id)
      .maybeSingle();

    if (existingError) {
      return response({ error: "Could not check the existing role assignment." }, 500);
    }

    if (existing) {
      return response({ success: true, message: "Role is already assigned." });
    }

    const { error: insertError } = await adminClient.from("user_roles").insert({
      user_id: userId,
      role_id: targetRole.id,
      assigned_by: requester.id,
    });

    if (insertError) {
      return response({ error: "Could not assign the selected role." }, 500);
    }

    try {
      await adminClient.from("audit_logs").insert({
        actor_id: requester.id,
        action: "admin.role_assigned",
        module: "administration",
        table_name: "user_roles",
        record_id: `${userId}_${targetRole.id}`,
        new_values: { user_id: userId, role_id: targetRole.id, role_slug: targetRole.slug },
      });
    } catch {
      // Non-fatal audit write
    }

    return response({ success: true, message: "Role assigned." });
  }

  const { data: existingAssignment, error: assignmentError } = await adminClient
    .from("user_roles")
    .select("id")
    .eq("user_id", userId)
    .eq("role_id", targetRole.id)
    .maybeSingle();

  if (assignmentError) {
    return response({ error: "Could not verify the role assignment." }, 500);
  }

  if (!existingAssignment) {
    return response({ success: true, message: "Role is not assigned." });
  }

  if (roleSlug === "admin") {
    const { data: adminRole, error: adminRoleError } = await adminClient
      .from("roles")
      .select("id")
      .eq("slug", "admin")
      .maybeSingle();

    if (adminRoleError || !adminRole) {
      return response({ error: "Could not verify the Admin role." }, 500);
    }

    const { data: adminAssignments, error: adminAssignmentsError } =
      await adminClient
        .from("user_roles")
        .select("user_id, profiles!inner(status)")
        .eq("role_id", adminRole.id)
        .eq("profiles.status", "active");

    if (adminAssignmentsError) {
      return response({ error: "Could not verify active Admin accounts." }, 500);
    }

    const activeAdminIds = new Set(
      (adminAssignments ?? []).map((row: any) => row.user_id),
    );

    if (
      activeAdminIds.has(userId) &&
      activeAdminIds.size <= 1
    ) {
      return response({
        error: "Cannot remove the last active Admin account.",
      }, 403);
    }
  }

  const { error: deleteError } = await adminClient
    .from("user_roles")
    .delete()
    .eq("user_id", userId)
    .eq("role_id", targetRole.id);

  if (deleteError) {
    return response({ error: "Could not remove the selected role." }, 500);
  }

  try {
    await adminClient.from("audit_logs").insert({
      actor_id: requester.id,
      action: "admin.role_removed",
      module: "administration",
      table_name: "user_roles",
      record_id: `${userId}_${targetRole.id}`,
      old_values: { user_id: userId, role_id: targetRole.id, role_slug: targetRole.slug },
    });
  } catch {
    // Non-fatal audit write
  }

  return response({ success: true, message: "Role removed." });
}


if (
  action === "assign_role_permission" ||
  action === "remove_role_permission"
) {
  // Role-permission management is restricted to Management/CEO and Executive Director.
  if (!isManagement && !isExecutiveDirector) {
  return response(
    { error: "You are not authorized to manage role permissions." },
    403,
  );
}

  const roleId =
    typeof body.role_id === "string" ? body.role_id.trim() : "";

  const permissionId =
    typeof body.permission_id === "string"
      ? body.permission_id.trim()
      : "";

  if (!roleId || !permissionId) {
    return response(
      { error: "Role ID and permission ID are required." },
      400,
    );
  }

  const { data: targetRole, error: roleError } = await adminClient
    .from("roles")
    .select("id, slug, name")
    .eq("id", roleId)
    .maybeSingle();

  if (roleError) {
    return response({ error: "Could not verify the selected role." }, 500);
  }

  if (!targetRole) {
    return response({ error: "Selected role not found." }, 404);
  }

  const { data: targetPermission, error: permissionError } =
    await adminClient
      .from("permissions")
      .select("id, name, code")
      .eq("id", permissionId)
      .maybeSingle();

  if (permissionError) {
    return response(
      { error: "Could not verify the selected permission." },
      500,
    );
  }

  if (!targetPermission) {
    return response({ error: "Selected permission not found." }, 404);
  }

  // Protect essential permissions on the Admin role.
  const essentialAdminPermissions = [
    "roles.manage",
    "users.manage",
    "users.view",
    "audit.view",
  ];
  const targetPermIdentifiers = [
    String(targetPermission.name || "").trim().toLowerCase(),
    String((targetPermission as any).code || "").trim().toLowerCase(),
  ].filter(Boolean);

  if (
    action === "remove_role_permission" &&
    targetRole.slug === "admin" &&
    targetPermIdentifiers.some((id) => essentialAdminPermissions.includes(id))
  ) {
    return response(
      {
        error:
          `Cannot remove essential administrative permission "${targetPermission.name}" from the Admin role.`,
      },
      403,
    );
  }

  const { data: existingAssignment, error: assignmentError } =
    await adminClient
      .from("role_permissions")
      .select("role_id, permission_id")
      .eq("role_id", roleId)
      .eq("permission_id", permissionId)
      .maybeSingle();

  if (assignmentError) {
    return response(
      { error: "Could not verify the existing permission assignment." },
      500,
    );
  }

  if (action === "assign_role_permission") {
    if (existingAssignment) {
      return response({
        success: true,
        already_assigned: true,
        message: "Permission is already assigned to this role.",
      });
    }

    const { error: insertError } = await adminClient
      .from("role_permissions")
      .insert({
        role_id: roleId,
        permission_id: permissionId,
      });

    if (insertError) {
      if (insertError.code === "23505") {
        return response({
          success: true,
          already_assigned: true,
          message: "Permission is already assigned to this role.",
        });
      }
      return response(
        { error: "Could not assign the permission to this role." },
        500,
      );
    }

    try {
      await adminClient.from("audit_logs").insert({
        actor_id: requester.id,
        action: "admin.role_permission_assigned",
        module: "administration",
        table_name: "role_permissions",
        record_id: `${roleId}_${permissionId}`,
        new_values: {
          role_id: roleId,
          role_slug: targetRole.slug,
          permission_id: permissionId,
          permission_name: targetPermission.name,
          permission_code: (targetPermission as any).code ?? targetPermission.name,
        },
      });
    } catch {
      // Non-fatal audit write
    }

    return response({
      success: true,
      message: "Permission assigned to role.",
      oldValues: null,
      newValues: {
        role_id: roleId,
        role_slug: targetRole.slug,
        permission_id: permissionId,
        permission_name: targetPermission.name,
        permission_code: (targetPermission as any).code ?? targetPermission.name,
      },
    });
  }

  if (!existingAssignment) {
    return response({
      success: true,
      message: "Permission is not assigned to this role.",
    });
  }

  const { error: deleteError } = await adminClient
    .from("role_permissions")
    .delete()
    .eq("role_id", roleId)
    .eq("permission_id", permissionId);

  if (deleteError) {
    return response(
      { error: "Could not remove the permission from this role." },
      500,
    );
  }

  try {
    await adminClient.from("audit_logs").insert({
      actor_id: requester.id,
      action: "admin.role_permission_removed",
      module: "administration",
      table_name: "role_permissions",
      record_id: `${roleId}_${permissionId}`,
      old_values: {
        role_id: roleId,
        role_slug: targetRole.slug,
        permission_id: permissionId,
        permission_name: targetPermission.name,
        permission_code: (targetPermission as any).code ?? targetPermission.name,
      },
    });
  } catch {
    // Non-fatal audit write
  }

  return response({
    success: true,
    message: "Permission removed from role.",
    oldValues: {
      role_id: roleId,
      role_slug: targetRole.slug,
      permission_id: permissionId,
      permission_name: targetPermission.name,
      permission_code: (targetPermission as any).code ?? targetPermission.name,
    },
    newValues: null,
  });
}

if (
  action === "assign_user_permission" ||
  action === "remove_user_permission"
) {
  if (!isLeadership) {
    return response(
      { error: "Only Management / CEO and Executive Director can grant or revoke individual user permissions." },
      403,
    );
  }

  const userId = typeof body.user_id === "string" ? body.user_id.trim() : "";
  const permissionCode = typeof body.permission_code === "string" ? body.permission_code.trim() : "";

  if (!userId || !permissionCode) {
    return response({ error: "Target user ID and permission code are required." }, 400);
  }

  const { data: permRow, error: permErr } = await adminClient
    .from("permissions")
    .select("id, name, code")
    .or(`code.eq.${permissionCode},name.eq.${permissionCode}`)
    .maybeSingle();

  if (permErr || !permRow) {
    return response({ error: `Permission "${permissionCode}" was not found.` }, 404);
  }

  if (action === "assign_user_permission") {
    const normalizedPerm = (permRow.code || permRow.name || permissionCode).toLowerCase().trim();
    const targetSlugs = await getTargetRoleSlugs(userId);
    const isPureClientPartner =
      targetSlugs.includes("client_partner") &&
      !targetSlugs.some((s) => s !== "client_partner");

    if (isPureClientPartner) {
      return response(
        { error: "External Client/Project Partner accounts cannot be granted internal permissions." },
        403,
      );
    }

    if (
      (normalizedPerm === "rehab.qc.release" || normalizedPerm === "rehab.qc.inspect") &&
      targetSlugs.includes("rehab_machine_operator")
    ) {
      return response(
        { error: "Segregation of Duties: Machine Operators cannot hold Rehab QC inspection or release authority." },
        403,
      );
    }

    const { error: upsertErr } = await adminClient
      .from("user_permissions")
      .upsert({
        user_id: userId,
        permission_id: permRow.id,
        granted_by: requester.id,
        is_active: true,
        reason: typeof body.reason === "string" ? body.reason.trim() : "Leadership delegated grant",
        updated_at: new Date().toISOString(),
      }, { onConflict: "user_id,permission_id" });

    if (upsertErr) {
      return response({ error: upsertErr.message || "Could not grant user permission." }, 500);
    }

    try {
      await adminClient.from("audit_logs").insert({
        actor_id: requester.id,
        action: "admin.user_permission_assigned",
        module: "administration",
        table_name: "user_permissions",
        record_id: `${userId}_${permRow.id}`,
        new_values: { user_id: userId, permission_code: permRow.code || permRow.name },
      });
    } catch {
      // Non-fatal
    }

    return response({ success: true, message: `Granted "${permissionCode}" to user.` });
  }

  const { error: delErr } = await adminClient
    .from("user_permissions")
    .delete()
    .eq("user_id", userId)
    .eq("permission_id", permRow.id);

  if (delErr) {
    return response({ error: delErr.message || "Could not revoke user permission." }, 500);
  }

  try {
    await adminClient.from("audit_logs").insert({
      actor_id: requester.id,
      action: "admin.user_permission_removed",
      module: "administration",
      table_name: "user_permissions",
      record_id: `${userId}_${permRow.id}`,
      old_values: { user_id: userId, permission_code: permRow.code || permRow.name },
    });
  } catch {
    // Non-fatal
  }

  return response({ success: true, message: `Revoked "${permissionCode}" from user.` });
}

if (
  action === "grant_company_access" ||
  action === "revoke_company_access"
) {
  const userId = typeof body.user_id === "string" ? body.user_id.trim() : "";
  const rawCompanySlug = typeof body.company_slug === "string" ? body.company_slug.trim().toLowerCase() : "";
  const companySlug = normalizeCompanySlug(rawCompanySlug);
  const nextActive = action === "grant_company_access";

  if (!userId || !companySlug) {
    return response({ error: "Target user ID and company slug are required." }, 400);
  }

  const targetSlugs = await getTargetRoleSlugs(userId);
  const isPureClientPartner =
    targetSlugs.includes("client_partner") &&
    !targetSlugs.some((s) => s !== "client_partner");
  if (isPureClientPartner && nextActive) {
    return response(
      { error: "Client/Project Partner accounts are isolated to project portal access and cannot be granted general company membership." },
      403,
    );
  }

  if (!isLeadership && !isAdmin && isRehabStaffManager) {
    if (companySlug !== "rehab_global") {
      return response({ error: "Rehab staff governance accounts can only manage Rehab Global company access." }, 403);
    }
    if (!(await targetIsRehabStaffOnly(userId))) {
      return response({ error: "Rehab staff governance accounts cannot modify company access for Davejoe or Leadership accounts." }, 403);
    }
  } else if (!isLeadership && await targetHoldsLeadershipRole(userId)) {
    return response({ error: "Admins cannot modify Management or Executive Director company access." }, 403);
  }

  const aliases = getCompanyLookupAliases(companySlug);
  const { data: companyRows, error: compErr } = await adminClient
    .from("companies")
    .select("id, slug, name")
    .in("slug", aliases);

  const companyRow = selectPreferredCompanyRow(companyRows ?? [], companySlug);
  if (compErr || !companyRow) {
    return response({ error: `Company "${rawCompanySlug}" was not found.` }, 404);
  }

  const nowIso = new Date().toISOString();
  const { error: accessErr } = await adminClient
    .from("user_company_access")
    .upsert({
      user_id: userId,
      company_id: companyRow.id,
      is_active: nextActive,
      granted_by: nextActive ? requester.id : undefined,
      granted_at: nextActive ? nowIso : undefined,
      revoked_by: nextActive ? null : requester.id,
      revoked_at: nextActive ? null : nowIso,
    }, { onConflict: "user_id,company_id" });

  if (accessErr) {
    return response({ error: accessErr.message || "Could not update company access." }, 500);
  }

  try {
    await adminClient.from("audit_logs").insert({
      actor_id: requester.id,
      action: nextActive ? "admin.company_access_granted" : "admin.company_access_revoked",
      module: "administration",
      table_name: "user_company_access",
      record_id: `${userId}_${companyRow.id}`,
      new_values: { user_id: userId, company_slug: companySlug, is_active: nextActive },
    });
  } catch {
    // Non-fatal
  }

  return response({
    success: true,
    message: nextActive ? `Granted ${companyRow.name} access.` : `Revoked ${companyRow.name} access.`,
  });
}


if (action === "diagnose_user" || action === "repair_user") {
  const userId =
    typeof body.user_id === "string" ? body.user_id.trim() : "";
  const sendRecoveryEmail = body.send_recovery_email === true;

  if (!userId) {
    return response({ error: "Target user ID is required." }, 400);
  }

  if (!isLeadership && await targetHoldsLeadershipRole(userId)) {
    return response(
      { error: "Admins cannot inspect or repair Management or Executive Director accounts." },
      403,
    );
  }

  const actionsTaken: string[] = [];

  // Normalize NULL GoTrue token columns BEFORE getUserById/updateUserById when repairing
  // so legacy SQL-created accounts do not crash with GoTrue "Database error querying schema".
  if (action === "repair_user") {
    try {
      const { data: normRes } = await adminClient.rpc("admin_normalize_auth_user_tokens", {
        p_user_id: userId,
      });
      if (normRes && (normRes as any).tokens_normalized) {
        actionsTaken.push("normalized_auth_token_columns");
      }
    } catch {
      // RPC may not yet be applied; continue cleanly to Auth Admin inspection
    }
  }

  const [
    { data: authGetResult, error: authGetError },
    { data: profileRow, error: profErr },
    { data: roleRows },
    { data: integrityRows },
  ] = await Promise.all([
    adminClient.auth.admin.getUserById(userId),
    adminClient.from("profiles").select("id, email, first_name, last_name, display_name, status").eq("id", userId).maybeSingle(),
    adminClient.from("user_roles").select("roles(slug, name)").eq("user_id", userId),
    adminClient.rpc("diagnose_staff_auth_integrity").then(
      (res) => res,
      () => ({ data: null, error: null }),
    ),
  ]);

  if (profErr) {
    return response({ error: "Failed to read target profile record." }, 500);
  }

  const diagRow = Array.isArray(integrityRows)
    ? integrityRows.find((row: any) => row?.user_id === userId) ?? null
    : null;
  const assignedSlugsForTarget = (roleRows ?? [])
    .map((r: any) => (Array.isArray(r.roles) ? r.roles[0]?.slug : r.roles?.slug))
    .filter(Boolean);

  const authUser = authGetResult?.user ?? null;
  if (authGetError || !authUser) {
    const isSchemaError = Boolean(
      authGetError?.message?.toLowerCase().includes("database error") ||
        diagRow?.has_token_schema_risk,
    );
    return response({
      success: false,
      user_id: userId,
      email: diagRow?.email ?? profileRow?.email ?? null,
      has_auth_user: Boolean(diagRow?.has_auth_user ?? isSchemaError),
      has_auth_identity: Boolean(diagRow?.has_email_identity ?? false),
      email_confirmed: Boolean(diagRow?.email_confirmed ?? false),
      is_banned_in_auth: Boolean(diagRow?.is_banned ?? false),
      has_token_schema_risk: isSchemaError,
      has_profile: Boolean(profileRow),
      profile_status: profileRow?.status ?? null,
      assigned_roles: assignedSlugsForTarget,
      repaired: false,
      needs_reprovisioning: !isSchemaError && !diagRow?.has_auth_user,
      message: isSchemaError
        ? "Supabase Auth record has NULL token columns (GoTrue schema error). Apply migration 20261209000001 and run Repair / Sync Auth."
        : "Supabase Auth record was not found for this user ID. Account must be provisioned via Auth Admin API.",
    }, isSchemaError ? 500 : 404);
  }

  const emailConfirmed = Boolean(authUser.email_confirmed_at || (authUser as any).confirmed_at);
  const isBannedInAuth = Boolean(authUser.banned_until && new Date(authUser.banned_until) > new Date());
  const identities = Array.isArray(authUser.identities) ? authUser.identities : [];
  const hasEmailIdentity = identities.some((i: any) => i?.provider === "email") || identities.length > 0;
  const hasTokenSchemaRisk = Boolean(diagRow?.has_token_schema_risk);

  if (action === "diagnose_user") {
    return response({
      success: true,
      user_id: userId,
      email: authUser.email ?? profileRow?.email ?? null,
      has_auth_user: true,
      has_auth_identity: hasEmailIdentity,
      email_confirmed: emailConfirmed,
      is_banned_in_auth: isBannedInAuth,
      has_token_schema_risk: hasTokenSchemaRisk,
      has_profile: Boolean(profileRow),
      profile_status: profileRow?.status ?? null,
      assigned_roles: assignedSlugsForTarget,
      needs_identity_recovery: !hasEmailIdentity,
    });
  }

  // action === "repair_user": Safe, non-destructive Auth Admin sync (preserves UUID and never modifies passwords in SQL)
  const targetStatus = profileRow?.status ?? "active";
  const authUpdatePayload: Record<string, unknown> = {
    app_metadata: {
      ...(authUser.app_metadata ?? {}),
      status: targetStatus,
    },
  };

  if (!emailConfirmed) {
    authUpdatePayload.email_confirm = true;
    actionsTaken.push("confirmed_email");
  }
  if (targetStatus === "active" && isBannedInAuth) {
    authUpdatePayload.ban_duration = "none";
    actionsTaken.push("cleared_auth_ban");
  }

  const { error: updateAuthErr } = await adminClient.auth.admin.updateUserById(userId, authUpdatePayload as any);
  if (updateAuthErr) {
    return response({ error: updateAuthErr.message || "Failed to synchronize Supabase Auth metadata." }, 500);
  }

  if (!profileRow && authUser.email) {
    const meta = (authUser.user_metadata ?? {}) as Record<string, unknown>;
    const displayName =
      (typeof meta.display_name === "string" && meta.display_name) ||
      authUser.email.split("@")[0];
    const { error: restoreProfErr } = await adminClient.from("profiles").upsert({
      id: userId,
      email: authUser.email.toLowerCase(),
      first_name: typeof meta.first_name === "string" ? meta.first_name : displayName,
      last_name: typeof meta.last_name === "string" ? meta.last_name : null,
      display_name: displayName,
      status: "active",
    }, { onConflict: "id" });

    if (!restoreProfErr) {
      actionsTaken.push("restored_missing_profile");
    }
  }

  let recoveryEmailSent = false;
  if (!hasEmailIdentity && sendRecoveryEmail && authUser.email) {
    const { error: resetErr } = await authClient.auth.resetPasswordForEmail(authUser.email);
    if (!resetErr) {
      recoveryEmailSent = true;
      actionsTaken.push("sent_password_recovery_email");
    }
  }

  try {
    await adminClient.from("audit_logs").insert({
      actor_id: requester.id,
      action: "admin.user_auth_repaired",
      module: "administration",
      table_name: "profiles",
      record_id: userId,
      new_values: {
        actions_taken: actionsTaken,
        email_confirmed_after: true,
        has_auth_identity: hasEmailIdentity,
        has_token_schema_risk: false,
        recovery_email_sent: recoveryEmailSent,
      },
    });
  } catch {
    // Non-fatal audit insert
  }

  return response({
    success: true,
    user_id: userId,
    repaired: true,
    actions_taken: actionsTaken,
    has_auth_user: true,
    has_auth_identity: hasEmailIdentity,
    email_confirmed: true,
    has_token_schema_risk: false,
    needs_identity_recovery: !hasEmailIdentity,
    recovery_email_sent: recoveryEmailSent,
    message: !hasEmailIdentity
      ? (recoveryEmailSent
          ? "Auth account synced and password recovery email sent to establish login identity."
          : "Auth metadata synced, but this legacy account has no Auth login identity row. Trigger a password reset/recovery email or update credentials via Auth Admin.")
      : actionsTaken.length > 0
      ? `Auth account synchronization complete (${actionsTaken.join(", ")}).`
      : "Auth account, email confirmation, profile, and role links are healthy.",
  });
}

if (action === "create_client_partner") {
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
  const companyName = typeof body.company_name === "string" ? body.company_name.trim() : null;
  const phone = typeof body.phone === "string" ? body.phone.trim() : null;
  const designation = typeof body.designation === "string" ? body.designation.trim() : null;
  const accountType = typeof body.account_type === "string" ? body.account_type.trim() : "individual";
  const partyRole = typeof body.party_role === "string" ? body.party_role.trim() : "owner";
  const status = typeof body.status === "string" ? body.status.trim().toLowerCase() : "active";
  const existingClientId = typeof body.existing_client_id === "string" && body.existing_client_id.trim()
    ? body.existing_client_id.trim()
    : null;
  const projectIds = Array.isArray(body.project_ids)
    ? body.project_ids.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
    : [];
  const authorities = body.authorities && typeof body.authorities === "object" ? body.authorities : {};

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return response({ error: "A valid email address is required." }, 400);
  }
  if (!fullName) {
    return response({ error: "Client / Partner full name is required." }, 400);
  }

  const firstName = fullName.split(/\s+/)[0] || fullName;
  const lastName = fullName.slice(firstName.length).trim() || "-";

  // Check if an account already exists in profiles or Auth
  const { data: existingProf } = await adminClient
    .from("profiles")
    .select("id")
    .ilike("email", email)
    .maybeSingle();

  let targetUserId: string | null = existingProf?.id ?? null;
  let createdFreshAuth = false;

  if (!targetUserId) {
    if (!password || password.length < 8) {
      return response({ error: "Initial password must be at least 8 characters long." }, 400);
    }

    const { data: createData, error: createError } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      ...(status === "suspended" || status === "inactive" ? { ban_duration: "876600h" } : {}),
      app_metadata: {
        status,
        account_category: "client_partner",
      },
      user_metadata: {
        first_name: firstName,
        last_name: lastName,
        full_name: fullName,
        display_name: fullName,
        company_name: companyName || "",
        account_category: "client_partner",
      },
    });

    if (createError || !createData?.user) {
      const msg = createError?.message ?? "Could not create Client/Project Partner auth account.";
      return response({ error: msg }, 400);
    }

    targetUserId = createData.user.id;
    createdFreshAuth = true;
  } else {
    try {
      await adminClient.rpc("admin_normalize_auth_user_tokens", { p_user_id: targetUserId });
    } catch {
      // Non-fatal
    }
  }

  const { data: linkRes, error: linkErr } = await adminClient.rpc("admin_link_client_partner_records", {
    p_user_id: targetUserId,
    p_actor_id: requester.id,
    p_email: email,
    p_full_name: fullName,
    p_company_name: companyName,
    p_phone: phone,
    p_designation: designation,
    p_account_type: accountType,
    p_party_role: partyRole,
    p_status: status,
    p_existing_client_id: existingClientId,
    p_project_ids: projectIds,
    p_authorities: authorities,
    p_already_existed: !createdFreshAuth,
  });

  if (linkErr) {
    if (createdFreshAuth && targetUserId) {
      await adminClient.auth.admin.deleteUser(targetUserId);
    }
    return response({ error: linkErr.message || "Failed to initialize Client/Project Partner portal records." }, 400);
  }

  // Client/Project Partners remain strictly isolated to client_project_access
  // and must NEVER receive general user_company_access records.
  return response(linkRes, createdFreshAuth ? 201 : 200);
}

if (action !== "create_user" && action !== "invite_user") {
  return response(
    { error: `Action "${action}" is recognized but is not implemented yet.` },
    400,
  );
}

  const email =
    typeof body.email === "string"
      ? body.email.trim().toLowerCase()
      : "";
  const firstName =
    typeof body.first_name === "string"
      ? body.first_name.trim()
      : typeof body.firstName === "string"
        ? body.firstName.trim()
        : "";
  const lastName =
    typeof body.last_name === "string"
      ? body.last_name.trim()
      : typeof body.lastName === "string"
        ? body.lastName.trim()
        : "";
  const phone =
    typeof body.phone === "string" ? body.phone.trim() : "";
  const jobTitle =
    typeof body.job_title === "string"
      ? body.job_title.trim()
      : typeof body.jobTitle === "string"
        ? body.jobTitle.trim()
        : "";
  const employeeCode =
    typeof body.employee_code === "string"
      ? body.employee_code.trim()
      : typeof body.employeeCode === "string"
        ? body.employeeCode.trim()
        : "";

  // Extract requested role slugs (supports array role_slugs / roleSlugs or single role_slug / roleSlug)
  const rawRoleSlugs: string[] = Array.isArray(body.role_slugs)
    ? (body.role_slugs as string[])
    : Array.isArray(body.roleSlugs)
      ? (body.roleSlugs as string[])
      : typeof body.role_slug === "string" && body.role_slug.trim()
        ? [body.role_slug.trim()]
        : typeof body.roleSlug === "string" && body.roleSlug.trim()
          ? [body.roleSlug.trim()]
          : [];

  const requestedRoleSlugs = rawRoleSlugs
    .map((s) => String(s).trim().toLowerCase())
    .filter(Boolean);

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return response({ error: "A valid corporate or personnel email address is required." }, 400);
  }

  if (!firstName) {
    return response({ error: "First name is required." }, 400);
  }

  if (requestedRoleSlugs.length === 0) {
    return response({ error: "At least one role assignment is required." }, 400);
  }

  if (requestedRoleSlugs.includes("client_partner")) {
    return response(
      { error: "Use the Client/Project Partners workflow (create_client_partner) to provision external client portal accounts." },
      400,
    );
  }

  // Check for duplicate account in profiles
  const { data: existingProfile, error: existingProfileError } = await adminClient
    .from("profiles")
    .select("id, email")
    .ilike("email", email)
    .maybeSingle();

  if (existingProfileError) {
    return response({ error: "Could not verify existing account status." }, 500);
  }

  if (existingProfile) {
    return response({ error: `An account with email "${email}" already exists.` }, 400);
  }

  if (!isLeadership) {
    if (!isAdmin && isRehabStaffManager) {
      if (!requestedRoleSlugs.every((slug) => isRehabScopedRoleSlug(slug))) {
        return response(
          { error: "Accounts officers with Rehab staff governance can only provision Rehab operational roles (rehab_inventory_cs, rehab_machine_operator)." },
          403,
        );
      }
    } else if (requestedRoleSlugs.some((slug) => isLeadershipRoleSlug(slug))) {
      return response(
        { error: "Admins cannot provision accounts with Management or Executive Director roles." },
        403,
      );
    }
  }

  // Resolve requested roles from the database
  const { data: matchedRoles, error: rolesQueryError } = await adminClient
    .from("roles")
    .select("id, slug, name")
    .in("slug", requestedRoleSlugs);

  if (rolesQueryError) {
    return response({ error: "Could not verify the requested roles." }, 500);
  }

  if (!matchedRoles || matchedRoles.length === 0) {
    return response({ error: "None of the specified roles exist in the system." }, 400);
  }

  const allowedInitialStatuses = ["active", "pending", "inactive", "suspended"];
  const requestedStatus =
    typeof body.status === "string" && allowedInitialStatuses.includes(body.status.trim().toLowerCase())
      ? body.status.trim().toLowerCase()
      : (action === "create_user" ? "active" : "pending");

  const displayName = [firstName, lastName].filter(Boolean).join(" ") || email.split("@")[0];
  let newUserId: string;

  if (action === "create_user") {
    const rawPassword =
      typeof body.password === "string" && body.password.trim().length >= 6
        ? body.password.trim()
        : `Davejoe${Math.floor(100000 + Math.random() * 900000)}!`;

    const { data: createData, error: createError } =
      await adminClient.auth.admin.createUser({
        email,
        password: rawPassword,
        email_confirm: true,
        ...(requestedStatus === "suspended" || requestedStatus === "inactive"
          ? { ban_duration: "876600h" }
          : {}),
        app_metadata: {
          status: requestedStatus,
        },
        user_metadata: {
          first_name: firstName,
          last_name: lastName || null,
          display_name: displayName,
          phone: phone || null,
        },
      });

    if (createError || !createData?.user) {
      const msg = createError?.message ?? "Could not create user account in authentication service.";
      const isConflict = msg.toLowerCase().includes("already") || msg.toLowerCase().includes("registered");
      return response({
        error: isConflict
          ? `Email "${email}" already exists in Supabase Auth records. If missing from User Management, inspect or repair the Auth record.`
          : msg,
      }, isConflict ? 409 : 400);
    }
    newUserId = createData.user.id;
  } else {
    const { data: inviteData, error: inviteError } =
      await adminClient.auth.admin.inviteUserByEmail(email, {
        data: {
          first_name: firstName,
          last_name: lastName || null,
          display_name: displayName,
          phone: phone || null,
        },
      });

    if (inviteError || !inviteData?.user) {
      return response({
        error: inviteError?.message ?? "Could not send invitation email to this address.",
      }, 400);
    }
    newUserId = inviteData.user.id;
  }

  // Upsert the profile (gracefully retry without optional employee_code if column is pending migration)
  const baseProfilePayload = {
    id: newUserId,
    email,
    first_name: firstName,
    last_name: lastName || null,
    display_name: displayName,
    phone: phone || null,
    job_title: jobTitle || null,
    status: requestedStatus,
  };

  let { error: insertProfileError } = await adminClient
    .from("profiles")
    .upsert({
      ...baseProfilePayload,
      employee_code: employeeCode || null,
    }, { onConflict: "id" });

  if (
    insertProfileError &&
    insertProfileError.message?.toLowerCase().includes("employee_code")
  ) {
    const retryRes = await adminClient
      .from("profiles")
      .upsert(baseProfilePayload, { onConflict: "id" });
    insertProfileError = retryRes.error;
  }

  if (insertProfileError) {
    await adminClient.auth.admin.deleteUser(newUserId);
    return response({
      error: "User was created in auth, but profile initialization failed. The user has been rolled back.",
    }, 500);
  }

  // Insert assigned roles into user_roles
  const roleInserts = matchedRoles.map((role) => ({
    user_id: newUserId,
    role_id: role.id,
    assigned_by: requester.id,
  }));

  const { error: assignmentError } = await adminClient
    .from("user_roles")
    .insert(roleInserts);

  if (assignmentError) {
    // Best-effort cleanup rollback
    await adminClient.from("user_roles").delete().eq("user_id", newUserId);
    await adminClient.from("profiles").delete().eq("id", newUserId);
    await adminClient.auth.admin.deleteUser(newUserId);

    return response({
      error: "Role assignment failed. The new account was cleanly rolled back.",
    }, 500);
  }

  const assignedRoleSlugs = matchedRoles.map((r) => r.slug);

  // Provision user_company_access links using canonical + live DB slug aliases
  const rawCompanySlugs: string[] = Array.isArray(body.company_slugs)
    ? (body.company_slugs as string[])
        .map((s) => normalizeCompanySlug(String(s)))
        .filter(Boolean)
    : [];

  let targetCompanySlugs = Array.from(new Set(rawCompanySlugs));
  if (targetCompanySlugs.length === 0) {
    const hasRehabRole = assignedRoleSlugs.some((s) => isRehabScopedRoleSlug(s));
    const hasDavejoeRole = assignedRoleSlugs.some(
      (s) => !isRehabScopedRoleSlug(s) && s.toLowerCase() !== "client_partner",
    );
    targetCompanySlugs = [
      ...(hasDavejoeRole ? ["davejoe_interiors"] : []),
      ...(hasRehabRole ? ["rehab_global"] : []),
    ];
  }

  if (!isLeadership && !isAdmin && isRehabStaffManager) {
    if (targetCompanySlugs.some((slug) => slug !== "rehab_global")) {
      return response(
        { error: "Accounts officers with Rehab staff governance may only provision access for Rehab Global Resources." },
        403,
      );
    }
    targetCompanySlugs = ["rehab_global"];
  }

  if (targetCompanySlugs.length > 0) {
    const lookupAliases = Array.from(
      new Set(targetCompanySlugs.flatMap((slug) => getCompanyLookupAliases(slug))),
    );
    const { data: companyRows, error: companyLookupError } = await adminClient
      .from("companies")
      .select("id, slug")
      .in("slug", lookupAliases);

    if (companyLookupError) {
      console.warn("[admin-manage-user] Company lookup notice (non-fatal):", companyLookupError.message);
    } else if (companyRows && companyRows.length > 0) {
      const selectedCompanyRows = targetCompanySlugs
        .map((canonical) => selectPreferredCompanyRow(companyRows, canonical))
        .filter((row): row is { id: string; slug: string } => Boolean(row?.id));

      const uniqueById = Array.from(
        new Map(selectedCompanyRows.map((c) => [c.id, c])).values(),
      );

      if (uniqueById.length > 0) {
        const { error: companyAccessError } = await adminClient
          .from("user_company_access")
          .upsert(
            uniqueById.map((c) => ({
              user_id: newUserId,
              company_id: c.id,
              is_active: true,
              granted_by: requester.id,
            })),
            { onConflict: "user_id,company_id" },
          );

        if (companyAccessError) {
          console.warn("[admin-manage-user] Company access assignment notice (non-fatal):", companyAccessError.message);
        }
      }
    }
  }

  // Write to audit log
  try {
    await adminClient.from("audit_logs").insert({
      actor_id: requester.id,
      action: action === "create_user" ? "admin.user_created" : "admin.user_invited",
      module: "administration",
      table_name: "profiles",
      record_id: newUserId,
      new_values: {
        user_id: newUserId,
        email,
        display_name: displayName,
        roles: assignedRoleSlugs,
        created_by: requester.id,
        action,
      },
    });
  } catch (auditErr) {
    console.error("[admin-manage-user] Audit log error (non-fatal):", auditErr);
  }

  return response({
    success: true,
    user_id: newUserId,
    email,
    assigned_roles: assignedRoleSlugs,
    message: action === "create_user"
      ? "User account created and roles assigned successfully."
      : "Invitation sent and roles assigned successfully.",
    user: {
      id: newUserId,
      email,
      display_name: displayName,
      roles: assignedRoleSlugs,
    },
  }, 201);
  } catch (unexpectedError) {
    console.error("[admin-manage-user] Unhandled request error:", unexpectedError);
    return response({ error: "An unexpected administration server error occurred." }, 500);
  }
});
