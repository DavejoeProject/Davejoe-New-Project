import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';

export const MarketingRouteGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, profile, isLoading, isInitialized, hasPermission } = useAuth();

  if (isLoading || !isInitialized) {
    return <div className="min-h-screen grid place-items-center bg-slate-50 text-sm text-slate-500">Verifying marketing access…</div>;
  }
  if (!user || profile?.status?.toLowerCase().trim() !== 'active') {
    return <Navigate to="/login" replace />;
  }
  if (!hasPermission('crm.capture')) {
    return <Navigate to="/access-denied" replace />;
  }
  return <>{children}</>;
};
