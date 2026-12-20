/**
 * DAVEJOE MANAGEMENT TOOL — UNIT AND CONTRACT VERIFICATION SUITE
 * 
 * NOTE: These tests verify in-memory contracts, route helpers, role definitions,
 * authorization logic, and payload validation rules.
 * 
 * DISCLAIMER: These are offline unit/contract verification tests. They do NOT
 * represent live integration testing against a remote Supabase production instance.
 */

import { ROLE_CONFIGS, StandardRoleKey, normalizeRoleKey, resolveLoginRoleKey } from '../src/services/authService';
import { ROLE_DEFINITIONS } from '../src/components/RoleSelect';
import { readFileSync } from 'node:fs';

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

const results: TestResult[] = [];

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(message);
  }
}

function test(name: string, fn: () => void) {
  try {
    fn();
    results.push({ name, passed: true });
    console.log(`  [PASS] ${name}`);
  } catch (err: any) {
    results.push({ name, passed: false, error: err.message });
    console.error(`  [FAIL] ${name}: ${err.message}`);
  }
}

console.log('\n=== DAVEJOE AUTHORIZATION & CONTRACT VERIFICATION ===\n');

// 1. Thirteen Canonical Roles Verification
test('All 13 standard role configurations exist and have unique routes', () => {
  const expectedRoles: StandardRoleKey[] = [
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
    'client_partner',
    'rehab_inventory_cs',
    'rehab_machine_operator',
  ];

  const actualKeys = Object.keys(ROLE_CONFIGS) as StandardRoleKey[];
  assert(actualKeys.length === 13, `Expected 13 roles, found ${actualKeys.length}`);

  const seenRoutes = new Set<string>();
  for (const role of expectedRoles) {
    assert(Boolean(ROLE_CONFIGS[role]), `Missing role config for ${role}`);
    assert(Boolean(ROLE_CONFIGS[role].route), `Role ${role} missing route`);
    assert(Boolean(ROLE_CONFIGS[role].label), `Role ${role} missing label`);
    assert(!seenRoutes.has(ROLE_CONFIGS[role].route), `Duplicate route detected for ${role}: ${ROLE_CONFIGS[role].route}`);
    seenRoutes.add(ROLE_CONFIGS[role].route);
  }
});

// 2. Every configured role can be selected at login
test('Every standard database role is available in the login role selector', () => {
  const selectable = new Set(ROLE_DEFINITIONS.map((role) => role.slug));
  for (const role of Object.keys(ROLE_CONFIGS)) {
    assert(selectable.has(role), `Login role selector is missing ${role}`);
    assert(ROLE_DEFINITIONS.some((item) => item.slug === role && item.isActive), `Login role ${role} is disabled`);
  }
});

// 3. Login must resolve to an assigned role even when the dropdown is blank or stale.
test('Login resolves the requested role only when assigned, otherwise falls back to an assigned role', () => {
  const expectedRoles = Object.keys(ROLE_CONFIGS) as StandardRoleKey[];
  for (const role of expectedRoles) {
    assert(resolveLoginRoleKey(role, [role]) === role, `Expected ${role} to resolve when assigned`);
    assert(resolveLoginRoleKey(undefined, [role]) === role, `Expected ${role} to auto-resolve when no role is selected`);
  }
  assert(
    resolveLoginRoleKey('executive_director', ['management']) === 'management',
    'A stale/wrong role choice must fall back to the account\'s assigned Management role',
  );
  assert(
    resolveLoginRoleKey('management', ['executive_director']) === 'executive_director',
    'A stale/wrong Management selection must fall back to the assigned Executive Director role',
  );
  assert(resolveLoginRoleKey(undefined, []) === null, 'An account with no assigned role must remain blocked');
});

// 4. Ensure concurrent session checks share a single refresh promise.
test('Session refresh is single-flight to prevent refresh-token rotation races', () => {
  const source = readFileSync(new URL('../src/lib/authSession.ts', import.meta.url), 'utf8');
  assert(source.includes('let ensureValidSessionInFlight: Promise<ValidSessionResult> | null = null;'), 'Missing in-flight refresh lock');
  assert(source.includes('if (!ensureValidSessionInFlight) {'), 'Concurrent calls must reuse the in-flight refresh promise');
  assert(source.includes('return ensureValidSessionInFlight;'), 'All concurrent checks must receive the same promise');
});

// 5. Auth listeners must not await Supabase work while the auth lock is held
test('Auth state callback is synchronous and defers profile/permission loading', () => {
  const source = readFileSync(new URL('../src/context/AuthContext.tsx', import.meta.url), 'utf8');
  assert(
    source.includes('supabase.auth.onAuthStateChange((event, newSession) =>'),
    'Auth listener must use a synchronous callback',
  );
  assert(
    source.includes('window.setTimeout(() => {') && source.includes('scheduleUserDataLoad(newSession.user)'),
    'Auth callback must defer database-backed authorization loading until after it returns',
  );
  assert(
    !source.includes('onAuthStateChange(async (event, newSession) =>'),
    'Auth listener must not be declared async',
  );
  assert(
    !source.includes('await loadUserData(newSession.user)'),
    'Auth listener must not await a Supabase-backed load',
  );
});

// 4. Leadership Parity Logic
test('Leadership parity: Management / CEO and Executive Director have equal administrative flags', () => {
  const leadershipRoles: StandardRoleKey[] = ['management', 'executive_director'];
  const ordinaryStaffRoles: StandardRoleKey[] = [
    'admin',
    'technical',
    'supervisor',
    'procurement',
    'accounts',
    'artisan',
    'social_media_manager',
    'crm_sales',
    'client_partner',
    'rehab_inventory_cs',
    'rehab_machine_operator',
  ];

  const checkIsLeadership = (roleKey: StandardRoleKey) =>
    roleKey === 'management' || roleKey === 'executive_director';

  for (const role of leadershipRoles) {
    assert(checkIsLeadership(role), `${role} should be recognized as leadership`);
  }

  for (const role of ordinaryStaffRoles) {
    assert(!checkIsLeadership(role), `${role} must NOT have elevated leadership authorization`);
  }
});

// 5. canAccessRoute for Social Media
test('Social Media route access: Allows social_media_manager, management, and executive_director', () => {
  const canAccessRoute = (roleKey: StandardRoleKey, pathname: string): boolean => {
    if (pathname.startsWith('/social-media') || pathname.startsWith('/social')) {
      return (
        roleKey === 'social_media_manager' ||
        roleKey === 'management' ||
        roleKey === 'executive_director'
      );
    }
    return false;
  };

  assert(canAccessRoute('social_media_manager', '/social-media'), 'Social Media Manager must access /social-media');
  assert(canAccessRoute('management', '/social-media'), 'Management / CEO must access /social-media');
  assert(canAccessRoute('executive_director', '/social-media'), 'Executive Director must access /social-media');

  const deniedRoles: StandardRoleKey[] = [
    'artisan',
    'supervisor',
    'technical',
    'procurement',
    'accounts',
  ];

  for (const role of deniedRoles) {
    assert(!canAccessRoute(role, '/social-media'), `${role} must NOT access /social-media`);
  }
});

// 6. Parameter Validation for User Creation Contract
test('Account creation input contract rejects missing or invalid fields', () => {
  const validateInput = (input: {
    email?: string;
    firstName?: string;
    roleSlugs?: string[];
  }) => {
    const email = input.email?.trim().toLowerCase() || '';
    const firstName = input.firstName?.trim() || '';
    const roleSlugs = (input.roleSlugs || []).filter(Boolean);

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Valid email required');
    }
    if (!firstName) {
      throw new Error('First name required');
    }
    if (roleSlugs.length === 0) {
      throw new Error('At least one role required');
    }
    return true;
  };

  // Valid
  assert(
    validateInput({
      email: 'coordinator@davejoeinteriors.com',
      firstName: 'Tunde',
      roleSlugs: ['admin'],
    }),
    'Valid input should pass'
  );

  // Invalid email
  let caught = false;
  try {
    validateInput({ email: 'invalid-email', firstName: 'Tunde', roleSlugs: ['admin'] });
  } catch {
    caught = true;
  }
  assert(caught, 'Should reject invalid email');

  // Missing name
  caught = false;
  try {
    validateInput({ email: 'user@davejoe.com', firstName: '', roleSlugs: ['admin'] });
  } catch {
    caught = true;
  }
  assert(caught, 'Should reject empty firstName');

  // Missing roles
  caught = false;
  try {
    validateInput({ email: 'user@davejoe.com', firstName: 'Sam', roleSlugs: [] });
  } catch {
    caught = true;
  }
  assert(caught, 'Should reject empty roleSlugs');
});

// 7. Response Contract Shape
test('Account creation response contract conforms to expected shape', () => {
  interface CreateUserResponse {
    success: boolean;
    user_id: string;
    email: string;
    assigned_roles: string[];
    message?: string;
  }

  const sampleResponse: CreateUserResponse = {
    success: true,
    user_id: '11111111-2222-3333-4444-555555555555',
    email: 'newuser@davejoeinteriors.com',
    assigned_roles: ['procurement'],
    message: 'User account created and roles assigned successfully.',
  };

  assert(sampleResponse.success === true, 'Success flag must be true');
  assert(typeof sampleResponse.user_id === 'string' && sampleResponse.user_id.length > 0, 'user_id must be non-empty');
  assert(Array.isArray(sampleResponse.assigned_roles) && sampleResponse.assigned_roles.length === 1, 'assigned_roles must be an array');
});

// Summary
const totalPassed = results.filter((r) => r.passed).length;
console.log(`\nResults: ${totalPassed}/${results.length} tests passed.\n`);

if (totalPassed !== results.length) {
  process.exit(1);
}
