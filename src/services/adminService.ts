import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { normalizeCompanySlug } from '../lib/company';
import { ensureValidSession } from '../lib/authSession';
import { AuditLogger } from '../lib/audit';
import { UserProfile } from './authService';

type AdminManageUserAction =
  | 'invite_user'
  | 'create_user'
  | 'create_client_partner'
  | 'update_profile'
  | 'update_status'
  | 'assign_role'
  | 'remove_role'
  | 'assign_role_permission'
  | 'remove_role_permission'
  | 'assign_user_permission'
  | 'remove_user_permission'
  | 'grant_company_access'
  | 'revoke_company_access'
  | 'diagnose_user'
  | 'repair_user';

async function callAdminManageUser<T = unknown>(
  action: AdminManageUserAction,
  payload: Record<string, unknown>
): Promise<T> {
  const { session, error: sessionError } = await ensureValidSession();

  if (sessionError) {
    console.error('[AdminService] Session retrieval error before Edge Function invocation:', sessionError);
    throw new Error('Your session has expired. Please sign in again.');
  }

  const accessToken = session?.access_token;

  if (!accessToken) {
    throw new Error('Your session has expired. Please sign in again.');
  }

  // Sanitize payload for logging (mask passwords)
  const loggablePayload = { ...payload };
  if ('password' in loggablePayload && typeof loggablePayload.password === 'string') {
    loggablePayload.password = '***[MASKED]***';
  }

  console.log(`[AdminService] Invoking Edge Function "admin-manage-user" [action: ${action}]`, {
    action,
    payload: loggablePayload,
  });

  let resData: any = null;
  let resError: any = null;

  try {
    const result = await supabase.functions.invoke(
      'admin-manage-user',
      {
        body: { action, ...payload },
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );
    resData = result.data;
    resError = result.error;
  } catch (invokeErr: any) {
    console.warn(`[AdminService] Edge Function unavailable [${action}]:`, invokeErr?.message);
    throw new Error(invokeErr?.message || 'Failed to send a request to the Edge Function');
  }

  // Handle Edge Function HTTP or Fetch Errors
  if (resError) {
    let detailedMessage: string = resError.message || 'The secure administration request failed.';

    // If FunctionsHttpError, extract the server response JSON/text from error.context
    if (resError && typeof resError === 'object' && 'context' in resError && resError.context) {
      try {
        const errorBody = await resError.context.json();
        if (errorBody && typeof errorBody === 'object') {
          if (typeof errorBody.error === 'string') {
            detailedMessage = errorBody.error;
          } else if (typeof errorBody.message === 'string') {
            detailedMessage = errorBody.message;
          }
        }
      } catch {
        try {
          const rawText = await resError.context.text();
          if (rawText && rawText.trim()) {
            detailedMessage = rawText.trim();
          }
        } catch {
          // Ignore context read errors
        }
      }
    }

    // Enhance message if it's the generic network/CORS error
    if (detailedMessage.includes('Failed to send a request to the Edge Function')) {
      console.warn(
        `[AdminService] Edge Function unreachable for action "${action}".`,
        { action, payload: loggablePayload }
      );
      detailedMessage =
        'Unable to reach the "admin-manage-user" authentication service Edge Function. Ensure "supabase functions deploy admin-manage-user" is deployed and accessible.';
    } else {
      console.warn(`[AdminService] Edge Function "${action}" returned status/error:`, {
        action,
        status: resError?.context?.status,
        message: detailedMessage,
        payload: loggablePayload,
      });
    }

    throw new Error(detailedMessage);
  }

  // Check if server returned an error in the JSON response body
  if (resData && typeof resData === 'object' && 'error' in resData) {
    const errorMsg = String((resData as { error: unknown }).error);
    console.error(`[AdminService] Edge Function "${action}" returned application error:`, {
      action,
      error: errorMsg,
      payload: loggablePayload,
    });
    throw new Error(errorMsg);
  }

  console.log(`[AdminService] Edge Function "${action}" succeeded:`, resData);
  return resData as T;
}

export interface AdminUserListItem {
  id: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  display_name: string | null;
  phone: string | null;
  job_title: string | null;
  status: 'active' | 'inactive' | 'suspended' | 'pending';
  created_at: string;
  updated_at: string;
  roles: { id: string; name: string; slug: string }[];
  company_access?: string[];
  user_permissions?: string[];
  workforce?: { id: string; trade: string; workforce_code?: string } | null;
}

export interface AdminRoleItem {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  created_at: string;
  is_system_role: boolean;
  assigned_users_count: number;
}

export interface AdminPermissionItem {
  id: string;
  name: string;
  code?: string | null;
  module: string;
  description: string | null;
  created_at: string;
}

export interface AuditLogEntry {
  id: string;
  actor_id: string | null;
  action: string;
  module: string;
  table_name: string | null;
  record_id: string | null;
  old_values: Record<string, any> | null;
  new_values: Record<string, any> | null;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
  actor_name?: string | null;
  actor_email?: string | null;
}

export interface AdminDashboardMetrics {
  totalUsers: number;
  activeUsers: number;
  totalRoles: number;
  totalWorkforce: number;
  totalProjects: number;
  recentAuditCount: number;
}

export interface StaffAuthDiagnosticItem {
  user_id: string;
  email: string | null;
  display_name: string | null;
  profile_status: string | null;
  role_slugs: string[];
  has_auth_user: boolean;
  has_auth_identity: boolean;
  email_confirmed: boolean;
  is_banned_in_auth: boolean;
  has_profile: boolean;
  has_token_schema_risk?: boolean;
  issue_code: string;
}

export interface SingleUserAuthDiagnosis {
  success: boolean;
  user_id: string;
  email?: string | null;
  has_auth_user: boolean;
  has_auth_identity: boolean;
  email_confirmed: boolean;
  is_banned_in_auth: boolean;
  has_profile: boolean;
  profile_status: string | null;
  assigned_roles: string[];
  has_token_schema_risk?: boolean;
  needs_identity_recovery?: boolean;
  needs_reprovisioning?: boolean;
  repaired?: boolean;
  actions_taken?: string[];
  recovery_email_sent?: boolean;
  message?: string;
}

export class AdminService {
  /**
   * Create a staff account through the server-authorized Edge Function.
   * Never create privileged Auth users directly from the browser.
   */
  static async createUser(input: {
    email: string;
    password?: string;
    firstName: string;
    lastName: string;
    phone?: string;
    roleSlugs: string[];
    companySlugs?: string[];
    status?: 'active' | 'inactive' | 'suspended' | 'pending';
  }): Promise<{ success: boolean; user_id: string; assigned_roles: string[] }> {
    if (!isSupabaseConfigured) {
      throw new Error('Supabase is not configured. User accounts cannot be created.');
    }

    const email = input.email.trim().toLowerCase();
    const firstName = input.firstName.trim();
    const lastName = input.lastName.trim();
    const roleSlugs = [...new Set(input.roleSlugs.map((slug) => slug.trim()).filter(Boolean))];
    const password = (input.password || '').trim() || `Davejoe${Math.floor(100000 + Math.random() * 900000)}!`;
    const targetStatus = input.status || 'active';

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Enter a valid email address.');
    }
    if (!firstName) throw new Error('First name is required.');
    if (password.length < 6) {
      throw new Error('Password must contain at least 6 characters.');
    }
    if (roleSlugs.length === 0) throw new Error('Select at least one role.');

    // 0. Check if a profile with this email already exists in the directory
    const { data: existingProfile } = await supabase
      .from('profiles')
      .select('id, email, status')
      .ilike('email', email)
      .limit(1)
      .maybeSingle();

    if (existingProfile?.id) {
      throw new Error(
        `An account with email "${email}" already exists in User Management (${existingProfile.status || 'active'}). Edit that user to update their roles or status.`
      );
    }

    // Also check via get_staff_directory RPC in case direct profiles RLS hides other profiles
    const { data: rpcDirCheck } = await supabase
      .rpc('get_staff_directory', { p_exclude_leadership: false });
    if (Array.isArray(rpcDirCheck)) {
      const matchedRpcProfile = rpcDirCheck.find(
        (row: any) => typeof row?.email === 'string' && row.email.trim().toLowerCase() === email
      );
      if (matchedRpcProfile?.profile_id) {
        throw new Error(
          `An account with email "${email}" already exists in User Management (${matchedRpcProfile.profile_status || 'active'}). Edit that user to update their roles or status.`
        );
      }
    }

    // Create the account strictly via the server-authorized Edge Function (Supabase Auth Admin API)
    // so GoTrue auth.users, auth.identities, confirmation flags, profiles, and user_roles stay atomic.
    const result = await callAdminManageUser<{
      success: boolean;
      user_id: string;
      assigned_roles: string[];
      message?: string;
    }>('create_user', {
      email,
      password,
      first_name: firstName,
      last_name: lastName,
      phone: input.phone?.trim() || '',
      role_slugs: roleSlugs,
      ...(input.companySlugs && input.companySlugs.length > 0 ? { company_slugs: input.companySlugs } : {}),
      status: targetStatus,
    });

    if (!result?.success || !result.user_id) {
      throw new Error(result?.message || 'The server did not confirm account creation.');
    }

    try {
      await AuditLogger.log({
        action: 'admin.user_created',
        module: 'administration',
        tableName: 'profiles',
        recordId: result.user_id,
        newValues: {
          user_id: result.user_id,
          email,
          display_name: `${firstName} ${lastName}`.trim(),
          roles: result.assigned_roles || roleSlugs,
          status: targetStatus,
          engine: 'auth_admin_edge_function',
        },
      });
    } catch (auditErr) {
      console.warn('[AdminService] Audit log write warning (non-fatal):', auditErr);
    }

    return result;
  }

  /**
   * Read-only diagnostic RPC listing any staff accounts with broken or out-of-sync Supabase Auth state.
   */
  static async diagnoseStaffAuthIntegrity(): Promise<StaffAuthDiagnosticItem[]> {
    if (!isSupabaseConfigured) return [];
    try {
      const { data, error } = await supabase.rpc('diagnose_staff_auth_integrity');
      if (error) {
        console.warn('[AdminService] diagnose_staff_auth_integrity notice:', error.message);
        return [];
      }
      return Array.isArray(data) ? (data as StaffAuthDiagnosticItem[]) : [];
    } catch {
      return [];
    }
  }

  /**
   * Inspect an individual staff account using Supabase Auth Admin API.
   */
  static async diagnoseUserAuth(userId: string): Promise<SingleUserAuthDiagnosis> {
    if (!isSupabaseConfigured) {
      throw new Error('Supabase is not configured.');
    }
    return callAdminManageUser<SingleUserAuthDiagnosis>('diagnose_user', { user_id: userId });
  }

  /**
   * Non-destructive repair & Auth state sync for an existing staff account (preserves UUIDs & never mutates passwords via SQL).
   */
  static async repairUserAuthSync(
    userId: string,
    options?: { sendRecoveryEmail?: boolean }
  ): Promise<SingleUserAuthDiagnosis> {
    if (!isSupabaseConfigured) {
      throw new Error('Supabase is not configured.');
    }
    const res = await callAdminManageUser<SingleUserAuthDiagnosis>('repair_user', {
      user_id: userId,
      send_recovery_email: Boolean(options?.sendRecoveryEmail),
    });
    return res;
  }

  // ============================================================================
  // 1. DASHBOARD METRICS
  // ============================================================================
  static async getDashboardMetrics(): Promise<AdminDashboardMetrics> {
    if (!isSupabaseConfigured) {
      return {
        totalUsers: 0,
        activeUsers: 0,
        totalRoles: 0,
        totalWorkforce: 0,
        totalProjects: 0,
        recentAuditCount: 0,
      };
    }

    try {
      const [
        { count: totalUsers },
        { count: activeUsers },
        { count: totalRoles },
        { count: totalWorkforce },
        { count: totalProjects },
        { count: recentAuditCount },
      ] = await Promise.all([
        supabase.from('profiles').select('*', { count: 'exact', head: true }),
        supabase.from('profiles').select('*', { count: 'exact', head: true }).eq('status', 'active'),
        supabase.from('roles').select('*', { count: 'exact', head: true }),
        supabase.from('workforce_members').select('*', { count: 'exact', head: true }),
        supabase.from('projects').select('*', { count: 'exact', head: true }),
        supabase.from('audit_logs').select('*', { count: 'exact', head: true }),
      ]);

      return {
        totalUsers: totalUsers || 0,
        activeUsers: activeUsers || 0,
        totalRoles: totalRoles || 0,
        totalWorkforce: totalWorkforce || 0,
        totalProjects: totalProjects || 0,
        recentAuditCount: recentAuditCount || 0,
      };
    } catch (err) {
      console.warn('[AdminService] Error fetching dashboard metrics:', err);
      return {
        totalUsers: 0,
        activeUsers: 0,
        totalRoles: 0,
        totalWorkforce: 0,
        totalProjects: 0,
        recentAuditCount: 0,
      };
    }
  }

  // ============================================================================
  // 2. USER DIRECTORY & MANAGEMENT
  // ============================================================================
  static async getUsers(params?: {
    search?: string;
    roleSlug?: string;
    status?: string;
    scope?: 'all' | 'rehab';
    page?: number;
    limit?: number;
  }): Promise<{ users: AdminUserListItem[]; totalCount: number }> {
    if (!isSupabaseConfigured) return { users: [], totalCount: 0 };

    const page = params?.page || 1;
    const limit = params?.limit || 15;
    const from = (page - 1) * limit;
    const to = from + limit - 1;
    const scope = params?.scope || 'all';
    const rehabRoleSlugs = new Set(['rehab_inventory_cs', 'rehab_machine_operator']);

    const enrichCompanyAndUserPerms = async (items: AdminUserListItem[]): Promise<AdminUserListItem[]> => {
      const ids = items.map((i) => i.id).filter(Boolean);
      if (ids.length === 0) return items;

      const companyMap: Record<string, string[]> = {};
      const permMap: Record<string, string[]> = {};

      try {
        const [{ data: compRows }, { data: permRows }] = await Promise.all([
          supabase
            .from('user_company_access')
            .select('user_id, is_active, companies(slug)')
            .in('user_id', ids)
            .eq('is_active', true),
          supabase
            .from('user_permissions')
            .select('user_id, is_active, expires_at, permissions(code, name)')
            .in('user_id', ids)
            .eq('is_active', true),
        ]);

        for (const row of (compRows || []) as any[]) {
          const comp = Array.isArray(row.companies) ? row.companies[0] : row.companies;
          const rawSlug = typeof comp?.slug === 'string' ? comp.slug.trim().toLowerCase() : '';
          const slug = normalizeCompanySlug(rawSlug);
          if (!slug) continue;
          if (!companyMap[row.user_id]) companyMap[row.user_id] = [];
          if (!companyMap[row.user_id].includes(slug)) companyMap[row.user_id].push(slug);
        }

        const now = Date.now();
        for (const row of (permRows || []) as any[]) {
          if (row.expires_at && new Date(row.expires_at).getTime() <= now) continue;
          const p = Array.isArray(row.permissions) ? row.permissions[0] : row.permissions;
          const code = String(p?.code || p?.name || '').trim();
          if (!code) continue;
          if (!permMap[row.user_id]) permMap[row.user_id] = [];
          if (!permMap[row.user_id].includes(code)) permMap[row.user_id].push(code);
        }
      } catch {
        // Pending migration or RLS restricted; preserve directory listing gracefully
      }

      return items.map((u) => ({
        ...u,
        company_access: companyMap[u.id] || [],
        user_permissions: permMap[u.id] || [],
      }));
    };

    try {
      // 0. Prefer get_staff_directory RPC when available so Admin, Exec, and Management all see full profiles & roles
      const { data: rpcRows, error: rpcDirError } = await supabase.rpc('get_staff_directory', {
        p_exclude_leadership: false,
      });

      if (!rpcDirError && Array.isArray(rpcRows)) {
        let allItems: AdminUserListItem[] = (rpcRows as any[]).map((row) => {
          const rawRoles = Array.isArray(row.assigned_roles) ? row.assigned_roles : [];
          return {
            id: row.profile_id,
            email: row.email || null,
            first_name: row.first_name || null,
            last_name: row.last_name || null,
            display_name: row.display_name || null,
            phone: row.phone || null,
            job_title: row.job_title || null,
            status: (row.profile_status || 'active') as AdminUserListItem['status'],
            created_at: row.profile_created_at,
            updated_at: row.profile_created_at,
            roles: rawRoles
              .filter((r: any) => r && (r.slug || r.name))
              .map((r: any) => ({
                id: String(r.id || r.slug),
                name: String(r.name || r.slug),
                slug: String(r.slug || r.name),
              })),
            workforce: row.workforce_id
              ? {
                  id: row.workforce_id,
                  trade: row.workforce_trade || 'General',
                  workforce_code: row.workforce_code || undefined,
                }
              : null,
          };
        });

        const internalRoleSlugs = new Set([
          'management',
          'executive_director',
          'admin',
          'technical',
          'supervisor',
          'procurement',
          'accounts',
          'artisan',
          'social_media_manager',
          'crm_sales',
          'rehab_inventory_cs',
          'rehab_machine_operator',
        ]);

        // Strictly exclude external-only Client/Project Partner accounts from internal Staff/Users directory
        allItems = allItems.filter((u) => {
          const hasClientPartner = u.roles.some((r) => (r.slug || '').toLowerCase() === 'client_partner');
          const hasInternal = u.roles.some((r) => internalRoleSlugs.has((r.slug || '').toLowerCase()));
          return !(hasClientPartner && !hasInternal);
        });

        if (scope === 'rehab') {
          allItems = allItems.filter((u) => {
            if (u.roles.length === 0) return false;
            return u.roles.every((r) => rehabRoleSlugs.has((r.slug || '').toLowerCase()));
          });
        }

        if (params?.roleSlug && params.roleSlug !== 'all') {
          allItems = allItems.filter((u) => u.roles.some((r) => r.slug === params.roleSlug));
        }
        if (params?.status && params.status !== 'all') {
          allItems = allItems.filter((u) => u.status === params.status);
        }
        if (params?.search && params.search.trim()) {
          const term = params.search.trim().toLowerCase();
          allItems = allItems.filter((u) =>
            [u.display_name, u.first_name, u.last_name, u.email, u.job_title]
              .filter(Boolean)
              .some((v) => String(v).toLowerCase().includes(term))
          );
        }

        const total = allItems.length;
        const pageItems = await enrichCompanyAndUserPerms(allItems.slice(from, to + 1));
        return {
          users: pageItems,
          totalCount: total,
        };
      }

      // 1. If filtering by role, first get all user_ids matching that role
      let userIdsForRole: string[] | null = null;
      if (params?.roleSlug && params.roleSlug !== 'all') {
        const { data: roleUsers, error: roleError } = await supabase
          .from('user_roles')
          .select('user_id, roles!inner(slug)')
          .eq('roles.slug', params.roleSlug);

        if (roleError) {
          console.warn('[AdminService] Role filter query warning:', roleError);
        } else if (roleUsers) {
          userIdsForRole = roleUsers.map((ru: any) => ru.user_id);
          if (userIdsForRole.length === 0) {
            return { users: [], totalCount: 0 };
          }
        }
      }

      // 2. Query profiles with optional status and role filter
      let query = supabase
        .from('profiles')
        .select('*', { count: 'exact' });

      if (userIdsForRole) {
        query = query.in('id', userIdsForRole);
      }

      if (params?.status && params.status !== 'all') {
        query = query.eq('status', params.status);
      }

      if (params?.search && params.search.trim()) {
        const term = `%${params.search.trim()}%`;
        query = query.or(
          `display_name.ilike.${term},first_name.ilike.${term},last_name.ilike.${term},email.ilike.${term},job_title.ilike.${term}`
        );
      }

      query = query.order('created_at', { ascending: false }).range(from, to);

      const { data: profiles, count, error } = await query;
      if (error) throw error;
      if (!profiles || profiles.length === 0) {
        return { users: [], totalCount: 0 };
      }

      const userIds = profiles.map((p) => p.id);

      // 2. Fetch assigned roles for these users
      const { data: userRolesData } = await supabase
        .from('user_roles')
        .select('user_id, roles(id, name, slug)')
        .in('user_id', userIds);

      const rolesByUser: Record<string, { id: string; name: string; slug: string }[]> = {};
      if (userRolesData) {
        for (const item of userRolesData as any[]) {
          if (!rolesByUser[item.user_id]) rolesByUser[item.user_id] = [];
          if (item.roles) {
            rolesByUser[item.user_id].push({
              id: item.roles.id,
              name: item.roles.name,
              slug: item.roles.slug,
            });
          }
        }
      }

      // 3. Fetch workforce relationship if any
      const { data: workforceData } = await supabase
        .from('workforce_members')
        .select('id, profile_id, trade, workforce_code')
        .in('profile_id', userIds);

      const workforceByUser: Record<string, { id: string; trade: string; workforce_code?: string }> = {};
      if (workforceData) {
        for (const w of workforceData) {
          if (w.profile_id) {
            workforceByUser[w.profile_id] = {
              id: w.id,
              trade: w.trade || 'General',
              workforce_code: w.workforce_code,
            };
          }
        }
      }

      const fallbackInternalSlugs = new Set([
        'management',
        'executive_director',
        'admin',
        'technical',
        'supervisor',
        'procurement',
        'accounts',
        'artisan',
        'social_media_manager',
        'crm_sales',
        'rehab_inventory_cs',
        'rehab_machine_operator',
      ]);

      // 4. Transform and filter out external-only client partners + apply roleSlug/scope filter
      let result: AdminUserListItem[] = profiles
        .map((p: any) => ({
          id: p.id,
          email: p.email || null,
          first_name: p.first_name || null,
          last_name: p.last_name || null,
          display_name: p.display_name || null,
          phone: p.phone || null,
          job_title: p.job_title || null,
          status: p.status || 'active',
          created_at: p.created_at,
          updated_at: p.updated_at,
          roles: rolesByUser[p.id] || [],
          workforce: workforceByUser[p.id] || null,
        }))
        .filter((u) => {
          const hasClientPartner = u.roles.some((r) => (r.slug || '').toLowerCase() === 'client_partner');
          const hasInternal = u.roles.some((r) => fallbackInternalSlugs.has((r.slug || '').toLowerCase()));
          return !(hasClientPartner && !hasInternal);
        });

      if (scope === 'rehab') {
        result = result.filter(
          (u) => u.roles.length > 0 && u.roles.every((r) => rehabRoleSlugs.has((r.slug || '').toLowerCase()))
        );
      }

      if (params?.roleSlug && params.roleSlug !== 'all') {
        result = result.filter((u) =>
          u.roles.some((r) => r.slug === params.roleSlug)
        );
      }

      const enriched = await enrichCompanyAndUserPerms(result);

      return {
        users: enriched,
        totalCount: enriched.length < (profiles?.length || 0) ? enriched.length : count || enriched.length,
      };
    } catch (err) {
      console.error('[AdminService] Error loading users:', err);
      throw err;
    }
  }

  static async getUserDetails(userId: string): Promise<{
    profile: AdminUserListItem | null;
    recentAuditLogs: AuditLogEntry[];
  }> {
    if (!isSupabaseConfigured) return { profile: null, recentAuditLogs: [] };

    try {
      const { data: profile, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (error) throw error;
      if (!profile) return { profile: null, recentAuditLogs: [] };

      // Roles
      const { data: rolesData } = await supabase
        .from('user_roles')
        .select('roles(id, name, slug)')
        .eq('user_id', userId);

      const roles = (rolesData || [])
        .map((r: any) => r.roles)
        .filter(Boolean);

      // Workforce
      const { data: wfData } = await supabase
        .from('workforce_members')
        .select('id, trade, workforce_code')
        .eq('profile_id', userId)
        .maybeSingle();

      // Recent audit logs for this user (actor or subject)
      const { data: auditData } = await supabase
        .from('audit_logs')
        .select('*')
        .or(`actor_id.eq.${userId},record_id.eq.${userId}`)
        .order('created_at', { ascending: false })
        .limit(6);

      // Company access & per-user permissions
      let companyAccess: string[] = [];
      let userPermissions: string[] = [];
      try {
        const [{ data: compRows }, { data: permRows }] = await Promise.all([
          supabase
            .from('user_company_access')
            .select('is_active, companies(slug)')
            .eq('user_id', userId)
            .eq('is_active', true),
          supabase
            .from('user_permissions')
            .select('is_active, expires_at, permissions(code, name)')
            .eq('user_id', userId)
            .eq('is_active', true),
        ]);
        companyAccess = (compRows || [])
          .map((r: any) => {
            const c = Array.isArray(r.companies) ? r.companies[0] : r.companies;
            return String(c?.slug || '').toLowerCase().trim();
          })
          .filter(Boolean);
        const now = Date.now();
        userPermissions = (permRows || [])
          .filter((r: any) => !r.expires_at || new Date(r.expires_at).getTime() > now)
          .map((r: any) => {
            const p = Array.isArray(r.permissions) ? r.permissions[0] : r.permissions;
            return String(p?.code || p?.name || '').trim();
          })
          .filter(Boolean);
      } catch {
        // Graceful fallback
      }

      const userItem: AdminUserListItem = {
        id: profile.id,
        email: profile.email || null,
        first_name: profile.first_name || null,
        last_name: profile.last_name || null,
        display_name: profile.display_name || null,
        phone: profile.phone || null,
        job_title: profile.job_title || null,
        status: profile.status || 'active',
        created_at: profile.created_at,
        updated_at: profile.updated_at,
        roles,
        company_access: companyAccess,
        user_permissions: userPermissions,
        workforce: wfData ? { id: wfData.id, trade: wfData.trade, workforce_code: wfData.workforce_code } : null,
      };

      return {
        profile: userItem,
        recentAuditLogs: (auditData as AuditLogEntry[]) || [],
      };
    } catch (err) {
      console.error('[AdminService] Error loading user details:', err);
      throw err;
    }
  }



  static async updateUserProfile(
    userId: string,
    updates: {
      first_name?: string;
      last_name?: string;
      display_name?: string;
      job_title?: string;
    }
  ): Promise<void> {
    if (!isSupabaseConfigured) return;

    try {
      let handledViaEdge = false;
      try {
        await callAdminManageUser('update_profile', {
          user_id: userId,
          ...(updates.first_name !== undefined ? { first_name: updates.first_name.trim() } : {}),
          ...(updates.last_name !== undefined ? { last_name: updates.last_name.trim() } : {}),
          ...(updates.job_title !== undefined ? { job_title: updates.job_title.trim() } : {}),
        });
        handledViaEdge = true;
      } catch (edgeErr: any) {
        const msg = edgeErr?.message || '';
        if (!msg.includes('Unable to reach')) {
          throw edgeErr;
        }
      }

      if (!handledViaEdge) {
        const { data: currentProfile } = await supabase
          .from('profiles')
          .select('first_name, last_name, display_name, job_title')
          .eq('id', userId)
          .maybeSingle();

        const directUpdates: Record<string, unknown> = {
          updated_at: new Date().toISOString(),
        };

        if (updates.first_name !== undefined) directUpdates.first_name = updates.first_name.trim();
        if (updates.last_name !== undefined) directUpdates.last_name = updates.last_name.trim();

        if (updates.first_name !== undefined || updates.last_name !== undefined) {
          const nextFirst = updates.first_name !== undefined ? updates.first_name.trim() : (currentProfile?.first_name ?? '');
          const nextLast = updates.last_name !== undefined ? updates.last_name.trim() : (currentProfile?.last_name ?? '');
          directUpdates.display_name = [nextFirst, nextLast].filter(Boolean).join(' ');
        } else if (updates.display_name !== undefined) {
          directUpdates.display_name = updates.display_name.trim();
        }

        if (updates.job_title !== undefined) directUpdates.job_title = updates.job_title.trim();

        const { error: updateError } = await supabase
          .from('profiles')
          .update(directUpdates)
          .eq('id', userId);

        if (updateError) {
          throw new Error(updateError.message || 'Failed to update user profile in database.');
        }

        const oldVals = currentProfile
          ? {
              first_name: currentProfile.first_name,
              last_name: currentProfile.last_name,
              display_name: currentProfile.display_name,
              job_title: currentProfile.job_title,
            }
          : undefined;

        const newVals = {
          ...oldVals,
          ...directUpdates,
        };

        await AuditLogger.log({
          action: 'admin.user_profile_updated',
          module: 'administration',
          tableName: 'profiles',
          recordId: userId,
          oldValues: oldVals,
          newValues: newVals,
        });
      }
    } catch (err) {
      console.error('[AdminService] Error updating user profile:', err);
      throw err;
    }
  }



  static async updateUserStatus(
    userId: string,
    newStatus: 'active' | 'inactive' | 'suspended' | 'pending'
  ): Promise<{ success: boolean; newStatus: string }> {
    if (!isSupabaseConfigured) {
      throw new Error('Supabase is not configured.');
    }

    let success = false;
    let oldStatus = 'pending';
    let errorMessage: string | null = null;

    // 1. Primary path: admin-manage-user Edge Function (updates profiles + Auth ban_duration + email_confirm atomically)
    try {
      const edgeRes = await callAdminManageUser<{
        success?: boolean;
        oldValues?: { status?: string };
        newValues?: { status?: string };
      }>('update_status', {
        user_id: userId,
        status: newStatus,
      });
      if (edgeRes?.success) {
        success = true;
        oldStatus = edgeRes.oldValues?.status || oldStatus;
      }
    } catch (edgeErr: any) {
      const msg = edgeErr?.message || '';
      if (!msg.includes('Unable to reach')) {
        throw edgeErr;
      }
      console.warn('[AdminService] Edge Function unavailable for update_status; trying database RPC.');
    }

    // 2. Secondary path: Database RPC admin_update_user_status
    if (!success) {
      try {
        const { data: rpcData, error: rpcError } = await supabase.rpc('admin_update_user_status', {
          p_user_id: userId,
          p_status: newStatus,
        });

        if (!rpcError && rpcData && typeof rpcData === 'object' && (rpcData as any).success) {
          success = true;
          oldStatus = (rpcData as any).old_status || oldStatus;
        } else if (
          rpcError &&
          !rpcError.message.includes('admin_update_user_status') &&
          !rpcError.message.includes('not found') &&
          !rpcError.message.includes('schema cache') &&
          rpcError.code !== 'PGRST202'
        ) {
          throw new Error(rpcError.message);
        }
      } catch (rpcErr: any) {
        if (
          rpcErr.message &&
          !rpcErr.message.includes('not found') &&
          !rpcErr.message.includes('admin_update_user_status') &&
          !rpcErr.message.includes('schema cache') &&
          rpcErr.code !== 'PGRST202'
        ) {
          throw rpcErr;
        }
        console.warn('[AdminService] RPC admin_update_user_status unavailable; using direct profiles table update:', rpcErr?.message);
      }
    }

    // 3. Direct profiles table update with RLS (profiles_update_policy)
    if (!success) {
      const { data: currentProfile } = await supabase
        .from('profiles')
        .select('status')
        .eq('id', userId)
        .maybeSingle();

      if (currentProfile?.status) {
        oldStatus = currentProfile.status;
      }

      const { error: directError } = await supabase
        .from('profiles')
        .update({
          status: newStatus,
          updated_at: new Date().toISOString(),
        })
        .eq('id', userId);

      if (directError) {
        console.error('[AdminService] Direct status update error:', directError);
        throw new Error(directError.message || errorMessage || 'Failed to update user status in the database.');
      }
      success = true;
    }

    // 3. Record audit event in append-only audit trail
    try {
      await AuditLogger.log({
        action: 'admin.user_status_changed',
        module: 'administration',
        tableName: 'profiles',
        recordId: userId,
        oldValues: { status: oldStatus },
        newValues: { status: newStatus },
      });
    } catch (auditErr) {
      console.warn('[AdminService] Audit log write warning (non-fatal):', auditErr);
    }

    return { success: true, newStatus };
  }


  static async assignUserRole(
    userId: string,
    roleId: string,
    explicitRoleSlug?: string
  ): Promise<void> {
    if (!isSupabaseConfigured) return;

    try {
      let roleSlug = explicitRoleSlug;
      let roleName = explicitRoleSlug || '';

      if (!roleSlug) {
        const { data: roleInfo, error: roleError } = await supabase
          .from('roles')
          .select('name, slug')
          .eq('id', roleId)
          .single();

        if (roleError) throw roleError;
        roleSlug = roleInfo?.slug;
        roleName = roleInfo?.name || roleSlug || '';
      }

      if (!roleSlug) {
        throw new Error('The selected role could not be found.');
      }

      // All role assignments MUST execute through the server-authorized Edge Function
      // so leadership/admin/scoped-Rehab governance boundaries cannot be bypassed on the client.
      await callAdminManageUser('assign_role', {
        user_id: userId,
        role_slug: roleSlug,
      });

      try {
        await AuditLogger.log({
          action: 'admin.role_assigned',
          module: 'administration',
          tableName: 'user_roles',
          recordId: `${userId}_${roleId}`,
          newValues: {
            user_id: userId,
            role_id: roleId,
            role_slug: roleSlug,
            role_name: roleName,
          },
        });
      } catch (auditErr) {
        console.warn('[AdminService] Audit log write warning (non-fatal):', auditErr);
      }
    } catch (err) {
      console.error('[AdminService] Error assigning role:', err);
      throw err;
    }
  }



  static async removeUserRole(
    userId: string,
    roleId: string,
    roleSlug?: string
  ): Promise<void> {
    if (!isSupabaseConfigured) return;

    try {
      let targetSlug = roleSlug;

      if (!targetSlug) {
        const { data: roleData, error: roleError } = await supabase
          .from('roles')
          .select('slug, name')
          .eq('id', roleId)
          .single();

        if (roleError) throw roleError;
        targetSlug = roleData?.slug;
      }

      if (!targetSlug) {
        throw new Error('The selected role could not be found.');
      }

      await callAdminManageUser('remove_role', {
        user_id: userId,
        role_slug: targetSlug,
      });

      try {
        await AuditLogger.log({
          action: 'admin.role_removed',
          module: 'administration',
          tableName: 'user_roles',
          recordId: `${userId}_${roleId}`,
          oldValues: {
            user_id: userId,
            role_id: roleId,
            role_slug: targetSlug,
          },
        });
      } catch (auditErr) {
        console.warn('[AdminService] Audit log write warning (non-fatal):', auditErr);
      }
    } catch (err) {
      console.error('[AdminService] Error removing role:', err);
      throw err;
    }
  }

  static async setUserCompanyAccess(
    userId: string,
    companySlug: 'davejoe_interiors' | 'rehab_global',
    active: boolean
  ): Promise<void> {
    if (!isSupabaseConfigured) {
      throw new Error('Supabase is not configured.');
    }
    await callAdminManageUser(active ? 'grant_company_access' : 'revoke_company_access', {
      user_id: userId,
      company_slug: companySlug,
    });
  }

  static async setUserPermission(
    userId: string,
    permissionCode: string,
    active: boolean,
    reason?: string
  ): Promise<void> {
    if (!isSupabaseConfigured) {
      throw new Error('Supabase is not configured.');
    }
    await callAdminManageUser(active ? 'assign_user_permission' : 'remove_user_permission', {
      user_id: userId,
      permission_code: permissionCode,
      ...(reason ? { reason } : {}),
    });
  }


  // ============================================================================
  // 3. ROLES & PERMISSIONS
  // ============================================================================
  static async getRoles(): Promise<AdminRoleItem[]> {
    if (!isSupabaseConfigured) return [];

    try {
      const { data: roles, error } = await supabase
        .from('roles')
        .select('*')
        .order('name', { ascending: true });

      if (error) throw error;
      if (!roles || roles.length === 0) return [];

      // Query user assignment counts per role
      const { data: userRoles } = await supabase
        .from('user_roles')
        .select('role_id');

      const countMap: Record<string, number> = {};
      if (userRoles) {
        for (const ur of userRoles) {
          countMap[ur.role_id] = (countMap[ur.role_id] || 0) + 1;
        }
      }

      const systemRoles = [
        'admin',
        'management',
        'executive_director',
        'supervisor',
        'artisan',
        'technical',
        'procurement',
        'accounts',
        'social_media_manager',
        'crm_sales',
        'client_partner',
        'rehab_inventory_cs',
        'rehab_machine_operator',
      ];

      return roles.map((r) => ({
        id: r.id,
        slug: r.slug,
        name: r.name,
        description: r.description || null,
        created_at: r.created_at,
        is_system_role: systemRoles.includes(r.slug.toLowerCase().trim()),
        assigned_users_count: countMap[r.id] || 0,
      }));
    } catch (err) {
      console.error('[AdminService] Error loading roles:', err);
      throw err;
    }
  }

  /**
   * Creates a new administrative or operational role in public.roles
   */
  static async createRole(params: {
    name: string;
    slug?: string;
    description?: string;
  }): Promise<{ success: boolean; data?: AdminRoleItem; error: string | null }> {
    if (!isSupabaseConfigured) {
      return { success: false, error: 'Database is not configured.' };
    }

    try {
      await ensureValidSession();
      const roleName = params.name.trim();
      if (!roleName) {
        return { success: false, error: 'Role name is required.' };
      }

      const roleSlug = (params.slug || roleName)
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9_]/g, '_')
        .replace(/__+/g, '_');

      // Check if role slug already exists
      const { data: existing } = await supabase
        .from('roles')
        .select('id, slug')
        .eq('slug', roleSlug)
        .maybeSingle();

      if (existing) {
        return { success: false, error: `A role with identifier "${roleSlug}" already exists.` };
      }

      const { data, error } = await supabase
        .from('roles')
        .insert({
          name: roleName,
          slug: roleSlug,
          description: params.description?.trim() || null,
        })
        .select('*')
        .single();

      if (error) {
        return { success: false, error: error.message };
      }

      return {
        success: true,
        data: {
          id: data.id,
          slug: data.slug,
          name: data.name,
          description: data.description,
          created_at: data.created_at,
          is_system_role: false,
          assigned_users_count: 0,
        },
        error: null,
      };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to create role.' };
    }
  }

  /**
   * Updates role details in public.roles
   */
  static async updateRole(
    roleId: string,
    params: {
      name?: string;
      description?: string;
    }
  ): Promise<{ success: boolean; error: string | null }> {
    if (!isSupabaseConfigured) {
      return { success: false, error: 'Database is not configured.' };
    }

    try {
      await ensureValidSession();
      const updatePayload: any = {};
      if (params.name) updatePayload.name = params.name.trim();
      if (params.description !== undefined) updatePayload.description = params.description?.trim() || null;

      const { error } = await supabase
        .from('roles')
        .update(updatePayload)
        .eq('id', roleId);

      if (error) return { success: false, error: error.message };
      return { success: true, error: null };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to update role.' };
    }
  }

  static async getRolePermissions(roleId: string): Promise<string[]> {
    if (!isSupabaseConfigured) return [];

    try {
      const { data, error } = await supabase
        .from('role_permissions')
        .select('permission_id, permissions(name, code)')
        .eq('role_id', roleId);

      if (error) throw error;
      if (!data) return [];

      const perms = new Set<string>();
      for (const item of data as any[]) {
        if (item.permissions?.name) {
          perms.add(String(item.permissions.name));
        }
        if (item.permissions?.code) {
          perms.add(String(item.permissions.code));
        }
      }
      return Array.from(perms);
    } catch (err) {
      console.error('[AdminService] Error loading role permissions:', err);
      throw err;
    }
  }

  static async getAllPermissions(): Promise<{
    all: AdminPermissionItem[];
    byModule: Record<string, AdminPermissionItem[]>;
  }> {
    if (!isSupabaseConfigured) return { all: [], byModule: {} };

    try {
      const { data: permissions, error } = await supabase
        .from('permissions')
        .select('*')
        .order('module', { ascending: true })
        .order('name', { ascending: true });

      if (error) throw error;
      if (!permissions) return { all: [], byModule: {} };

      const byModule: Record<string, AdminPermissionItem[]> = {};
      for (const p of permissions) {
        const mod = p.module || 'general';
        if (!byModule[mod]) byModule[mod] = [];
        byModule[mod].push(p);
      }

      return {
        all: permissions,
        byModule,
      };
    } catch (err) {
      console.error('[AdminService] Error loading all permissions:', err);
      throw err;
    }
  }


  static async assignRolePermission(
    roleId: string,
    permissionId: string,
    roleSlug?: string,
    permissionName?: string
  ): Promise<void> {
    if (!isSupabaseConfigured) return;

    try {
      let handledViaEdge = false;
      try {
        await callAdminManageUser('assign_role_permission', {
          role_id: roleId,
          permission_id: permissionId,
          role_slug: roleSlug,
          permission_name: permissionName,
        });
        handledViaEdge = true;
      } catch (edgeErr: any) {
        const msg = edgeErr?.message || '';
        if (!msg.includes('Unable to reach')) {
          throw edgeErr;
        }
        console.warn('[AdminService] Edge Function unavailable for assign_role_permission; falling back to RLS insert.');
      }

      if (!handledViaEdge) {
        const { data: existing, error: checkError } = await supabase
          .from('role_permissions')
          .select('role_id, permission_id')
          .eq('role_id', roleId)
          .eq('permission_id', permissionId)
          .maybeSingle();

        if (checkError) {
          console.error('[AdminService] Direct role_permissions check error:', checkError);
          throw checkError;
        }

        if (!existing) {
          const { error: insertError } = await supabase
            .from('role_permissions')
            .insert({
              role_id: roleId,
              permission_id: permissionId,
            });

          if (insertError && insertError.code !== '23505') {
            console.error('[AdminService] Direct role_permissions insert error:', insertError);
            throw new Error(insertError.message || 'Failed to assign role permission.');
          }
        }

        try {
          await AuditLogger.log({
            action: 'admin.role_permission_assigned',
            module: 'administration',
            tableName: 'role_permissions',
            recordId: `${roleId}_${permissionId}`,
            newValues: {
              role_id: roleId,
              permission_id: permissionId,
              role_slug: roleSlug,
              permission_name: permissionName,
            },
          });
        } catch (auditErr) {
          console.warn('[AdminService] Audit log write warning (non-fatal):', auditErr);
        }
      }
    } catch (err) {
      console.error('[AdminService] Error assigning role permission:', err);
      throw err;
    }
  }



  static async removeRolePermission(
    roleId: string,
    permissionId: string,
    roleSlug?: string,
    permissionName?: string
  ): Promise<void> {
    if (!isSupabaseConfigured) return;

    try {
      let handledViaEdge = false;
      try {
        await callAdminManageUser('remove_role_permission', {
          role_id: roleId,
          permission_id: permissionId,
          role_slug: roleSlug,
          permission_name: permissionName,
        });
        handledViaEdge = true;
      } catch (edgeErr: any) {
        const msg = edgeErr?.message || '';
        if (!msg.includes('Unable to reach')) {
          throw edgeErr;
        }
        console.warn('[AdminService] Edge Function unavailable for remove_role_permission; falling back to RLS delete.');
      }

      if (!handledViaEdge) {
        const { error: deleteError } = await supabase
          .from('role_permissions')
          .delete()
          .eq('role_id', roleId)
          .eq('permission_id', permissionId);

        if (deleteError) {
          console.error('[AdminService] Direct role_permissions delete error:', deleteError);
          throw new Error(deleteError.message || 'Failed to remove role permission.');
        }

        try {
          await AuditLogger.log({
            action: 'admin.role_permission_removed',
            module: 'administration',
            tableName: 'role_permissions',
            recordId: `${roleId}_${permissionId}`,
            oldValues: {
              role_id: roleId,
              permission_id: permissionId,
              role_slug: roleSlug,
              permission_name: permissionName,
            },
          });
        } catch (auditErr) {
          console.warn('[AdminService] Audit log write warning (non-fatal):', auditErr);
        }
      }
    } catch (err) {
      console.error('[AdminService] Error removing role permission:', err);
      throw err;
    }
  }

  // ============================================================================
  // 4. AUDIT LOGS (READ-ONLY)
  // ============================================================================
  static async getAuditLogs(params?: {
    search?: string;
    module?: string;
    action?: string;
    dateFrom?: string;
    dateTo?: string;
    page?: number;
    limit?: number;
  }): Promise<{ logs: AuditLogEntry[]; totalCount: number }> {
    if (!isSupabaseConfigured) return { logs: [], totalCount: 0 };

    const page = params?.page || 1;
    const limit = params?.limit || 20;
    const from = (page - 1) * limit;
    const to = from + limit - 1;

    try {
      let query = supabase
        .from('audit_logs')
        .select('*', { count: 'exact' });

      if (params?.module && params.module !== 'all') {
        query = query.eq('module', params.module);
      }

      if (params?.action && params.action !== 'all') {
        query = query.eq('action', params.action);
      }

      if (params?.dateFrom) {
        query = query.gte('created_at', params.dateFrom);
      }

      if (params?.dateTo) {
        // End of the day
        query = query.lte('created_at', `${params.dateTo}T23:59:59.999Z`);
      }

      if (params?.search && params.search.trim()) {
        const term = `%${params.search.trim()}%`;
        query = query.or(
          `action.ilike.${term},module.ilike.${term},record_id.ilike.${term},table_name.ilike.${term}`
        );
      }

      query = query.order('created_at', { ascending: false }).range(from, to);

      const { data: logs, count, error } = await query;
      if (error) throw error;
      if (!logs || logs.length === 0) return { logs: [], totalCount: 0 };

      // Enrich logs with actor name/email if actor_id present
      const actorIds = Array.from(
        new Set(logs.map((l) => l.actor_id).filter(Boolean))
      ) as string[];

      let profilesMap: Record<string, { name: string; email: string }> = {};
      if (actorIds.length > 0) {
        const { data: actors } = await supabase
          .from('profiles')
          .select('id, display_name, email')
          .in('id', actorIds);

        if (actors) {
          for (const a of actors) {
            profilesMap[a.id] = {
              name: a.display_name || a.email?.split('@')[0] || 'User',
              email: a.email || '',
            };
          }
        }
      }

      const enrichedLogs: AuditLogEntry[] = logs.map((l) => ({
        ...l,
        actor_name: l.actor_id ? profilesMap[l.actor_id]?.name || null : 'System / Automated',
        actor_email: l.actor_id ? profilesMap[l.actor_id]?.email || null : null,
      }));

      return {
        logs: enrichedLogs,
        totalCount: count || enrichedLogs.length,
      };
    } catch (err) {
      console.error('[AdminService] Error loading audit logs:', err);
      throw err;
    }
  }

  static async getAuditLogModulesAndActions(): Promise<{
    modules: string[];
    actions: string[];
  }> {
    if (!isSupabaseConfigured) return { modules: [], actions: [] };

    try {
      const { data, error } = await supabase
        .from('audit_logs')
        .select('module, action')
        .order('created_at', { ascending: false })
        .limit(200);

      if (error) throw error;
      if (!data) return { modules: [], actions: [] };

      const modules = Array.from(new Set(data.map((d) => d.module).filter(Boolean)));
      const actions = Array.from(new Set(data.map((d) => d.action).filter(Boolean)));

      return { modules, actions };
    } catch {
      return {
        modules: ['authentication', 'authorization', 'administration', 'projects', 'workforce', 'materials', 'finance'],
        actions: ['auth.login_success', 'auth.logout', 'admin.user_profile_updated', 'admin.user_status_changed', 'admin.role_assigned'],
      };
    }
  }
}
