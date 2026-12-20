import React, { createContext, useContext, useEffect, useState, useMemo, useCallback, useRef } from 'react';
import type { User, Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { companyAccessIncludes } from '../lib/company';
import {
  AuthService,
  UserProfile,
  StandardRoleKey,
  ROLE_CONFIGS,
  normalizeRoleKey,
  getRouteForRole,
} from '../services/authService';
import { ensureValidSession, isJwtExpiredError } from '../lib/authSession';

export interface AuthContextType {
  user: User | null;
  session: Session | null;
  profile: UserProfile | null;
  assignedRoles: string[];
  permissions: string[];
  companyAccess: string[];
  currentRoleKey: StandardRoleKey | null;
  isLoading: boolean;
  isInitialized: boolean;
  login: (params: { email: string; password: string; selectedRole?: string }) => Promise<{ redirectRoute: string }>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  hasRole: (roleInput: string) => boolean;
  hasPermission: (permission: string) => boolean;
  hasAnyPermission: (permissions: string[]) => boolean;
  hasAllPermissions: (permissions: string[]) => boolean;
  hasCompanyAccess: (companySlug: string) => boolean;
  canAccessRoute: (pathname: string) => boolean;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [assignedRoles, setAssignedRoles] = useState<string[]>([]);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [companyAccess, setCompanyAccess] = useState<string[]>([]);
  const [currentRoleKey, setCurrentRoleKey] = useState<StandardRoleKey | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isInitialized, setIsInitialized] = useState<boolean>(false);
  const authLoadSequence = useRef(0);
  const authLoginInProgress = useRef(false);

  // Authoritatively load user profile, roles, and permissions from the database.
  // A failed or stale refresh must never leave a previous user's permission cache active.
  const loadUserData = useCallback(async (authUser: User) => {
    const requestSequence = ++authLoadSequence.current;
    try {
      // Ensure we have a valid session token before querying database
      const { session: currentSession } = await ensureValidSession();
      if (requestSequence !== authLoadSequence.current) return;
      if (!currentSession || currentSession.user.id !== authUser.id) {
        console.warn('[AuthContext] Cannot load user data without a matching valid session.');
        if (requestSequence === authLoadSequence.current) {
          setProfile(null);
          setAssignedRoles([]);
          setPermissions([]);
          setCompanyAccess([]);
          setCurrentRoleKey(null);
        }
        return;
      }

      const [userProfile, { assignedSlugs, assignedNames }] = await Promise.all([
        AuthService.getProfile(authUser.id),
        AuthService.getUserRolesDetailed(authUser.id),
      ]);

      if (requestSequence !== authLoadSequence.current) return;
      const roles = Array.from(new Set([...assignedSlugs, ...assignedNames]));

      setProfile(userProfile);

      // Verify active account status: inactive, suspended, or pending users are immediately blocked
      const statusLower = userProfile?.status?.toLowerCase().trim();
      const isActive = statusLower === 'active';

      if (!isActive) {
        console.warn(
          `[AuthContext] User ${authUser.id} account status is "${userProfile?.status}". Workspace access revoked.`
        );
        setAssignedRoles([]);
        setPermissions([]);
        setCompanyAccess([]);
        setCurrentRoleKey(null);
        return;
      }

      setAssignedRoles(roles);

      // Read any active role preference from session storage (e.g. from login role dropdown)
      const storedPreference = typeof window !== 'undefined'
        ? sessionStorage.getItem('davejoe_active_role_preference')
        : null;
      const normalizedPreference = normalizeRoleKey(storedPreference);

      // Check if user has the preferred role in their actual database roles
      const hasPreferredRole = Boolean(
        normalizedPreference && (
          assignedSlugs.some((s) => normalizeRoleKey(s) === normalizedPreference) ||
          roles.some((r) => normalizeRoleKey(r) === normalizedPreference)
        )
      );

      // Check authoritative database role slug strictly by the 'slug' column
      const hasExecutiveDirector =
        assignedSlugs.some((s) => s.toLowerCase().trim() === 'executive_director' || normalizeRoleKey(s) === 'executive_director') ||
        roles.some((r) => normalizeRoleKey(r) === 'executive_director');

      const isManagement =
        assignedSlugs.some((s) => s.toLowerCase().trim() === 'management') ||
        roles.some((r) => normalizeRoleKey(r) === 'management');

      const isAdmin =
        assignedSlugs.some((s) => s.toLowerCase().trim() === 'admin') ||
        roles.some((r) => normalizeRoleKey(r) === 'admin');

      const isTechnical =
        assignedSlugs.some((s) => s.toLowerCase().trim() === 'technical') ||
        roles.some((r) => normalizeRoleKey(r) === 'technical');

      const isSupervisor =
        assignedSlugs.some((s) => s.toLowerCase().trim() === 'supervisor') ||
        roles.some((r) => normalizeRoleKey(r) === 'supervisor');

      const isProcurement =
        assignedSlugs.some((s) => s.toLowerCase().trim() === 'procurement') ||
        roles.some((r) => normalizeRoleKey(r) === 'procurement');

      const isAccounts =
        assignedSlugs.some((s) => s.toLowerCase().trim() === 'accounts') ||
        roles.some((r) => normalizeRoleKey(r) === 'accounts');

      const isArtisan =
        assignedSlugs.some((s) => s.toLowerCase().trim() === 'artisan') ||
        roles.some((r) => normalizeRoleKey(r) === 'artisan');

      const isSocialMedia =
        assignedSlugs.some((s) => s.toLowerCase().trim() === 'social_media_manager') ||
        roles.some((r) => normalizeRoleKey(r) === 'social_media_manager');

      const isCrmSales =
        assignedSlugs.some((s) => s.toLowerCase().trim() === 'crm_sales') ||
        roles.some((r) => normalizeRoleKey(r) === 'crm_sales');

      const isClientPartner =
        assignedSlugs.some((s) => s.toLowerCase().trim() === 'client_partner') ||
        roles.some((r) => normalizeRoleKey(r) === 'client_partner');

      const isRehabInventoryCs =
        assignedSlugs.some((s) => s.toLowerCase().trim() === 'rehab_inventory_cs') ||
        roles.some((r) => normalizeRoleKey(r) === 'rehab_inventory_cs');

      const isRehabMachineOperator =
        assignedSlugs.some((s) => s.toLowerCase().trim() === 'rehab_machine_operator') ||
        roles.some((r) => normalizeRoleKey(r) === 'rehab_machine_operator');

      const [userPermissions, companyAccessRes] = await Promise.all([
        AuthService.getUserPermissions(authUser.id),
        AuthService.getUserCompanyAccess(authUser.id),
      ]);
      if (requestSequence !== authLoadSequence.current) return;
      setPermissions(userPermissions);

      if (companyAccessRes.tableAvailable) {
        setCompanyAccess(companyAccessRes.slugs);
      } else {
        // Fallback before multi-company migration is applied to remote DB: strict role-derived isolation
        // (external client_partner accounts never receive general company membership)
        const derivedCompanies: string[] = [];
        const holdsDavejoeRole =
          isManagement ||
          hasExecutiveDirector ||
          isAdmin ||
          isTechnical ||
          isSupervisor ||
          isProcurement ||
          isAccounts ||
          isArtisan ||
          isSocialMedia ||
          isCrmSales;
        const holdsRehabRole =
          isRehabInventoryCs ||
          isRehabMachineOperator ||
          isManagement ||
          hasExecutiveDirector;
        if (holdsDavejoeRole) derivedCompanies.push('davejoe_interiors');
        if (holdsRehabRole) derivedCompanies.push('rehab_global');
        setCompanyAccess(derivedCompanies);
      }

      // Active role key is derived strictly from public.user_roles -> public.roles (slug column)
      // If user holds multiple roles and selected one of them, respect that database-verified choice!
      let validatedRoleKey: StandardRoleKey | null = null;
      if (hasPreferredRole && normalizedPreference) {
        validatedRoleKey = normalizedPreference;
      } else if (isManagement) {
        validatedRoleKey = 'management';
      } else if (hasExecutiveDirector) {
        validatedRoleKey = 'executive_director';
      } else if (isAdmin) {
        validatedRoleKey = 'admin';
      } else if (isTechnical) {
        validatedRoleKey = 'technical';
      } else if (isSupervisor) {
        validatedRoleKey = 'supervisor';
      } else if (isProcurement) {
        validatedRoleKey = 'procurement';
      } else if (isAccounts) {
        validatedRoleKey = 'accounts';
      } else if (isRehabInventoryCs) {
        validatedRoleKey = 'rehab_inventory_cs';
      } else if (isRehabMachineOperator) {
        validatedRoleKey = 'rehab_machine_operator';
      } else if (isArtisan) {
        validatedRoleKey = 'artisan';
      } else if (isSocialMedia) {
        validatedRoleKey = 'social_media_manager';
      } else if (isCrmSales) {
        validatedRoleKey = 'crm_sales';
      } else if (isClientPartner) {
        validatedRoleKey = 'client_partner';
      } else if (assignedSlugs.length > 0) {
        validatedRoleKey = normalizeRoleKey(assignedSlugs[0]);
      } else if (roles.length > 0) {
        validatedRoleKey = normalizeRoleKey(roles[0]);
      }

      setCurrentRoleKey(validatedRoleKey);
    } catch (err) {
      console.warn('[AuthContext] Error loading user authorization data:', err);
      if (requestSequence === authLoadSequence.current) {
        setProfile(null);
        setAssignedRoles([]);
        setPermissions([]);
        setCompanyAccess([]);
        setCurrentRoleKey(null);
      }
    }
  }, []);

  // Initialize auth state and subscribe to changes
  useEffect(() => {
    let mounted = true;

    async function initAuth() {
      try {
        const { session: validSession, user: validUser, error: sessionErr } = await ensureValidSession();

        if (sessionErr) {
          console.warn('[AuthContext] Session verification warning:', sessionErr.message || sessionErr);
        }

        if (mounted) {
          setSession(validSession);
          setUser(validUser);

          if (validUser) {
            await loadUserData(validUser);
          } else {
            // Clean unauthenticated state
            setProfile(null);
            setAssignedRoles([]);
            setPermissions([]);
            setCompanyAccess([]);
            setCurrentRoleKey(null);
          }
        }
      } catch (err) {
        console.warn('[AuthContext] Auth initialization error:', err);
      } finally {
        if (mounted) {
          setIsLoading(false);
          setIsInitialized(true);
        }
      }
    }

    initAuth();

    // Keep the Supabase auth callback synchronous. Supabase invokes auth listeners
    // while holding its internal auth lock; awaiting session/database calls here can
    // deadlock sign-in/refresh and cause repeated refresh-token requests.
    const scheduleUserDataLoad = (authUser: User) => {
      window.setTimeout(() => {
        if (!mounted) return;
        void loadUserData(authUser).catch((err) => {
          console.warn('[AuthContext] Deferred authorization refresh failed:', err);
        });
      }, 0);
    };

    // Listen to Supabase auth state changes without awaiting Supabase work in the callback.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (!mounted) return;

      if (event === 'TOKEN_REFRESHED' && newSession) {
        setSession(newSession);
        setUser(newSession.user);
      } else if (event === 'SIGNED_IN' && newSession?.user) {
        setSession(newSession);
        setUser(newSession.user);
        // The password login path performs one authoritative load after signIn
        // returns. Do not start a second concurrent load for the same transition.
        if (!authLoginInProgress.current) {
          scheduleUserDataLoad(newSession.user);
        }
      } else if (event === 'USER_UPDATED' && newSession?.user) {
        setSession(newSession);
        setUser(newSession.user);
        scheduleUserDataLoad(newSession.user);
      } else if (event === 'SIGNED_OUT') {
        authLoadSequence.current += 1;
        setSession(null);
        setUser(null);
        setProfile(null);
        setAssignedRoles([]);
        setPermissions([]);
        setCompanyAccess([]);
        setCurrentRoleKey(null);
      }
      setIsLoading(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [loadUserData]);

  // Live RBAC cache synchronization when role_permissions, user_roles, user_permissions, or user_company_access change
  useEffect(() => {
    if (!user?.id) return;

    const channel = supabase
      .channel(`rbac-live-sync-${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'role_permissions' },
        () => {
          loadUserData(user);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_roles', filter: `user_id=eq.${user.id}` },
        () => {
          loadUserData(user);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_permissions', filter: `user_id=eq.${user.id}` },
        () => {
          loadUserData(user);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_company_access', filter: `user_id=eq.${user.id}` },
        () => {
          loadUserData(user);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user, loadUserData]);

  const refreshProfile = useCallback(async () => {
    if (user) {
      await loadUserData(user);
    }
  }, [user, loadUserData]);

  const login = useCallback(
    async (params: { email: string; password: string; selectedRole?: string }) => {
      setIsLoading(true);
      authLoginInProgress.current = true;
      try {
        const result = await AuthService.signIn(params);
        setUser(result.user);
        setSession(result.session);
        setProfile(result.profile);
        setAssignedRoles(result.assignedRoles);
        setPermissions(result.permissions);
        setCurrentRoleKey(result.primaryRoleKey);
        await loadUserData(result.user);

        return { redirectRoute: result.redirectRoute };
      } finally {
        authLoginInProgress.current = false;
        setIsLoading(false);
      }
    },
    [loadUserData]
  );

  const logout = useCallback(async () => {
    authLoadSequence.current += 1;
    setIsLoading(true);
    try {
      await AuthService.signOut();
      setUser(null);
      setSession(null);
      setProfile(null);
      setAssignedRoles([]);
      setPermissions([]);
      setCompanyAccess([]);
      setCurrentRoleKey(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const hasRole = useCallback(
    (roleInput: string): boolean => {
      const targetKey = normalizeRoleKey(roleInput);
      if (!targetKey) return false;
      if (currentRoleKey === targetKey) return true;
      return assignedRoles.some((r) => normalizeRoleKey(r) === targetKey);
    },
    [currentRoleKey, assignedRoles]
  );

  const hasPermission = useCallback(
    (permission: string): boolean => {
      const target = permission.trim().toLowerCase();
      if (!target) return false;
      return permissions.some((p) => p.trim().toLowerCase() === target);
    },
    [permissions]
  );

  const hasAnyPermission = useCallback(
    (perms: string[]): boolean => {
      return perms.some((p) => hasPermission(p));
    },
    [hasPermission]
  );

  const hasAllPermissions = useCallback(
    (perms: string[]): boolean => {
      return perms.every((p) => hasPermission(p));
    },
    [hasPermission]
  );

  const hasCompanyAccess = useCallback(
    (companySlug: string): boolean => {
      return companyAccessIncludes(companyAccess, companySlug);
    },
    [companyAccess]
  );

  const canAccessRoute = useCallback(
    (pathname: string): boolean => {
      if (!user) return false;
      if (!profile?.status || profile.status.toLowerCase().trim() !== 'active') {
        return false;
      }

      const isLeadership =
        currentRoleKey === 'management' ||
        currentRoleKey === 'executive_director' ||
        hasRole('management') ||
        hasRole('executive_director');

      // Rehab Global Resources workspace isolation (requires company access AND explicit permission/role)
      if (pathname.startsWith('/rehab/inventory-service')) {
        if (!hasCompanyAccess('rehab_global')) return false;
        if (!hasPermission('rehab.dashboard.inventory_cs')) return false;
        return currentRoleKey === 'rehab_inventory_cs' || hasRole('rehab_inventory_cs') || isLeadership;
      }
      if (pathname.startsWith('/rehab/operator')) {
        if (!hasCompanyAccess('rehab_global')) return false;
        if (!hasPermission('rehab.dashboard.operator')) return false;
        return currentRoleKey === 'rehab_machine_operator' || hasRole('rehab_machine_operator') || isLeadership;
      }
      if (pathname.startsWith('/rehab')) {
        return false;
      }

      const isDavejoeInternalStaff =
        hasRole('management') ||
        hasRole('executive_director') ||
        hasRole('admin') ||
        hasRole('technical') ||
        hasRole('supervisor') ||
        hasRole('procurement') ||
        hasRole('accounts') ||
        hasRole('artisan') ||
        hasRole('social_media_manager') ||
        hasRole('crm_sales');

      // Client portal routes require an isolated non-staff client_partner session
      if (pathname.startsWith('/client-portal') || pathname.startsWith('/client')) {
        return (
          !isDavejoeInternalStaff &&
          !hasCompanyAccess('rehab_global') &&
          (currentRoleKey === 'client_partner' || hasRole('client_partner'))
        );
      }

      // All Davejoe routes strictly require davejoe_interiors company access
      if (!hasCompanyAccess('davejoe_interiors')) {
        return false;
      }

      // Leadership has operational oversight across all internal Davejoe operational modules
      if (isLeadership) return true;

      if (pathname.startsWith('/admin')) {
        return currentRoleKey === 'admin' || hasRole('admin');
      }
      if (pathname.startsWith('/management')) {
        return hasRole('management');
      }
      if (pathname.startsWith('/executive')) {
        return hasRole('executive_director');
      }
      if (pathname.startsWith('/technical')) {
        return currentRoleKey === 'technical' || hasRole('technical');
      }
      if (pathname.startsWith('/supervisor')) {
        return currentRoleKey === 'supervisor' || hasRole('supervisor');
      }
      if (pathname.startsWith('/attendance')) {
        return currentRoleKey === 'supervisor' || hasRole('supervisor');
      }
      if (pathname.startsWith('/procurement')) {
        return currentRoleKey === 'procurement' || hasRole('procurement');
      }
      if (pathname.startsWith('/accounts')) {
        return currentRoleKey === 'accounts' || hasRole('accounts');
      }
      if (pathname.startsWith('/artisan')) {
        return currentRoleKey === 'artisan' || hasRole('artisan') || currentRoleKey === 'supervisor' || hasRole('supervisor');
      }
      if (pathname.startsWith('/social-media') || pathname.startsWith('/social')) {
        return currentRoleKey === 'social_media_manager' || hasRole('social_media_manager');
      }
      if (pathname.startsWith('/crm')) {
        return (currentRoleKey === 'crm_sales' || hasRole('crm_sales')) && hasPermission('crm.view');
      }
      return false;
    },
    [user, profile, currentRoleKey, hasRole, hasPermission, hasCompanyAccess]
  );

  const value = useMemo(
    () => ({
      user,
      session,
      profile,
      assignedRoles,
      permissions,
      companyAccess,
      currentRoleKey,
      isLoading,
      isInitialized,
      login,
      logout,
      refreshProfile,
      hasRole,
      hasPermission,
      hasAnyPermission,
      hasAllPermissions,
      hasCompanyAccess,
      canAccessRoute,
    }),
    [
      user,
      session,
      profile,
      assignedRoles,
      permissions,
      companyAccess,
      currentRoleKey,
      isLoading,
      isInitialized,
      login,
      logout,
      refreshProfile,
      hasRole,
      hasPermission,
      hasAnyPermission,
      hasAllPermissions,
      hasCompanyAccess,
      canAccessRoute,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
