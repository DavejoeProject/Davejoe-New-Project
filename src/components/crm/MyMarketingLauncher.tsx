import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Megaphone } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';

export const MyMarketingLauncher: React.FC = () => {
  const { hasPermission } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  if (!hasPermission('crm.capture') || location.pathname.startsWith('/my-marketing')) return null;

  return (
    <button
      type="button"
      onClick={() => navigate('/my-marketing')}
      className="fixed bottom-24 right-4 z-40 inline-flex min-h-12 items-center gap-2 rounded-full bg-[#087f5b] px-5 text-sm font-bold text-white shadow-xl shadow-emerald-950/20 transition hover:-translate-y-0.5 hover:bg-[#066b4d] focus:outline-none focus:ring-4 focus:ring-emerald-200"
      aria-label="Open My Marketing and Referrals"
    >
      <Megaphone size={17} />
      <span>My Marketing</span>
    </button>
  );
};
