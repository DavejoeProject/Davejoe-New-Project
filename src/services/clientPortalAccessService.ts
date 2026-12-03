import { supabase } from '../lib/supabase';
import { ClientRateLimiter, validateEmail } from '../lib/validation';
import { ClientPortalService } from './clientPortalService';
export { sanitizeClientPortalError } from '../lib/portalSecurity';

const emailLoginLimiter = new ClientRateLimiter(8, 60_000);

export const CLIENT_PORTAL_GENERIC_ACCESS_UNAVAILABLE_MESSAGE =
  'Project portal access is not available for this email address. Please verify the registered address or contact your Davejoe Interiors representative.';

export interface ClientPortalEmailAuthResult {
  success: boolean;
  normalizedEmail: string;
  error?: string;
  isInternalStaff?: boolean;
}

export interface ResolvedClientPortalSession {
  authenticated: boolean;
  authorized: boolean;
  isInternalStaff: boolean;
  reason?: string;
  contact?: {
    id: string;
    client_id: string;
    full_name: string;
    email?: string | null;
    phone?: string | null;
    designation?: string | null;
    party_role: string;
    is_primary_contact: boolean;
    is_authorized_signatory: boolean;
    authority_level: number;
    can_delegate_authority: boolean;
    corporate_portfolio_access: boolean;
    quotation_approval_limit?: number | null;
    variation_approval_limit?: number | null;
    payment_approval_limit?: number | null;
  };
  client?: {
    id: string;
    name: string;
    company_name?: string | null;
    account_type?: string | null;
    portal_enabled: boolean;
  };
  activeProjectIds: string[];
}

export function normalizeClientEmail(raw: string | null | undefined): string {
  return String(raw || '').trim().toLowerCase();
}

function isMissingRpcError(error: any): boolean {
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

/**
 * Constant-floor delay so non-eligible lookups do not return significantly faster
 * than eligible lookups in the UI.
 */
async function ensureMinimumElapsed(startedAt: number, minMs: number = 220): Promise<void> {
  const elapsed = Date.now() - startedAt;
  if (elapsed < minMs) {
    await new Promise((resolve) => setTimeout(resolve, minMs - elapsed));
  }
}

export class ClientPortalAccessService {
  /**
   * Direct Email-Only Client Portal Authentication (No OTP required):
   *  - Normalizes and validates the client email
   *  - Invokes the `client-portal-email-login` Edge Function, which verifies
   *    active client status, portal_enabled, active project access, and strict
   *    internal-staff exclusion server-side before issuing a real Supabase Auth session
   *  - Stores the verified session via `supabase.auth.setSession`
   *  - Double-verifies client authorization from `auth.uid()` before proceeding
   */
  static async authenticateClientByEmail(
    rawEmail: string
  ): Promise<ClientPortalEmailAuthResult> {
    const emailValidation = validateEmail(rawEmail);
    const normalizedEmail = normalizeClientEmail(rawEmail);

    if (!emailValidation.valid) {
      return {
        success: false,
        normalizedEmail,
        error: emailValidation.error || 'Please enter a valid email address.',
      };
    }

    const rate = emailLoginLimiter.check();
    if (!rate.allowed) {
      return {
        success: false,
        normalizedEmail,
        error: `Too many access attempts. Please wait ${rate.retryAfterSec} seconds before trying again.`,
      };
    }

    const startedAt = Date.now();

    const { data, error } = await supabase.functions.invoke(
      'client-portal-email-login',
      {
        body: { email: normalizedEmail },
      }
    );

    if (error) {
      await ensureMinimumElapsed(startedAt);
      let parsedBody: Record<string, any> | null = null;
      try {
        const ctx = (error as any).context;
        if (ctx && typeof ctx.json === 'function') {
          parsedBody = await ctx.json();
        }
      } catch {
        parsedBody = null;
      }

      if (parsedBody?.is_internal_staff) {
        return {
          success: false,
          normalizedEmail,
          isInternalStaff: true,
          error:
            'This email belongs to a Davejoe staff account. Please sign in through the staff login page.',
        };
      }

      const fnStatus = Number((error as any)?.context?.status || 0);
      if (fnStatus === 404) {
        return {
          success: false,
          normalizedEmail,
          error:
            'Client email sign-in service is not yet deployed on the server. Please deploy the client-portal-email-login Edge Function.',
        };
      }

      return {
        success: false,
        normalizedEmail,
        error:
          typeof parsedBody?.error === 'string' && parsedBody.error.trim()
            ? parsedBody.error
            : CLIENT_PORTAL_GENERIC_ACCESS_UNAVAILABLE_MESSAGE,
      };
    }

    const accessToken =
      data && typeof data === 'object' ? String((data as any).access_token || '') : '';
    const refreshToken =
      data && typeof data === 'object' ? String((data as any).refresh_token || '') : '';

    if (!accessToken || !refreshToken) {
      await ensureMinimumElapsed(startedAt);
      return {
        success: false,
        normalizedEmail,
        error: CLIENT_PORTAL_GENERIC_ACCESS_UNAVAILABLE_MESSAGE,
      };
    }

    const { error: sessionErr } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });

    if (sessionErr) {
      await ensureMinimumElapsed(startedAt);
      return {
        success: false,
        normalizedEmail,
        error: 'Unable to establish your project portal session. Please try again.',
      };
    }

    // Store client role preference for AuthContext role resolution
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('davejoe_active_role_preference', 'client_partner');
    }

    const resolved = await this.resolveAuthenticatedClientPortalSession();
    if (!resolved.authorized || resolved.isInternalStaff) {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      await ensureMinimumElapsed(startedAt);
      return {
        success: false,
        normalizedEmail,
        isInternalStaff: resolved.isInternalStaff,
        error: resolved.isInternalStaff
          ? 'This email belongs to a Davejoe staff account. Please sign in through the staff login page.'
          : CLIENT_PORTAL_GENERIC_ACCESS_UNAVAILABLE_MESSAGE,
      };
    }

    await ensureMinimumElapsed(startedAt);
    return {
      success: true,
      normalizedEmail,
    };
  }

  /**
   * Resolves the currently authenticated user's client portal authorization
   * strictly from `auth.uid()` (never accepts a spoofable user ID).
   * Enforces strict staff-vs-client session isolation: internal staff sessions
   * return `authorized: false, isInternalStaff: true`.
   */
  static async resolveAuthenticatedClientPortalSession(): Promise<ResolvedClientPortalSession> {
    const { data: userRes, error: userErr } = await supabase.auth.getUser();
    const user = userRes?.user;

    if (userErr || !user) {
      return {
        authenticated: false,
        authorized: false,
        isInternalStaff: false,
        reason: 'unauthenticated',
        activeProjectIds: [],
      };
    }

    // Primary path: hardened SECURITY DEFINER RPC derived strictly from auth.uid()
    const { data: rpcData, error: rpcErr } = await supabase.rpc(
      'resolve_authenticated_client_portal_identity'
    );

    if (!rpcErr && rpcData && typeof rpcData === 'object') {
      const parsed = rpcData as Record<string, any>;
      return {
        authenticated: Boolean(parsed.authenticated),
        authorized: Boolean(parsed.authorized),
        isInternalStaff: Boolean(parsed.is_internal_staff),
        reason: parsed.reason ? String(parsed.reason) : undefined,
        contact: parsed.contact || undefined,
        client: parsed.client || undefined,
        activeProjectIds: Array.isArray(parsed.active_project_ids)
          ? parsed.active_project_ids.map(String)
          : [],
      };
    }

    // Safe fail-closed fallback ONLY if the new RPC migration has not been applied yet
    if (rpcErr && !isMissingRpcError(rpcErr)) {
      return {
        authenticated: true,
        authorized: false,
        isInternalStaff: false,
        reason: 'verification_unavailable',
        activeProjectIds: [],
      };
    }

    const [profileRes, rolesRes] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, status')
        .eq('id', user.id)
        .maybeSingle(),
      supabase
        .from('user_roles')
        .select('roles(slug)')
        .eq('user_id', user.id),
    ]);

    if (profileRes.error || profileRes.data?.status !== 'active') {
      return {
        authenticated: true,
        authorized: false,
        isInternalStaff: false,
        reason: 'inactive_account',
        activeProjectIds: [],
      };
    }

    const staffSlugs = new Set([
      'executive_director',
      'management',
      'admin',
      'accounts',
      'procurement',
      'technical',
      'supervisor',
      'artisan',
      'social_media_manager',
      'store_manager',
    ]);
    const roleSlugs: string[] = (rolesRes.data || [])
      .map((row: any) => String(row?.roles?.slug || '').toLowerCase())
      .filter(Boolean);

    const isInternalStaff = roleSlugs.some((slug) => staffSlugs.has(slug));
    if (isInternalStaff) {
      return {
        authenticated: true,
        authorized: false,
        isInternalStaff: true,
        reason: 'staff_session_isolated',
        activeProjectIds: [],
      };
    }

    try {
      const { accessRecords } = await ClientPortalService.getMyClientPortalContext(user.id);
      const validRecords = accessRecords.filter(
        (rec) =>
          rec.is_active &&
          !rec.revoked_at &&
          rec.contact?.is_active !== false &&
          rec.client?.portal_enabled !== false
      );

      if (validRecords.length === 0) {
        return {
          authenticated: true,
          authorized: false,
          isInternalStaff: false,
          reason: 'no_active_project_access',
          activeProjectIds: [],
        };
      }

      const primary = validRecords[0];
      return {
        authenticated: true,
        authorized: true,
        isInternalStaff: false,
        contact: primary.contact
          ? {
              id: primary.contact.id,
              client_id: primary.client_id,
              full_name: primary.contact.full_name,
              email: primary.contact.email,
              phone: primary.contact.phone,
              designation: primary.contact.designation,
              party_role: primary.contact.party_role,
              is_primary_contact: Boolean(primary.contact.is_primary_contact),
              is_authorized_signatory: Boolean(primary.contact.is_authorized_signatory),
              authority_level: Number(primary.contact.authority_level ?? 1),
              can_delegate_authority: Boolean(primary.contact.can_delegate_authority),
              corporate_portfolio_access: Boolean(primary.contact.corporate_portfolio_access),
              quotation_approval_limit: primary.contact.quotation_approval_limit,
              variation_approval_limit: primary.contact.variation_approval_limit,
              payment_approval_limit: primary.contact.payment_approval_limit,
            }
          : undefined,
        client: primary.client
          ? {
              id: primary.client.id,
              name: primary.client.name,
              company_name: primary.client.company_name,
              account_type: primary.client.account_type,
              portal_enabled: primary.client.portal_enabled !== false,
            }
          : undefined,
        activeProjectIds: Array.from(new Set(validRecords.map((r) => r.project_id))),
      };
    } catch {
      return {
        authenticated: true,
        authorized: false,
        isInternalStaff: false,
        reason: 'verification_unavailable',
        activeProjectIds: [],
      };
    }
  }
}
