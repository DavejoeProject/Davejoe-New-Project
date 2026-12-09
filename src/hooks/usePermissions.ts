import { useAuth } from './useAuth';

export const usePermissions = () => {
  const {
    permissions,
    hasPermission,
    hasAnyPermission,
    hasAllPermissions,
    currentRoleKey,
  } = useAuth();

  const isExecutiveDirector = currentRoleKey === 'executive_director';
  const isLeadership =
    currentRoleKey === 'management' || currentRoleKey === 'executive_director';

  return {
    permissions,
    hasPermission,
    hasAnyPermission,
    hasAllPermissions,
    isManagement: isLeadership,
    isExecutiveDirector,
    isLeadership,
  };
};
