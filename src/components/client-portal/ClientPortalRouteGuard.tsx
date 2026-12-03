import React, { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import {
  ClientPortalAccessService,
  ResolvedClientPortalSession,
} from '../../services/clientPortalAccessService';

interface ClientPortalRouteGuardProps {
  children: React.ReactNode;
}

/**
 * Dedicated session-isolated route guard for `/client-portal/dashboard` and
 * `/client-portal/projects/:projectId`.
 *
 * Security invariants enforced:
 *  - Unauthenticated requests redirect to `/client-portal`.
 *  - Internal staff sessions (including Management & Executive Director) NEVER
 *    automatically gain access to the client portal dashboard.
 *  - Requires verified active profile, active `client_contacts`,
 *    `clients.portal_enabled = true`, and at least one active non-revoked
 *    `client_project_access` record derived from `auth.uid()`.
 *  - Re-validates cleanly when `user.id` changes or after page refresh.
 */
export const ClientPortalRouteGuard: React.FC<ClientPortalRouteGuardProps> = ({
  children,
}) => {
  const { user, isLoading: authLoading, isInitialized } = useAuth();
  const location = useLocation();
  const [resolved, setResolved] = useState<ResolvedClientPortalSession | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const verify = async () => {
      if (!isInitialized || authLoading) return;
      if (!user) {
        if (!cancelled) {
          setResolved(null);
          setChecking(false);
        }
        return;
      }

      setChecking(true);
      try {
        const result =
          await ClientPortalAccessService.resolveAuthenticatedClientPortalSession();
        if (!cancelled) {
          setResolved(result);
        }
      } catch {
        if (!cancelled) {
          setResolved({
            authenticated: true,
            authorized: false,
            isInternalStaff: false,
            reason: 'verification_failed',
            activeProjectIds: [],
          });
        }
      } finally {
        if (!cancelled) {
          setChecking(false);
        }
      }
    };

    void verify();
    return () => {
      cancelled = true;
    };
  }, [isInitialized, authLoading, user?.id]);

  if (!isInitialized || authLoading || checking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f7faf9] px-4">
        <div className="text-center">
          <Loader2 className="w-8 h-8 text-[#18b892] animate-spin mx-auto mb-3" />
          <p className="text-sm font-medium text-slate-600">
            Verifying your authorized project access...
          </p>
        </div>
      </div>
    );
  }

  if (!user || !resolved || !resolved.authorized || resolved.isInternalStaff) {
    return (
      <Navigate
        to="/client-portal"
        state={{ from: location.pathname }}
        replace
      />
    );
  }

  return <>{children}</>;
};
