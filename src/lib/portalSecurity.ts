/**
 * Zero-dependency security & projection helpers shared across Client Portal
 * services and UI components. Keeps database error internals out of UI responses
 * and enforces fail-closed financial / pre-work invariants.
 */

export const ALLOWED_CLIENT_PREWORK_DECISIONS = [
  'proceed_after_correction',
  'proceed_with_noted_limitations',
  'hold_work',
  'variation_requested',
] as const;

export type AllowedClientPreworkDecision =
  (typeof ALLOWED_CLIENT_PREWORK_DECISIONS)[number];

export function isAllowedClientPreworkDecision(
  decision: string | null | undefined
): decision is AllowedClientPreworkDecision {
  return (
    typeof decision === 'string' &&
    (ALLOWED_CLIENT_PREWORK_DECISIONS as readonly string[]).includes(decision)
  );
}

/**
 * Determines whether contract/financial figures may be shown for a project
 * given the contact's `can_view_financials` and `hide_subcontract_pricing`
 * flags and the project's delivery model. Fails closed by default.
 */
export function canContactViewProjectFinancials(
  access:
    | {
        can_view_financials?: boolean | null;
        hide_subcontract_pricing?: boolean | null;
      }
    | null
    | undefined,
  projectDeliveryModel?: string | null
): boolean {
  if (!access || !access.can_view_financials) {
    return false;
  }
  const hideSubcontract = access.hide_subcontract_pricing !== false;
  const isSubcontractModel =
    projectDeliveryModel === 'main_contractor_subcontract' ||
    projectDeliveryModel === 'multi_party_commercial';

  if (isSubcontractModel && hideSubcontract) {
    return false;
  }
  return true;
}

/**
 * Strips raw PostgreSQL / PostgREST schema details from user-facing messages
 * while preserving safe domain guidance.
 */
export function sanitizeClientPortalError(
  err: unknown,
  fallback: string = 'Unable to complete this request right now. Please try again or contact Davejoe Interiors.'
): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
        ? String((err as { message?: unknown }).message || '')
        : String(err || '');

  const normalized = raw.trim();
  if (!normalized) return fallback;

  const lower = normalized.toLowerCase();

  // Safe, expected domain messages from server triggers/policies
  if (lower.includes('exceeds your authorized') || lower.includes('authorized signatory')) {
    return normalized;
  }
  if (lower.includes('only pending inspections may transition')) {
    return 'This pre-work inspection decision has already been recorded and cannot be modified.';
  }
  if (lower.includes('pre-work inspection is not released')) {
    return 'This pre-work inspection has not been released for client decision.';
  }
  if (lower.includes('already been accepted') || lower.includes('cannot be altered')) {
    return normalized;
  }
  if (lower.includes('active') && lower.includes('authority is required')) {
    return 'Your current project designation does not include authority for this action.';
  }
  if (lower.includes('unauthorized column modification')) {
    return 'This record cannot be modified directly from the client portal.';
  }
  if (lower.includes('conflict of interest')) {
    return normalized;
  }

  // Strip raw DB / Postgres / PostgREST internals
  const containsRawDbLeak =
    /\b(pgrst\d+|42p01|42501|42703|23505|23503|relation\s+"|column\s+"|schema\s+"|function\s+public\.|violates row-level security|stack|syntax error at or near)\b/i.test(
      normalized
    );

  if (containsRawDbLeak) {
    return fallback;
  }

  if (normalized.length > 220) {
    return fallback;
  }

  return normalized;
}
