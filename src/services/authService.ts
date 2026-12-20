import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { normalizeCompanySlug } from '../lib/company';
import type { User, Session } from '@supabase/supabase-js';
import { validateEmail, validatePassword, sanitizeString } from '../lib/validation';
import { AuditLogger } from '../lib/audit';
import { ensureValidSession, isJwtExpiredError } from '../lib/authSession';

export interface UserProfile {
  id: string;
  email?: string;
  first_name?: string;
  last_name?: string;
  display_name?: string;
  status?: string;
  job_title?: string;
  avatar_url?: string;
  created_at?: string;
}

export type StandardRoleKey =
  | 'management'
  | 'executive_director'
  | 'admin'
  | 'technical'
  | 'supervisor'
  | 'procurement'
  | 'accounts'
  | 'artisan'
  | 'social_media_manager'
  | 'crm_sales'
  | 'client_partner'
  | 'rehab_inventory_cs'
  | 'rehab_machine_operator';


export interface RoleConfig {
  key: StandardRoleKey;
  label: string;
  route: string;
  aliases: string[];
}

export const ROLE_CONFIGS: Record<StandardRoleKey, RoleConfig> = {
  management: {
    key: 'management',
    label: 'Management / CEO',
    route: '/management',
    aliases: ['management', 'ceo', 'management / ceo', 'managing_director'],
  },
  executive_director: {
    key: 'executive_director',
    label: 'Executive Director — Business Operations & Strategy',
    route: '/executive',
    aliases: [
      'executive_director',
      'executive director',
      'executive',
      'director',
      'executive director — business operations & strategy',
      'executive director - business operations & strategy',
      'executive director, business operations & strategy',
      'business operations & strategy',
      'business operations and strategy',
      'operations & strategy',
      'executive_director_business_operations_strategy',
    ],
  },
  admin: {
    key: 'admin',
    label: 'Admin / Client & Workforce Coordinator',
    route: '/admin',
    aliases: ['admin', 'administrator', 'coordinator', 'admin / client & workforce coordinator', 'workforce coordinator'],
  },
  technical: {
    key: 'technical',
    label: 'Technical Inspection & QC Officer',
    route: '/technical',
    aliases: ['technical', 'qc', 'qc officer', 'inspection', 'technical inspection & qc officer', 'quality_control'],
  },
  supervisor: {
    key: 'supervisor',
    label: 'Site Supervisor',
    route: '/supervisor',
    aliases: ['supervisor', 'site supervisor', 'site_supervisor', 'site_engineer'],
  },
  procurement: {
    key: 'procurement',
    label: 'Procurement & Logistics',
    route: '/procurement',
    aliases: ['procurement', 'logistics', 'procurement & logistics', 'procurement_logistics', 'supply_chain'],
  },
  accounts: {
    key: 'accounts',
    label: 'Accounts',
    route: '/accounts',
    aliases: ['accounts', 'accountant', 'finance', 'accounting'],
  },
  artisan: {
    key: 'artisan',
    label: 'Artisan / Workforce',
    route: '/artisan',
    aliases: ['artisan', 'workforce', 'artisan / workforce', 'worker', 'contractor'],

    },
  social_media_manager: {
    key: 'social_media_manager',
    label: 'Social Media Manager',
    route: '/social-media',
    aliases: [
      'social_media_manager',
      'social media manager',
      'social media',
    ],
  },
  crm_sales: {
    key: 'crm_sales',
    label: 'CRM Sales & Business Development',
    route: '/crm',
    aliases: ['crm_sales', 'crm sales', 'sales', 'business development', 'sales representative'],
  },
  client_partner: {
    key: 'client_partner',
    label: 'Client / Project Partner',
    route: '/client-portal/dashboard',
    aliases: [
      'client_partner',
      'client / project partner',
      'client',
      'project_partner',
      'project partner',
      'main_contractor_portal',
    ],
  },
  rehab_inventory_cs: {
    key: 'rehab_inventory_cs',
    label: 'Rehab Factory Inventory & CS Officer',
    route: '/rehab/inventory-service',
    aliases: [
      'rehab_inventory_cs',
      'rehab factory inventory & cs officer',
      'factory inventory & customer service officer',
      'rehab inventory & customer service',
      'rehab_inventory',
      'rehab_cs',
    ],
  },
  rehab_machine_operator: {
    key: 'rehab_machine_operator',
    label: 'Rehab Machine Operator',
    route: '/rehab/operator',
    aliases: [
      'rehab_machine_operator',
      'rehab machine operator',
      'machine operator',
      'rehab_operator',
      'factory operator',
    ],
  },
};

/**
 * Normalizes any string representation of a role to its StandardRoleKey
 */
export function normalizeRoleKey(roleInput: string | null | undefined): StandardRoleKey | null {
  if (!roleInput) return null;
  const rawClean = roleInput.trim().toLowerCase();
  const cleaned = rawClean.replace(/[-_—–]/g, ' ').replace(/\s+/g, ' ');

  // Direct exact slug checks first
  const normalizedSlug = rawClean.replace(/[-]/g, '_');
  if (normalizedSlug === 'executive_director') return 'executive_director';
  if (normalizedSlug === 'management') return 'management';
  if (normalizedSlug === 'admin') return 'admin';
  if (normalizedSlug === 'supervisor') return 'supervisor';
  if (normalizedSlug === 'artisan') return 'artisan';
  if (normalizedSlug === 'technical') return 'technical';
  if (normalizedSlug === 'procurement') return 'procurement';
  if (normalizedSlug === 'accounts') return 'accounts';
  if (normalizedSlug === 'social_media_manager') return 'social_media_manager';
  if (normalizedSlug === 'crm_sales') return 'crm_sales';
  if (normalizedSlug === 'client_partner') return 'client_partner';
  if (normalizedSlug === 'rehab_inventory_cs') return 'rehab_inventory_cs';
  if (normalizedSlug === 'rehab_machine_operator') return 'rehab_machine_operator';

  for (const [key, config] of Object.entries(ROLE_CONFIGS) as [StandardRoleKey, RoleConfig][]) {
    if (cleaned === key.replace(/_/g, ' ') || cleaned === config.label.toLowerCase()) {
      return key;
    }
    for (const alias of config.aliases) {
      if (cleaned === alias.toLowerCase().replace(/[-_—–]/g, ' ').replace(/\s+/g, ' ')) {
        return key;
      }
    }
  }

  // Substring checks: Prioritize executive director before management/ceo to avoid collision
  if (
    cleaned.includes('executive director') ||
    cleaned.includes('business operations') ||
    (cleaned.includes('operations') && cleaned.includes('strategy')) ||
    cleaned.includes('executive')
  ) {
    return 'executive_director';
  }
  if (cleaned.includes('ceo') || cleaned.includes('management') || cleaned.includes('managing director')) return 'management';
  if (cleaned.includes('rehab') && (cleaned.includes('machine') || cleaned.includes('operator'))) return 'rehab_machine_operator';
  if (cleaned.includes('rehab') && (cleaned.includes('inventory') || cleaned.includes('customer service') || cleaned.includes('cs'))) return 'rehab_inventory_cs';
  if (cleaned.includes('machine operator')) return 'rehab_machine_operator';
  if (cleaned.includes('admin') || cleaned.includes('coordinator')) return 'admin';
  if (cleaned.includes('qc') || cleaned.includes('inspection') || cleaned.includes('technical')) return 'technical';
  if (cleaned.includes('supervisor')) return 'supervisor';
  if (cleaned.includes('procurement') || cleaned.includes('logistics')) return 'procurement';
  if (cleaned.includes('account') || cleaned.includes('finance')) return 'accounts';
  if (cleaned.includes('artisan') || cleaned.includes('workforce')) return 'artisan';
  if (cleaned.includes('social media')) return 'social_media_manager';
  if (cleaned.includes('crm') || cleaned.includes('business development') || cleaned.includes('sales representative')) return 'crm_sales';
  if (cleaned.includes('client partner') || cleaned.includes('project partner') || cleaned === 'client') return 'client_partner';

  return null;
}

/**
 * Compares selected UI role against authoritative database-assigned roles
 */
export function verifyRoleMatch(selectedRole: string, assignedRoles: string[]): boolean {
  const selectedKey = normalizeRoleKey(selectedRole);
  if (!selectedKey) return false;

  return assignedRoles.some((assigned) => {
    const assignedKey = normalizeRoleKey(assigned);
    return assignedKey === selectedKey;
  });
}

/**
 * Resolves the dashboard role from database-assigned roles.
 * A login-page selection is only a preference: it can never grant a role.
 * If the requested role is absent, fall back to another role the account
 * actually holds so a stale/wrong dropdown choice cannot block authentication.
 */
const LOGIN_ROLE_PRIORITY: StandardRoleKey[] = [
  'management',
  'executive_director',
  'admin',
  'technical',
  'supervisor',
  'procurement',
  'accounts',
  'rehab_inventory_cs',
  'rehab_machine_operator',
  'artisan',
  'social_media_manager',
  'crm_sales',
  'client_partner',
];

export function resolveLoginRoleKey(
  requestedRole: string | null | undefined,
  assignedRoles: string[],
): StandardRoleKey | null {
  const authorizedKeys = new Set(
    assignedRoles
      .map((role) => normalizeRoleKey(role))
      .filter((role): role is StandardRoleKey => role !== null),
  );
  const requestedKey = normalizeRoleKey(requestedRole);

  if (requestedKey && authorizedKeys.has(requestedKey)) {
    return requestedKey;
  }

  return LOGIN_ROLE_PRIORITY.find((role) => authorizedKeys.has(role)) || null;
}

/**
 * Get route for a given role
 */
export function getRouteForRole(roleInput: string): string {
  const key = normalizeRoleKey(roleInput);
  if (key && ROLE_CONFIGS[key]) {
    return ROLE_CONFIGS[key].route;
  }
  return '/login';
}

export interface UserRoleRecord {
  roleId: string;
  roleName: string;
  roleSlug: string;
}

export interface RoleDiagnosticReport {
  userId: string;
  userRolesQuery: {
    attempted: string;
    rowCount: number;
    error: any;
    columnsFound: string[];
    sampleData?: any;
  };
  rolesQuery: {
    attempted: string;
    rowCount: number;
    error: any;
    sampleData?: any;
  };
  profilesQuery: {
    attempted: string;
    found: boolean;
    error: any;
    roleFieldsDetected: Record<string, any>;
  };
  classification:
    | 'SUCCESS'
    | 'A_NO_ROWS'
    | 'B_RLS_ERROR'
    | 'C_INCORRECT_RELATIONSHIP'
    | 'D_USER_ID_MISSING'
    | 'E_WRONG_FIELD'
    | 'F_UNEXPECTED_NAME';
  explanation: string;
}

export class AuthService {
  /**
   * Diagnostic logger for authentication and role resolution
   */
  static logDiagnostics(report: RoleDiagnosticReport) {
    const isError = report.classification !== 'SUCCESS';
    const headerStyle = isError
      ? 'background: #EF4444; color: white; padding: 2px 6px; border-radius: 4px; font-weight: bold;'
      : 'background: #18b892; color: white; padding: 2px 6px; border-radius: 4px; font-weight: bold;';

    console.groupCollapsed(
      `%c[Davejoe Auth Diagnostics] %c${report.classification}: ${report.explanation}`,
      headerStyle,
      'color: #1e293b; font-weight: 600;'
    );
    console.log('User ID:', report.userId);
    console.log('Step 1 - public.user_roles query:', report.userRolesQuery);
    console.log('Step 2 - public.roles query:', report.rolesQuery);
    console.log('Step 3 - public.profiles query:', report.profilesQuery);
    console.log('Classification:', report.classification);
    console.log('Diagnostic Details:', report.explanation);
    console.groupEnd();
  }

  /**
   * Fetches user profile from profiles table
   */
  static async getProfile(userId: string): Promise<UserProfile | null> {
    try {
      let { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (error && isJwtExpiredError(error)) {
        console.warn('[AuthService] getProfile detected expired JWT. Attempting session refresh...');
        const { session: refreshedSession } = await ensureValidSession();
        if (refreshedSession) {
          const retry = await supabase
            .from('profiles')
            .select('*')
            .eq('id', userId)
            .maybeSingle();
          data = retry.data;
          error = retry.error;
        }
      }

      if (error) {
        console.warn('[Davejoe Auth Diagnostics] Could not fetch profile for user', userId, error);
        return null;
      }
      return data as UserProfile;
    } catch (err) {
      console.warn('[Davejoe Auth Diagnostics] Error querying profile:', err);
      return null;
    }
  }

  /**
   * Fetches available roles directly from Supabase public.roles table,
   * falling back to standard configured roles if RLS restricts unauthenticated read.
   */
  static async getAvailableRoles(): Promise<{ id: string; name: string; slug: string }[]> {
    try {
      const { data, error } = await supabase
        .from('roles')
        .select('id, name, slug')
        .order('name');

      if (!error && data && data.length > 0) {
        return data.map((r: any) => ({
          id: String(r.id),
          name: String(r.name || r.slug),
          slug: String(r.slug || r.name).toLowerCase(),
        }));
      }
    } catch (err) {
      console.warn('[AuthService] Could not fetch public.roles from Supabase, using defaults:', err);
    }

    // Default canonical Supabase roles fallback
    return [
      { id: '1', name: 'Management / CEO', slug: 'management' },
      { id: '2', name: 'Admin / Client & Workforce Coordinator', slug: 'admin' },
      { id: '3', name: 'Technical Inspection & QC Officer', slug: 'technical' },
      { id: '4', name: 'Site Supervisor', slug: 'supervisor' },
      { id: '5', name: 'Procurement & Logistics', slug: 'procurement' },
      { id: '6', name: 'Accounts', slug: 'accounts' },
      { id: '7', name: 'Artisan / Workforce', slug: 'artisan' },
      { id: '8', name: 'Executive Director — Business Operations & Strategy', slug: 'executive_director' },
      { id: '9', name: 'Social Media Manager', slug: 'social_media_manager' },
      { id: '10', name: 'CRM Sales & Business Development', slug: 'crm_sales' },
      { id: '11', name: 'Client / Project Partner', slug: 'client_partner' },
      { id: '12', name: 'Rehab Factory Inventory & CS Officer', slug: 'rehab_inventory_cs' },
      { id: '13', name: 'Rehab Machine Operator', slug: 'rehab_machine_operator' },
    ];
  }

  /**
   * Authoritative retrieval of assigned roles following:
   * auth.users (user_id) -> user_roles -> roles (and profiles fallback)
   */
  static async getUserRolesDetailed(userId: string): Promise<{
    roles: UserRoleRecord[];
    assignedSlugs: string[];
    assignedNames: string[];
    diagnosticReport: RoleDiagnosticReport;
  }> {
    const report: RoleDiagnosticReport = {
      userId,
      userRolesQuery: {
        attempted: "supabase.from('user_roles').select('*').eq('user_id', userId)",
        rowCount: 0,
        error: null,
        columnsFound: [],
      },
      rolesQuery: {
        attempted: "supabase.from('roles').select('*').in('id', roleIds)",
        rowCount: 0,
        error: null,
      },
      profilesQuery: {
        attempted: "supabase.from('profiles').select('*').eq('id', userId)",
        found: false,
        error: null,
        roleFieldsDetected: {},
      },
      classification: 'A_NO_ROWS',
      explanation: 'No role records identified yet.',
    };

    if (!userId) {
      report.classification = 'D_USER_ID_MISSING';
      report.explanation = 'Authenticated user ID is missing or null.';
      this.logDiagnostics(report);
      return { roles: [], assignedSlugs: [], assignedNames: [], diagnosticReport: report };
    }

    const assignedSlugs = new Set<string>();
    const assignedNames = new Set<string>();
    const roleRecords: UserRoleRecord[] = [];
    const collectedRoleIds = new Set<string>();

    // -------------------------------------------------------------
    // Step 1: Query public.user_roles with select('*')
    // -------------------------------------------------------------
    try {
      let { data: urData, error: urErr } = await supabase
        .from('user_roles')
        .select('*')
        .eq('user_id', userId);

      if (urErr && isJwtExpiredError(urErr)) {
        console.warn('[AuthService] user_roles query detected expired JWT. Attempting session refresh...');
        const { session: refreshedSession } = await ensureValidSession();
        if (refreshedSession) {
          const retry = await supabase
            .from('user_roles')
            .select('*')
            .eq('user_id', userId);
          urData = retry.data;
          urErr = retry.error;
        }
      }

      report.userRolesQuery.error = urErr;

      if (urErr) {
        if (
          urErr.code === '42501' ||
          urErr.message?.toLowerCase().includes('row-level security') ||
          urErr.message?.toLowerCase().includes('permission denied')
        ) {
          report.classification = 'B_RLS_ERROR';
          report.explanation = `RLS Policy blocked SELECT on public.user_roles for user ${userId}: [${urErr.code}] ${urErr.message}`;
        } else {
          report.explanation = `Error querying public.user_roles: [${urErr.code}] ${urErr.message}`;
        }
      } else if (urData) {
        report.userRolesQuery.rowCount = urData.length;
        if (urData.length > 0) {
          report.userRolesQuery.sampleData = urData[0];
          report.userRolesQuery.columnsFound = Object.keys(urData[0]);

          for (const row of urData as Record<string, any>[]) {
            if (row.role_id) collectedRoleIds.add(String(row.role_id));
            if (row.role_slug) assignedSlugs.add(String(row.role_slug));
            if (row.slug) assignedSlugs.add(String(row.slug));
            if (row.role_name) assignedNames.add(String(row.role_name));
            if (row.name) assignedNames.add(String(row.name));
            if (row.role && typeof row.role === 'string') {
              assignedSlugs.add(row.role);
            }
          }
        }
      }
    } catch (err) {
      report.userRolesQuery.error = err;
    }

    // Also attempt embedded PostgREST relation if possible
    try {
      const { data: joinData, error: joinErr } = await supabase
        .from('user_roles')
        .select('role_id, roles(id, name, slug)')
        .eq('user_id', userId);

      if (joinErr) {
        if (joinErr.code === 'PGRST200') {
          if (report.classification !== 'B_RLS_ERROR') {
            report.classification = 'C_INCORRECT_RELATIONSHIP';
            report.explanation = `PostgREST relationship not found: user_roles -> roles [${joinErr.code}]. Using direct query fallback.`;
          }
        }
      } else if (joinData && joinData.length > 0) {
        for (const item of joinData as any[]) {
          if (item.roles) {
            const r = item.roles;
            if (r.slug) assignedSlugs.add(r.slug);
            if (r.name) assignedNames.add(r.name);
            if (r.id) {
              roleRecords.push({
                roleId: r.id,
                roleName: r.name || r.slug,
                roleSlug: r.slug || r.name,
              });
            }
          }
        }
      }
    } catch {
      // Direct roles query handles resolution
    }

    // -------------------------------------------------------------
    // Step 2: Query public.roles directly for all collected role_ids
    // -------------------------------------------------------------
    if (collectedRoleIds.size > 0) {
      try {
        const { data: rolesData, error: rolesErr } = await supabase
          .from('roles')
          .select('*')
          .in('id', Array.from(collectedRoleIds));

        report.rolesQuery.error = rolesErr;

        if (rolesErr) {
          if (
            rolesErr.code === '42501' ||
            rolesErr.message?.toLowerCase().includes('row-level security') ||
            rolesErr.message?.toLowerCase().includes('permission denied')
          ) {
            report.classification = 'B_RLS_ERROR';
            report.explanation = `RLS Policy blocked SELECT on public.roles: [${rolesErr.code}] ${rolesErr.message}`;
          }
        } else if (rolesData) {
          report.rolesQuery.rowCount = rolesData.length;
          if (rolesData.length > 0) {
            report.rolesQuery.sampleData = rolesData[0];
            for (const r of rolesData as Record<string, any>[]) {
              const slug = r.slug || r.role_slug || r.key;
              const name = r.name || r.role_name || r.title || slug;
              if (slug) assignedSlugs.add(String(slug));
              if (name) assignedNames.add(String(name));

              roleRecords.push({
                roleId: String(r.id),
                roleName: String(name),
                roleSlug: String(slug),
              });
            }
          }
        }
      } catch (err) {
        report.rolesQuery.error = err;
      }
    }

    // -------------------------------------------------------------
    // Step 3: Inspect public.profiles for role indicators
    // -------------------------------------------------------------
    try {
      const { data: profData, error: profErr } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      report.profilesQuery.error = profErr;
      if (profData) {
        report.profilesQuery.found = true;
        const p = profData as Record<string, any>;
        const detected: Record<string, any> = {};

        if (p.role_slug) {
          detected.role_slug = p.role_slug;
          assignedSlugs.add(String(p.role_slug));
        }
        if (p.role_name) {
          detected.role_name = p.role_name;
          assignedNames.add(String(p.role_name));
        }
        if (p.role) {
          detected.role = p.role;
          assignedSlugs.add(String(p.role));
        }
        if (p.assigned_role) {
          detected.assigned_role = p.assigned_role;
          assignedSlugs.add(String(p.assigned_role));
        }
        if (p.job_title) {
          detected.job_title = p.job_title;
        }

        report.profilesQuery.roleFieldsDetected = detected;
      }
    } catch (err) {
      report.profilesQuery.error = err;
    }

    // -------------------------------------------------------------
    // Step 4: Final Classification
    // -------------------------------------------------------------
    if (assignedSlugs.size > 0 || assignedNames.size > 0) {
      report.classification = 'SUCCESS';
      report.explanation = `Resolved ${assignedSlugs.size} role slugs: [${Array.from(assignedSlugs).join(', ')}] and ${assignedNames.size} names: [${Array.from(assignedNames).join(', ')}]`;
    } else if (report.classification !== 'B_RLS_ERROR' && report.classification !== 'D_USER_ID_MISSING') {
      if (report.userRolesQuery.rowCount === 0) {
        report.classification = 'A_NO_ROWS';
        report.explanation = `Query to public.user_roles returned 0 rows for user_id = ${userId}.`;
      } else if (report.rolesQuery.rowCount === 0 && collectedRoleIds.size > 0) {
        report.classification = 'A_NO_ROWS';
        report.explanation = `Query to public.roles returned 0 rows for role_ids: [${Array.from(collectedRoleIds).join(', ')}].`;
      } else {
        report.classification = 'E_WRONG_FIELD';
        report.explanation = 'User role rows were retrieved, but neither slug nor name fields were found in the columns.';
      }
    }

    this.logDiagnostics(report);

    return {
      roles: roleRecords,
      assignedSlugs: Array.from(assignedSlugs),
      assignedNames: Array.from(assignedNames),
      diagnosticReport: report,
    };
  }

  /**
   * Authoritative retrieval of assigned roles from database user_roles table.
   */
  static async getUserRoles(userId: string): Promise<string[]> {
    const { assignedSlugs, assignedNames } = await this.getUserRolesDetailed(userId);
    return Array.from(new Set([...assignedSlugs, ...assignedNames]));
  }

  /**
   * Retrieves granular permissions (module.action) assigned to the user
   * via user_roles -> role_permissions -> permissions.
   */
  static async getUserPermissions(userId: string): Promise<string[]> {
    const permissions: Set<string> = new Set();

    try {
      // Query user's roles first
      const { data: userRoles } = await supabase
        .from('user_roles')
        .select('role_id')
        .eq('user_id', userId);

      if (userRoles && userRoles.length > 0) {
        const roleIds = userRoles.map((ur) => ur.role_id).filter(Boolean);

        if (roleIds.length > 0) {
          const { data: rolePerms } = await supabase
            .from('role_permissions')
            .select('permission_id, permissions(name, code)')
            .in('role_id', roleIds);

          if (rolePerms) {
            for (const rp of rolePerms) {
              const p = rp.permissions as unknown as { name?: string | null; code?: string | null };
              const cleanName = typeof p?.name === 'string' ? p.name.trim() : '';
              const cleanCode = typeof p?.code === 'string' ? p.code.trim() : '';
              if (cleanName) {
                permissions.add(cleanName);
              }
              if (cleanCode) {
                permissions.add(cleanCode);
              }
            }
          }
        }
      }

      // Merge scoped per-user permission grants (e.g. rehab.staff.manage)
      const { data: userPerms, error: userPermErr } = await supabase
        .from('user_permissions')
        .select('is_active, expires_at, permissions(name, code)')
        .eq('user_id', userId)
        .eq('is_active', true);

      if (!userPermErr && userPerms) {
        const now = Date.now();
        for (const up of userPerms as any[]) {
          if (up.expires_at && new Date(up.expires_at).getTime() <= now) continue;
          const p = Array.isArray(up.permissions) ? up.permissions[0] : up.permissions;
          const cleanName = typeof p?.name === 'string' ? p.name.trim() : '';
          const cleanCode = typeof p?.code === 'string' ? p.code.trim() : '';
          if (cleanName) permissions.add(cleanName);
          if (cleanCode) permissions.add(cleanCode);
        }
      }
    } catch (err) {
      console.warn('[AuthService] Error loading user permissions:', err);
    }

    return Array.from(permissions);
  }

  /**
   * Resolves authorized business entity slugs from user_company_access -> companies.
   * Returns { slugs, tableAvailable } so callers distinguish pending migration from revoked access.
   */
  static async getUserCompanyAccess(userId: string): Promise<{ slugs: string[]; tableAvailable: boolean }> {
    try {
      const { data, error } = await supabase
        .from('user_company_access')
        .select('is_active, membership_status, companies(slug)')
        .eq('user_id', userId)
        .eq('is_active', true)
        .eq('membership_status', 'active');

      if (error) {
        return { slugs: [], tableAvailable: false };
      }

      const slugs = new Set<string>();
      for (const row of (data || []) as any[]) {
        const comp = Array.isArray(row.companies) ? row.companies[0] : row.companies;
        const rawSlug = typeof comp?.slug === 'string' ? comp.slug.trim().toLowerCase() : '';
        const slug = normalizeCompanySlug(rawSlug);
        if (slug) slugs.add(slug);
      }
      return { slugs: Array.from(slugs), tableAvailable: true };
    } catch {
      return { slugs: [], tableAvailable: false };
    }
  }

  /**
   * Complete hardened login sequence:
   * 1. Validate inputs (ReDoS and length limits)
   * 2. Authenticate against Supabase Auth
   * 3. Authoritatively verify authenticated user with supabase.auth.getUser()
   * 4. Fetch profile & verify active status (suspend/inactive check)
   * 5. Authoritatively fetch assigned roles from public.user_roles -> public.roles
   * 6. Enforce that only roles.slug === 'management' is granted active dashboard access
   * 7. Fetch granular permissions & record security audit log
   */
  static async signIn(params: {
    email: string;
    password: string;
    selectedRole?: string;
  }): Promise<{
    user: User;
    session: Session;
    profile: UserProfile | null;
    assignedRoles: string[];
    permissions: string[];
    primaryRoleKey: StandardRoleKey;
    redirectRoute: string;
  }> {
    const { email, password, selectedRole } = params;

    if (!isSupabaseConfigured) {
      throw new Error(
        'Supabase is not configured yet. Please configure VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in your environment.'
      );
    }

    // Input validation
    const emailValidation = validateEmail(email);
    if (!emailValidation.valid) {
      throw new Error(emailValidation.error || 'Please enter a valid email address.');
    }

    const passwordValidation = validatePassword(password);
    if (!passwordValidation.valid) {
      throw new Error(passwordValidation.error || 'Password does not meet security requirements.');
    }

    const sanitizedEmail = sanitizeString(email).trim().toLowerCase();

    // 1. Authenticate with Supabase Auth
    const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
      email: sanitizedEmail,
      password,
    });

    if (authError || !authData.user || !authData.session) {
      const errMsgLower = (authError?.message || '').toLowerCase();
      const errCodeLower = ((authError as any)?.code || '').toLowerCase();

      await AuditLogger.log({
        action: 'auth.login_failed',
        module: 'authentication',
        oldValues: {
          email: sanitizedEmail,
          reason: errCodeLower || errMsgLower || 'unknown',
        },
      });

      if (errMsgLower.includes('network') || errMsgLower.includes('fetch')) {
        throw new Error('Network error: Unable to connect to Supabase. Please check your internet connection.');
      }
      if (errMsgLower.includes('email not confirmed') || errCodeLower === 'email_not_confirmed') {
        const err = new Error('Email address has not been confirmed for this account.');
        (err as any).secondaryText = 'Ask Management, Executive Director, or Admin to run "Repair / Sync Auth" on your account.';
        throw err;
      }
      if (errMsgLower.includes('banned') || errCodeLower === 'user_banned') {
        throw new Error('Your account is currently suspended or disabled in the authentication service. Please contact Management or Executive Director.');
      }
      if (errMsgLower.includes('database error querying schema') || (authError as any)?.status >= 500) {
        const err = new Error('Authentication identity record is incomplete or temporarily unavailable.');
        (err as any).secondaryText = 'An administrator should inspect or repair this account in User Management.';
        throw err;
      }
      throw new Error('Invalid credentials. Please verify your email and password.');
    }

    // Authoritative verification via getUser() as per security requirements
    const {
      data: { user: verifiedUser },
      error: verifiedUserError,
    } = await supabase.auth.getUser();

    if (verifiedUserError && isJwtExpiredError(verifiedUserError)) {
      await supabase.auth.signOut();
      throw new Error('Authentication session expired immediately after sign-in. Please try again.');
    }

    const user = verifiedUser || authData.user;
    const session = authData.session;

    // 2. Fetch profile from profiles table
    const profile = await this.getProfile(user.id);

    if (!profile) {
      await supabase.auth.signOut();
      await AuditLogger.log({
        action: 'auth.missing_profile_blocked',
        module: 'authentication',
        recordId: user.id,
        oldValues: { email: sanitizedEmail },
      });
      const err = new Error('Your login succeeded, but no staff profile record exists for this account.');
      (err as any).secondaryText = 'Ask Management, Executive Director, or Admin to sync your staff profile in User Management.';
      throw err;
    }

    // 3. Verify account status: only active profiles may sign in.
    const statusLower = profile.status?.toLowerCase().trim();

    if (statusLower !== 'active') {
      await supabase.auth.signOut();

      await AuditLogger.log({
        action: 'auth.inactive_login_blocked',
        module: 'authentication',
        recordId: user.id,
        oldValues: {
          email: sanitizedEmail,
          status: profile.status ?? 'missing',
        },
      });

      throw new Error(
        statusLower === 'pending'
          ? 'Your account is pending administrator activation. Please contact Management or Executive Director.'
          : statusLower === 'suspended'
          ? 'Your account has been suspended by administration. Access to Davejoe workspaces is denied.'
          : 'Your account is currently inactive. Please contact Management or Executive Director.'
      );
    }


    // 4. Authoritatively resolve assigned roles from public.user_roles -> public.roles
    const { assignedSlugs, assignedNames, diagnosticReport } = await this.getUserRolesDetailed(user.id);
    const assignedRoles = Array.from(new Set([...assignedSlugs, ...assignedNames]));

    if (assignedRoles.length === 0) {
      await supabase.auth.signOut();
      await AuditLogger.log({
        action: 'auth.no_role_assigned',
        module: 'authentication',
        recordId: user.id,
        oldValues: { email: sanitizedEmail },
      });

      if (diagnosticReport.classification === 'B_RLS_ERROR') {
        throw new Error(
          `Database authorization error: RLS policy prevented reading assigned roles for user ${user.id}.`
        );
      }
      throw new Error('No assigned role found for this account. Please contact an administrator.');
    }

    // 5. Database-assigned roles are the source of truth.
    // The login dropdown is a preference only; a stale or incorrect choice
    // must not lock a valid user out of an account they are already assigned.
    const requestedRoleSlug = normalizeRoleKey(selectedRole);
    const primaryRoleKey = resolveLoginRoleKey(selectedRole, assignedRoles);

    if (!primaryRoleKey) {
      await supabase.auth.signOut();
      const error = new Error('No supported dashboard role is assigned to this account.');
      (error as any).secondaryText = 'Ask an administrator to assign one of the configured roles in User Management.';
      throw error;
    }

    const selectedRoleSlug: StandardRoleKey = primaryRoleKey;

    if (requestedRoleSlug && requestedRoleSlug !== primaryRoleKey) {
      console.warn('[Auth] Requested dashboard role is not assigned; using an assigned role instead.', {
        requestedRole: requestedRoleSlug,
        resolvedRole: primaryRoleKey,
      });
      await AuditLogger.log({
        action: 'auth.role_selection_fallback',
        module: 'authorization',
        recordId: user.id,
        oldValues: {
          requestedRole: requestedRoleSlug,
          resolvedRole: primaryRoleKey,
          assignedRoles,
        },
      });
    }

    const redirectRoute = getRouteForRole(primaryRoleKey);

    // Save active selected role preference in session storage for multi-role accounts
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.setItem('davejoe_active_role_preference', primaryRoleKey);
      } catch {
        // Ignored
      }
    }

    // Development diagnostic logging
    console.log('[Auth] Authenticated user ID:', user.id);
    console.log('[Auth] Authenticated email:', sanitizedEmail);
    console.log('[Auth] Resolved role names:', assignedNames);
    console.log('[Auth] Resolved role slugs:', assignedSlugs);
    console.log('[Auth] Selected login role:', selectedRole || '(none)');
    console.log('[Auth] Final redirect:', redirectRoute);

    // 6. Fetch granular permissions from role_permissions (no blanket wildcard bypass)
    const isLeadershipAuthority =
      primaryRoleKey === 'management' ||
      primaryRoleKey === 'executive_director';
    const permissions = await this.getUserPermissions(user.id);

    // Safe non-sensitive diagnostic summary (no secrets, tokens, or passwords)
    console.info('[Auth] Login RBAC & session summary:', {
      userId: user.id,
      status: profile.status,
      primaryRoleKey,
      assignedSlugs,
      permissionCount: permissions.length,
      leadershipAuthority: isLeadershipAuthority,
      redirectRoute,
    });

    // 7. Audit successful sign-in
    await AuditLogger.log({
      action: 'auth.login_success',
      module: 'authentication',
      recordId: user.id,
      newValues: {
        email: sanitizedEmail,
        selectedRole: selectedRole || null,
        selectedRoleSlug,
        authenticatedUserRoleSlug: primaryRoleKey,
        primaryRoleKey,
        assignedRoles,
        redirectRoute,
      },
    });

    return {
      user,
      session,
      profile,
      assignedRoles,
      permissions,
      primaryRoleKey,
      redirectRoute,
    };
  }

  /**
   * Resolves currently authenticated user and authoritative database role
   */
  static async resolveCurrentUserRole(): Promise<{
    user: User | null;
    profile: UserProfile | null;
    assignedRoles: string[];
    primaryRoleKey: StandardRoleKey | null;
    redirectRoute: string;
  }> {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return {
        user: null,
        profile: null,
        assignedRoles: [],
        primaryRoleKey: null,
        redirectRoute: '/login',
      };
    }

    const profile = await this.getProfile(user.id);
    const { assignedSlugs, assignedNames } = await this.getUserRolesDetailed(user.id);
    const assignedRoles = Array.from(new Set([...assignedSlugs, ...assignedNames]));

    // Check if user has an active role preference stored in session storage (for multi-role users)
    const storedPref = typeof window !== 'undefined'
      ? sessionStorage.getItem('davejoe_active_role_preference')
      : null;
    const normalizedPref = normalizeRoleKey(storedPref);

    if (normalizedPref) {
      const userHasPref =
        assignedSlugs.some((s) => normalizeRoleKey(s) === normalizedPref) ||
        assignedRoles.some((r) => normalizeRoleKey(r) === normalizedPref);

      if (userHasPref) {
        return {
          user,
          profile,
          assignedRoles,
          primaryRoleKey: normalizedPref,
          redirectRoute: getRouteForRole(normalizedPref),
        };
      }
    }

    const rolePriority: StandardRoleKey[] = [
      'management',
      'executive_director',
      'admin',
      'technical',
      'supervisor',
      'procurement',
      'accounts',
      'rehab_inventory_cs',
      'rehab_machine_operator',
      'artisan',
      'social_media_manager',
      'crm_sales',
      'client_partner',
    ];

    for (const candidateKey of rolePriority) {
      const matched =
        assignedSlugs.some((s) => normalizeRoleKey(s) === candidateKey) ||
        assignedRoles.some((r) => normalizeRoleKey(r) === candidateKey);
      if (matched) {
        return {
          user,
          profile,
          assignedRoles,
          primaryRoleKey: candidateKey,
          redirectRoute: ROLE_CONFIGS[candidateKey].route,
        };
      }
    }

    const firstRole =
      (assignedSlugs[0] ? normalizeRoleKey(assignedSlugs[0]) : null) ||
      (assignedRoles[0] ? normalizeRoleKey(assignedRoles[0]) : null);

    return {
      user,
      profile,
      assignedRoles,
      primaryRoleKey: firstRole,
      redirectRoute: firstRole ? ROLE_CONFIGS[firstRole].route : '/access-denied',
    };
  }

  /**
   * Hardened sign out
   */
  static async signOut(): Promise<void> {
    try {
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem('davejoe_active_role_preference');
      }
      await AuditLogger.log({
        action: 'auth.logout',
        module: 'authentication',
      });
      await supabase.auth.signOut();
    } catch (err) {
      console.warn('[AuthService] Error during sign out:', err);
    }
  }

  /**
   * Retrieves current session
   */
  static async getSession(): Promise<Session | null> {
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error) {
        console.warn('[AuthService] Error reading session:', error.message);
        return null;
      }
      return data.session;
    } catch {
      return null;
    }
  }
}
