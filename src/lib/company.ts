export type CanonicalCompanySlug = 'davejoe_interiors' | 'rehab_global';

/**
 * Normalizes live database `companies.slug` values (e.g. `davejoe-interiors`,
 * `rehab-global-resources`) and canonical application slugs (`davejoe_interiors`,
 * `rehab_global`) to a single canonical key without mutating database IDs or slugs.
 */
export function normalizeCompanySlug(
  rawSlug?: string | null
): CanonicalCompanySlug | string {
  const raw = String(rawSlug || '').trim().toLowerCase();
  if (!raw) return '';

  const hyphenated = raw.replace(/[\s_]+/g, '-');
  if (
    hyphenated === 'rehab-global-resources' ||
    hyphenated === 'rehab-global'
  ) {
    return 'rehab_global';
  }
  if (hyphenated === 'davejoe-interiors' || hyphenated === 'davejoe') {
    return 'davejoe_interiors';
  }
  return raw;
}

export function companyAccessIncludes(
  companyAccess: string[] | null | undefined,
  targetCompany: CanonicalCompanySlug | string
): boolean {
  if (!Array.isArray(companyAccess) || !targetCompany) return false;
  const normalizedTarget = normalizeCompanySlug(targetCompany);
  return companyAccess.some(
    (slug) => normalizeCompanySlug(slug) === normalizedTarget
  );
}

export function isRehabCompanySlug(slug?: string | null): boolean {
  return normalizeCompanySlug(slug) === 'rehab_global';
}

export function isDavejoeCompanySlug(slug?: string | null): boolean {
  return normalizeCompanySlug(slug) === 'davejoe_interiors';
}
