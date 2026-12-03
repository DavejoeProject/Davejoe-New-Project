import { supabase } from '../lib/supabase';
import { ClientRateLimiter, validateEmail } from '../lib/validation';
import { ClientPortalService } from './clientPortalService';
export { sanitizeClientPortalError } from '../lib/portalSecurity';

const emailRequestLimiter = new ClientRateLimiter(5, 60_000);
const otpVerifyLimiter = new ClientRateLimiter(8, 60_000);

/**
 * Generic confirmation returned regardless of whether an email belongs to an
 * active registered client contact, preventing client email enumeration.
 */
export const CLIENT_PORTAL_GENERIC_VERIFICATION_MESSAGE =
  'If this email address is registered for an active Davejoe Interiors project, a verification code and sign-in link have been sent to your inbox.';

export const CLIENT_PORTAL_GENERIC_ACCESS_UNAVAILABLE_MESSAGE =
  'Project portal access is currently unavailable for this account. Please contact your Davejoe Interiors representative.';

export interface ClientPortalAccessRequestResult {
  submitted: boolean;
  normalizedEmail: string;
  message: string;
}

export interface ClientPortalOtpVerifyResult {
  success: boolean;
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
    is_primary: boolean;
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
async function ensureMinimumElapsed(startedAt: number, minMs: number = 280): Promise<void> {
  const elapsed = Date.now() - startedAt;
  if (elapsed < minMs) {
    await new Promise((resolve) => setTimeout(resolve, minMs - elapsed));
  }
}

export class ClientPortalAccessService {
  /**
   * Step 1 of dedicated `/client-portal` access:
   * - Normalizes email
   * - Looks up registered, active, non-staff client portal eligibility via RPC
   * - Never creates a new client account (`shouldCreateUser: false`)
   * - Initiates Supabase Auth OTP / magic link ONLY when eligible
   * - Always returns a generic, non-enumerating response
   */
  static async requestClientPortalAccess(
    rawEmail: string
  ): Promise<ClientPortalAccessRequestResult> {
    const emailValidation = validateEmail(rawEmail);
    if (!emailValidation.valid) {
      throw new Error(emailValidation.error || 'Please enter a valid email address.');
    }

    const rate = emailRequestLimiter.check();
    if (!rate.allowed) {
      throw new Error(
        `Too many verification requests. Please wait ${rate.retryAfterSec} seconds before trying again.`
      );
    }

    const startedAt = Date.now();
    const normalizedEmail = normalizeClientEmail(rawEmail);

    let isEligible = false;
    try {
      const { data, error } = await supabase.rpc('check_client_portal_access_eligibility', {
        p_email: normalizedEmail,
      });

      if (!error && data && typeof data === 'object') {
        isEligible = Boolean((data as { eligible?: boolean }).eligible);
      } else if (error && !isMissingRpcError(error)) {
        // Fail closed on unexpected RPC errors without exposing DB details
        isEligible = false;
      }
    } catch {
      isEligible = false;
    }

    if (isEligible) {
      const emailRedirectTo =
        typeof window !== 'undefined'
          ? `${window.location.origin}/client-portal`
          : undefined;

      // Never auto-create users; rely on existing Supabase Auth account
      await supabase.auth
        .signInWithOtp({
          email: normalizedEmail,
          options: {
            shouldCreateUser: false,
            emailRedirectTo,
          },
        })
        .catch(() => {
          // Swallow provider error details to prevent email enumeration
        });
    }

    await ensureMinimumElapsed(startedAt, 280);

    return {
      submitted: true,
      normalizedEmail,
      message: CLIENT_PORTAL_GENERIC_VERIFICATION_MESSAGE,
    };
  }

  /**
   * Step 2 of dedicated `/client-portal` access:
   * Verifies email ownership using the Supabase email OTP code, then verifies
   * active client identity & project access. Signs out immediately if the
   * verified user is not an active authorized client contact.
   */
  static async verifyClientPortalOtp(
    rawEmail: string,
    rawToken: string
  ): Promise<ClientPortalOtpVerifyResult> {
    const emailValidation = validateEmail(rawEmail);
    if (!emailValidation.valid) {
      return { success: false, error: 'Please enter a valid email address.' };
    }

    const cleanCode = String(rawToken || '').replace(/\s+/g, '').trim();
    if (!/^\d{6,8}$/.test(cleanCode)) {
      return {
        success: false,
        error: 'Please enter the 6-digit verification code sent to your email.',
      };
    }

    const rate = otpVerifyLimiter.check();
    if (!rate.allowed) {
      return {
        success: false,
        error: `Too many verification attempts. Please wait ${rate.retryAfterSec} seconds.`,
      };
    }

    const normalizedEmail = normalizeClientEmail(rawEmail);

    const { data, error } = await supabase.auth.verifyOtp({
      email: normalizedEmail,
      token: cleanCode,
      type: 'email',
    });

    if (error || !data?.session || !data?.user) {
      return {
        success: false,
        error: 'The verification code is invalid or has expired. Please request a new code.',
      };
    }

    const resolved = await this.resolveAuthenticatedClientPortalSession();
    if (!resolved.authorized) {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      return {
        success: false,
        isInternalStaff: resolved.isInternalStaff,
        error: resolved.isInternalStaff
          ? 'This email belongs to a Davejoe staff account. Please sign in through the staff login page.'
          : CLIENT_PORTAL_GENERIC_ACCESS_UNAVAILABLE_MESSAGE,
      };
    }

    return { success: true };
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
              is_primary: primary.contact.is_primary,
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
