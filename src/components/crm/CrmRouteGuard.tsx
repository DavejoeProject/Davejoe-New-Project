import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';

export const CRM_OPERATIONS_PERMISSIONS = [
  'crm.operations.manage',
  'crm.reports.view',
  'crm.duplicates.review',
  'crm.attribution.correct',
  'crm.transactions.verify',
  'crm.cross_company.manage',
] as const;

export const CrmRouteGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, profile, isLoading, isInitialized, hasPermission, hasCompanyAccess } = useAuth();

  if (isLoading || !isInitialized) {
    return <div className="min-h-screen grid place-items-center bg-slate-50 text-sm text-slate-500">Verifying CRM access…</div>;
  }
  if (!user || profile?.status?.toLowerCase().trim() !== 'active') {
    return <Navigate to="/login" replace />;
  }
  if (!hasCompanyAccess('davejoe_interiors') || !hasPermission('crm.view')) {
    return <Navigate to="/access-denied" replace />;
  }
  return <>{children}</>;
};

export const CrmOperationsRouteGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, profile, isLoading, isInitialized, hasPermission } = useAuth();

  if (isLoading || !isInitialized) {
    return <div className="min-h-screen grid place-items-center bg-slate-50 text-sm text-slate-500">Verifying CRM operations access…</div>;
  }
  if (!user || profile?.status?.toLowerCase().trim() !== 'active') {
    return <Navigate to="/login" replace />;
  }
  const hasOperationsPermission = CRM_OPERATIONS_PERMISSIONS.some((perm) => hasPermission(perm));
  if (!hasOperationsPermission) {
    return <Navigate to="/access-denied" replace />;
  }
  return <>{children}</>;
};

