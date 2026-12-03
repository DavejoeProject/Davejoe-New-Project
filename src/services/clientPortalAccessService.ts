import { supabase } from '../lib/supabase';
import { ClientRateLimiter, validateEmail } from '../lib/validation';
import { sanitizeClientPortalError } from '../lib/portalSecurity';
import { ClientPortalService } from './clientPortalService';
export { sanitizeClientPortalError } from '../lib/portalSecurity';

const emailCheckLimiter = new ClientRateLimiter(10, 60_000);
const passwordLoginLimiter = new ClientRateLimiter(8, 60_000);
const passwordResetLimiter = new ClientRateLimiter(5, 60_000);

export const CLIENT_PORTAL_GENERIC_ACCESS_UNAVAILABLE_MESSAGE =
  'Project portal access is not available for this email address. Please verify the registered address or contact your Davejoe Interiors representative.';

export const CLIENT_PORTAL_SERVICE_UNAVAILABLE_MESSAGE =
  'Your sign-in succeeded, but the project portal database service is temporarily unavailable. Please contact Davejoe support.';

export type ClientPortalEligibilityStatus =
  | 'ready'
  | 'pending_invitation'
  | 'portal_setup_required'
  | 'inactive'
  | 'no_project_access'
  | 'internal_staff'
  | 'not_found'
  | 'invalid_email'
  | 'rpc_unavailable'
  | 'service_error';

export interface ClientPortalEligibilityResult {
  canProceedToPassword: boolean;
  normalizedEmail: string;
  status: ClientPortalEligibilityStatus;
  message?: string;
  isInternalStaff?: boolean;
}

export interface ClientPortalAuthResult {
  success: boolean;
  normalizedEmail: string;
  error?: string;
  isInternalStaff?: boolean;
  reason?: string;
}

export interface ClientPortalPasswordResetResult {
  success: boolean;
  normalizedEmail: string;
  message: string;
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

export function getClientPortalReasonMessage(reason?: string): string {
  switch (reason) {
    case 'staff_session_isolated':
      return 'This email belongs to a Davejoe staff account. Please sign in through the staff login page.';
    case 'inactive_account':
      return 'Your portal account is currently inactive or suspended. Please contact your Davejoe Interiors representative.';
    case 'no_active_client_contact':
      return 'Your sign-in succeeded, but no active client contact record is linked to this account yet. Please contact your Davejoe Interiors representative.';
    case 'no_active_project_access':
      return 'Your account is active, but no projects have been assigned to your portal profile yet. Please ask your Davejoe Interiors representative to grant project access.';
    case 'service_unavailable':
      return CLIENT_PORTAL_SERVICE_UNAVAILABLE_MESSAGE;
    default:
      return CLIENT_PORTAL_GENERIC_ACCESS_UNAVAILABLE_MESSAGE;
  }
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
async function ensureMinimumElapsed(startedAt: number, minMs: number = 200): Promise<void> {
  const elapsed = Date.now() - startedAt;
  if (elapsed < minMs) {
    await new Promise((resolve) => setTimeout(resolve, minMs - elapsed));
  }
}

function mapEligibilityStatusToMessage(status: ClientPortalEligibilityStatus): string {
  switch (status) {
    case 'internal_staff':
      return 'This email belongs to a Davejoe staff account. Please sign in through the staff login page.';
    case 'pending_invitation':
      return 'Your project portal invitation is waiting to be accepted. Please open your Davejoe invitation link to set your portal password, or contact your Davejoe Interiors representative to resend it.';
    case 'portal_setup_required':
      return 'Your client profile exists, but your project portal login has not been activated yet. Please ask your Davejoe Interiors representative to issue your portal invitation or credentials.';
    case 'inactive':
      return 'Your portal access is currently inactive or suspended. Please contact your Davejoe Interiors representative.';
    case 'no_project_access':
      return 'Your account is active, but no projects have been assigned to your portal profile yet. Please ask your Davejoe Interiors representative to grant project access.';
    case 'invalid_email':
      return 'Please enter a valid email address.';
    case 'service_error':
      return 'Unable to reach portal verification right now. Please try again shortly.';
    case 'not_found':
    default:
      return CLIENT_PORTAL_GENERIC_ACCESS_UNAVAILABLE_MESSAGE;
  }
}

export class ClientPortalAccessService {
  /**
   * Step 1 on `/client-portal`:
   * Checks PII-free eligibility for the normalized email without creating accounts
   * or issuing sessions. If the eligibility RPC is not yet deployed on the live DB,
   * falls back cleanly (`rpc_unavailable`) so existing password-provisioned client
   * accounts can still sign in via Step 2.
   */
  static async checkClientEmailEligibility(
    rawEmail: string
  ): Promise<ClientPortalEligibilityResult> {
    const emailValidation = validateEmail(rawEmail);
    const normalizedEmail = normalizeClientEmail(rawEmail);

    if (!emailValidation.valid) {
      return {
        canProceedToPassword: false,
        normalizedEmail,
        status: 'invalid_email',
        message: emailValidation.error || 'Please enter a valid email address.',
      };
    }

    const rate = emailCheckLimiter.check();
    if (!rate.allowed) {
      return {
        canProceedToPassword: false,
        normalizedEmail,
        status: 'service_error',
        message: `Too many access attempts. Please wait ${rate.retryAfterSec} seconds before trying again.`,
      };
    }

    const startedAt = Date.now();

    try {
      const { data, error } = await supabase.rpc('check_client_portal_access_eligibility', {
        p_email: normalizedEmail,
      });

      await ensureMinimumElapsed(startedAt);

      if (error) {
        if (isMissingRpcError(error)) {
          return {
            canProceedToPassword: true,
            normalizedEmail,
            status: 'rpc_unavailable',
          };
        }

        return {
          canProceedToPassword: false,
          normalizedEmail,
          status: 'service_error',
          message: mapEligibilityStatusToMessage('service_error'),
        };
      }

      const payload = (data && typeof data === 'object' ? data : {}) as Record<string, any>;
      const statusCode = String(payload.status_code || (payload.eligible ? 'ready' : 'not_found')) as ClientPortalEligibilityStatus;

      if (payload.eligible === true || statusCode === 'ready') {
        return {
          canProceedToPassword: true,
          normalizedEmail,
          status: 'ready',
        };
      }

      return {
        canProceedToPassword: false,
        normalizedEmail,
        status: statusCode,
        isInternalStaff: statusCode === 'internal_staff',
        message: mapEligibilityStatusToMessage(statusCode),
      };
    } catch {
      await ensureMinimumElapsed(startedAt);
      return {
        canProceedToPassword: false,
        normalizedEmail,
        status: 'service_error',
        message: mapEligibilityStatusToMessage('service_error'),
      };
    }
  }

  /**
   * Step 2 on `/client-portal`:
   * Authenticates the client using standard Supabase Auth email + password,
   * enforces strict staff-vs-client session isolation, and verifies active
   * client contact + project access from `auth.uid()`.
   */
  static async authenticateClientWithPassword(
    rawEmail: string,
    password: string
  ): Promise<ClientPortalAuthResult> {
    const emailValidation = validateEmail(rawEmail);
    const normalizedEmail = normalizeClientEmail(rawEmail);

    if (!emailValidation.valid) {
      return {
        success: false,
        normalizedEmail,
        error: emailValidation.error || 'Please enter a valid email address.',
      };
    }

    if (!password || !password.trim()) {
      return {
        success: false,
        normalizedEmail,
        error: 'Please enter your portal password.',
      };
    }

    const rate = passwordLoginLimiter.check();
    if (!rate.allowed) {
      return {
        success: false,
        normalizedEmail,
        error: `Too many sign-in attempts. Please wait ${rate.retryAfterSec} seconds before trying again.`,
      };
    }

    const startedAt = Date.now();

    const { data: signInData, error: signInErr } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password,
    });

    if (signInErr || !signInData?.session) {
      await ensureMinimumElapsed(startedAt);
      const rawMsg = String(signInErr?.message || '').toLowerCase();
      if (rawMsg.includes('email not confirmed')) {
        return {
          success: false,
          normalizedEmail,
          error:
            'Your email address has not been confirmed yet. Use the password setup option below or contact your Davejoe Interiors representative.',
        };
      }
      if (rawMsg.includes('invalid login credentials') || rawMsg.includes('invalid_credentials')) {
        return {
          success: false,
          normalizedEmail,
          error:
            'Incorrect password or unactivated portal login. Verify your password or use the password setup link below.',
        };
      }
      return {
        success: false,
        normalizedEmail,
        error: sanitizeClientPortalError(
          signInErr,
          'Unable to sign in to the project portal right now. Please try again.'
        ),
      };
    }

    if (typeof window !== 'undefined') {
      sessionStorage.setItem('davejoe_active_role_preference', 'client_partner');
    }

    const resolved = await this.resolveAuthenticatedClientPortalSession();
    if (!resolved.authorized || resolved.isInternalStaff) {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      await ensureMinimumElapsed(startedAt);
      const reason = resolved.isInternalStaff ? 'staff_session_isolated' : resolved.reason;
      return {
        success: false,
        normalizedEmail,
        isInternalStaff: resolved.isInternalStaff,
        reason,
        error: getClientPortalReasonMessage(reason),
      };
    }

    await ensureMinimumElapsed(startedAt);
    return {
      success: true,
      normalizedEmail,
    };
  }

  /**
   * Sends a password setup / reset email redirecting strictly back to `/client-portal?mode=recovery`
   * so clients never get sent to the staff `/login` workflow. Blocks internal staff accounts.
   */
  static async requestClientPasswordReset(
    rawEmail: string
  ): Promise<ClientPortalPasswordResetResult> {
    const emailValidation = validateEmail(rawEmail);
    const normalizedEmail = normalizeClientEmail(rawEmail);

    if (!emailValidation.valid) {
      return {
        success: false,
        normalizedEmail,
        message: emailValidation.error || 'Please enter a valid email address.',
      };
    }

    const rate = passwordResetLimiter.check();
    if (!rate.allowed) {
      return {
        success: false,
        normalizedEmail,
        message: `Too many requests. Please wait ${rate.retryAfterSec} seconds before trying again.`,
      };
    }

    const eligibility = await this.checkClientEmailEligibility(normalizedEmail);
    if (eligibility.isInternalStaff) {
      return {
        success: false,
        normalizedEmail,
        isInternalStaff: true,
        message:
          'This email belongs to a Davejoe staff account. Please use password recovery on the staff login page.',
      };
    }

    if (eligibility.status === 'service_error') {
      return {
        success: false,
        normalizedEmail,
        message: eligibility.message || 'Unable to verify email right now. Please try again shortly.',
      };
    }

    const redirectTo =
      typeof window !== 'undefined'
        ? `${window.location.origin}/client-portal?mode=recovery`
        : undefined;

    const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
      redirectTo,
    });

    if (error) {
      return {
        success: false,
        normalizedEmail,
        message: sanitizeClientPortalError(
          error,
          'Unable to send password setup email right now. Please contact your Davejoe Interiors representative.'
        ),
      };
    }

    return {
      success: true,
      normalizedEmail,
      message:
        'If this email is registered for the Client Portal, a password setup link has been sent to your inbox.',
    };
  }

  /**
   * Completes client password setup/recovery right inside `/client-portal`.
   */
  static async completeClientPasswordRecovery(
    newPassword: string
  ): Promise<ClientPortalAuthResult> {
    if (!newPassword || newPassword.length < 8) {
      return {
        success: false,
        normalizedEmail: '',
        error: 'Password must be at least 8 characters long.',
      };
    }

    if (newPassword.length > 128) {
      return {
        success: false,
        normalizedEmail: '',
        error: 'Password exceeds maximum length (128 characters).',
      };
    }

    const { data, error } = await supabase.auth.updateUser({ password: newPassword });
    const email = normalizeClientEmail(data?.user?.email);

    if (error) {
      return {
        success: false,
        normalizedEmail: email,
        error: sanitizeClientPortalError(
          error,
          'Unable to update your password. Your link may have expired—request a new setup email.'
        ),
      };
    }

    if (typeof window !== 'undefined') {
      sessionStorage.setItem('davejoe_active_role_preference', 'client_partner');
    }

    const resolved = await this.resolveAuthenticatedClientPortalSession();
    if (!resolved.authorized || resolved.isInternalStaff) {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      const reason = resolved.isInternalStaff ? 'staff_session_isolated' : resolved.reason;
      return {
        success: false,
        normalizedEmail: email,
        isInternalStaff: resolved.isInternalStaff,
        reason,
        error: getClientPortalReasonMessage(reason),
      };
    }

    return {
      success: true,
      normalizedEmail: email,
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

    // Real DB / network error must fail closed as service_unavailable, not blame the user's email
    if (rpcErr && !isMissingRpcError(rpcErr)) {
      return {
        authenticated: true,
        authorized: false,
        isInternalStaff: false,
        reason: 'service_unavailable',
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

    if (profileRes.error || rolesRes.error) {
      return {
        authenticated: true,
        authorized: false,
        isInternalStaff: false,
        reason: 'service_unavailable',
        activeProjectIds: [],
      };
    }

    if (!profileRes.data || profileRes.data.status !== 'active') {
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
        reason: 'service_unavailable',
        activeProjectIds: [],
      };
    }
  }
}
