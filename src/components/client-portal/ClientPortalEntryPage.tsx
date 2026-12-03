import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Building2,
  Loader2,
  LogOut,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabase';
import { getRouteForRole } from '../../services/authService';
import {
  ClientPortalAccessService,
  getClientPortalReasonMessage,
  ResolvedClientPortalSession,
} from '../../services/clientPortalAccessService';
import { ClientPortalAccessPanel } from './ClientPortalAccessPanel';

export const ClientPortalEntryPage: React.FC = () => {
  const { user, currentRoleKey, isLoading: authLoading, isInitialized, logout, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [checkingSession, setCheckingSession] = useState(true);
  const [resolvedSession, setResolvedSession] = useState<ResolvedClientPortalSession | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [isRecoveryMode, setIsRecoveryMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('mode') === 'recovery' || window.location.hash.includes('type=recovery');
  });

  const requestedReturnPath = (() => {
    const state = location.state as { from?: string } | null;
    if (
      state?.from &&
      (state.from.startsWith('/client-portal/dashboard') ||
        state.from.startsWith('/client-portal/projects/'))
    ) {
      return state.from;
    }
    return '/client-portal/dashboard';
  })();

  // Support Supabase PASSWORD_RECOVERY auth event & PKCE recovery links right inside /client-portal
  useEffect(() => {
    let active = true;

    const params = new URLSearchParams(location.search);
    const code = params.get('code');
    if (params.get('mode') === 'recovery' && code) {
      void supabase.auth.exchangeCodeForSession(code).then(({ error }) => {
        if (active && !error) {
          setIsRecoveryMode(true);
        }
      });
    }

    const { data: listener } = supabase.auth.onAuthStateChange((event) => {
      if (active && event === 'PASSWORD_RECOVERY') {
        setIsRecoveryMode(true);
      }
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [location.search]);

  const evaluateCurrentSession = useCallback(async () => {
    if (isRecoveryMode) {
      setCheckingSession(false);
      return;
    }

    setCheckingSession(true);
    try {
      const resolved =
        await ClientPortalAccessService.resolveAuthenticatedClientPortalSession();
      setResolvedSession(resolved);

      if (resolved.authenticated && resolved.authorized && !resolved.isInternalStaff) {
        navigate(requestedReturnPath, { replace: true });
      }
    } finally {
      setCheckingSession(false);
    }
  }, [isRecoveryMode, navigate, requestedReturnPath]);

  useEffect(() => {
    if (isInitialized && !authLoading) {
      void evaluateCurrentSession();
    }
  }, [isInitialized, authLoading, user?.id, evaluateCurrentSession]);

  const handleVerified = async () => {
    setIsRecoveryMode(false);
    await refreshProfile();
    navigate(requestedReturnPath, { replace: true });
  };

  const handleCancelRecovery = async () => {
    setIsRecoveryMode(false);
    navigate('/client-portal', { replace: true });
    await evaluateCurrentSession();
  };

  const handleStaffSignOut = async () => {
    setSigningOut(true);
    try {
      await logout();
      setResolvedSession(null);
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#f7faf9] text-slate-900 flex flex-col">
      {/* Top Navigation Bar */}
      <header className="w-full border-b border-slate-200/80 bg-white/90 backdrop-blur-sm">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link to="/client-portal" className="flex items-center gap-3">
            <img
              src="/logo.png"
              alt="Davejoe Interiors"
              className="h-9 w-auto object-contain"
            />
            <div className="hidden sm:block border-l border-slate-200 pl-3">
              <div className="text-sm font-bold tracking-tight text-slate-900">
                Davejoe Interiors
              </div>
              <div className="text-[11px] font-medium text-slate-500">
                Unified Client &amp; Project Partner Portal
              </div>
            </div>
          </Link>

          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-slate-600 hover:text-slate-900 px-3 py-1.5 rounded-lg hover:bg-slate-100 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Staff Login</span>
          </Link>
        </div>
      </header>

      {/* Main Centered Content */}
      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-10 sm:py-14">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left Column: Value & Governance Context */}
          <section className="lg:col-span-6 space-y-6">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#118c6e]">
                Client &amp; Partner Project Access
              </p>
              <h1 className="mt-2.5 text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-[1.12]">
                Verified visibility across every stage of your interior project.
              </h1>
              <p className="mt-4 text-sm sm:text-base text-slate-600 leading-relaxed max-w-xl">
                Review approved specifications, inspect pre-work surface findings, track
                quality-verified progress, and record formal project decisions directly with
                Davejoe Interiors.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <ShieldCheck className="w-4 h-4 text-[#18b892]" />
                  <span>Direct Registered Access</span>
                </div>
                <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                  Dedicated sign-in with your registered project email, portal password, and
                  project-level authority controls.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Building2 className="w-4 h-4 text-[#18b892]" />
                  <span>Designation-Scoped Views</span>
                </div>
                <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                  Dashboard sections and approvals automatically reflect your registered project
                  role.
                </p>
              </div>
            </div>
          </section>

          {/* Right Column: Access Card / Session Isolation State */}
          <section className="lg:col-span-6 w-full max-w-md mx-auto lg:max-w-none">
            {isRecoveryMode ? (
              <ClientPortalAccessPanel
                onVerified={handleVerified}
                initialRecoveryMode
                onCancelRecovery={handleCancelRecovery}
              />
            ) : checkingSession || authLoading ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center shadow-sm">
                <Loader2 className="w-7 h-7 text-[#18b892] animate-spin mx-auto mb-3" />
                <p className="text-sm font-medium text-slate-700">
                  Verifying client portal session...
                </p>
              </div>
            ) : resolvedSession?.authenticated && resolvedSession.isInternalStaff ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-7 sm:p-8 shadow-lg shadow-slate-900/5 space-y-5">
                <div className="flex items-start gap-3.5">
                  <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
                    <ShieldAlert className="w-5 h-5 text-amber-700" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">
                      Staff Session Active
                    </h2>
                    <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                      You are currently signed in to a Davejoe Interiors staff account. For
                      client data isolation, internal staff sessions do not automatically open
                      the Client Portal.
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      navigate(
                        currentRoleKey ? getRouteForRole(currentRoleKey) : '/login',
                        { replace: true }
                      )
                    }
                    className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[#18b892] hover:bg-[#139c7b] text-white font-semibold text-sm px-4 py-3 transition-colors cursor-pointer"
                  >
                    <span>Return to Staff Workspace</span>
                  </button>
                  <button
                    type="button"
                    disabled={signingOut}
                    onClick={handleStaffSignOut}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-sm px-4 py-3 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {signingOut ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <LogOut className="w-4 h-4" />
                    )}
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            ) : resolvedSession?.authenticated && !resolvedSession.authorized ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-7 sm:p-8 shadow-lg shadow-slate-900/5 space-y-5">
                <div className="flex items-start gap-3.5">
                  <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
                    <ShieldAlert className="w-5 h-5 text-red-700" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">
                      {resolvedSession.reason === 'service_unavailable'
                        ? 'Portal Service Temporarily Unavailable'
                        : 'Client Access Unavailable'}
                    </h2>
                    <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                      {getClientPortalReasonMessage(resolvedSession.reason)}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={signingOut}
                  onClick={handleStaffSignOut}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold text-sm px-4 py-3 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {signingOut ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <LogOut className="w-4 h-4" />
                  )}
                  <span>Sign Out &amp; Try Another Email</span>
                </button>
              </div>
            ) : (
              <ClientPortalAccessPanel onVerified={handleVerified} />
            )}
          </section>
        </div>
      </main>
    </div>
  );
};
