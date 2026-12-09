import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Package,
  FileText,
  ShoppingCart,
  Truck,
  Boxes,
  RotateCcw,
  Scale,
} from 'lucide-react';

import { getManagementBasePath } from '../../lib/routeUtils';

export type MaterialsTabKey =
  | 'overview'
  | 'directory'
  | 'requests'
  | 'procurement'
  | 'deliveries'
  | 'stock'
  | 'losses-returns'
  | 'reconciliation';

interface MaterialsNavTabsProps {
  activeTab: MaterialsTabKey;
}

export const MaterialsNavTabs: React.FC<MaterialsNavTabsProps> = ({ activeTab }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const basePath = getManagementBasePath(location.pathname);

  const tabs: Array<{
    key: MaterialsTabKey;
    label: string;
    path: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  }> = [
    {
      key: 'overview',
      label: 'Materials',
      path: `${basePath}/materials`,
      icon: LayoutDashboard,
    },
    {
      key: 'directory',
      label: 'Directory',
      path: `${basePath}/materials/directory`,
      icon: Package,
    },
    {
      key: 'requests',
      label: 'Requests',
      path: `${basePath}/materials/requests`,
      icon: FileText,
    },
    {
      key: 'procurement',
      label: 'Procurement',
      path: `${basePath}/materials/procurement`,
      icon: ShoppingCart,
    },
    {
      key: 'deliveries',
      label: 'Deliveries',
      path: `${basePath}/materials/deliveries`,
      icon: Truck,
    },
    {
      key: 'stock',
      label: 'Stock',
      path: `${basePath}/materials/stock`,
      icon: Boxes,
    },
    {
      key: 'losses-returns',
      label: 'Losses & Returns',
      path: `${basePath}/materials/losses-returns`,
      icon: RotateCcw,
    },
    {
      key: 'reconciliation',
      label: 'Reconciliation',
      path: `${basePath}/materials/reconciliation`,
      icon: Scale,
    },
  ];

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-1.5 sm:p-2 flex items-center gap-1.5 overflow-x-auto custom-scrollbar">
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.key;

        return (
          <button
            key={tab.key}
            type="button"
            onClick={() => {
              if (location.pathname !== tab.path) {
                navigate(tab.path);
              }
            }}
            className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
              isActive
                ? 'bg-[#18b892]/10 text-[#18b892] border border-[#18b892]/25 shadow-2xs font-bold'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 border border-transparent'
            }`}
          >
            <Icon
              className={`w-4 h-4 shrink-0 ${
                isActive ? 'text-[#18b892]' : 'text-slate-400 group-hover:text-slate-600'
              }`}
              strokeWidth={isActive ? 2.2 : 1.8}
            />
            <span>{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
};

export default MaterialsNavTabs;
