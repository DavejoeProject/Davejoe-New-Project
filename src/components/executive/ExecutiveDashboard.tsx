import React from 'react';
import { CeoDashboard } from '../dashboard/CeoDashboard';
import { DashboardNavKey } from '../dashboard/Sidebar';

interface ExecutiveDashboardProps {
  initialModule?: DashboardNavKey;
}

/**
 * Executive Director Command Centre
 * Delivers exact functional, visual, module, and KPI parity with Management / CEO
 * while preserving the user's dynamic profile identity and Executive Director role title.
 */
export const ExecutiveDashboard: React.FC<ExecutiveDashboardProps> = ({
  initialModule = 'overview',
}) => {
  return <CeoDashboard initialModule={initialModule} />;
};

export default ExecutiveDashboard;
