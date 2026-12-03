import React, { useState } from 'react';
import { BrandLogo } from './BrandLogo';
import { LoginForm } from './LoginForm';
import {
  LeftSupportingMessage,
  UpperRightSupportingMessage,
} from './SupportingMessages';
import { BackgroundDecorations } from './BackgroundDecorations';
import { useAuth } from '../hooks/useAuth';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { getRouteForRole } from '../services/authService';
import { PWAInstallButton } from './pwa/PWAInstallButton';
import { ClientPortalAccessPanel } from './client-portal/ClientPortalAccessPanel';
import { ArrowUpRight, Building2 } from 'lucide-react';

export const LoginPage: React.FC = () => {
  const { user, currentRoleKey, isInitialized, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [showClientPortalModal, setShowClientPortalModal] = useState(false);

  // If already logged in with a valid role, forward to dashboard
  if (isInitialized && user && currentRoleKey) {
    const targetRoute = getRouteForRole(currentRoleKey);
    return <Navigate to={targetRoute} replace />;
  }

  const handleClientVerified = async () => {
    setShowClientPortalModal(false);
    await refreshProfile();
    navigate('/client-portal/dashboard', { replace: true });
  };

  return (
    <main className="relative min-h-screen w-full flex flex-col items-center justify-center p-4 sm:p-6 lg:p-10 select-auto overflow-x-hidden">
      {/* Background waves, mint gradients, and architectural render */}
      <BackgroundDecorations />

      {/* Top-Right Dedicated CLIENT PORTAL Action (Visible on Mobile & Desktop) */}
      <div className="fixed sm:absolute top-4 right-4 sm:top-6 sm:right-6 xl:top-7 xl:right-12 z-30 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setShowClientPortalModal(true)}
          className="inline-flex items-center gap-2 rounded-xl bg-[#18b892] hover:bg-[#139c7b] active:bg-[#0f8568] text-white font-bold text-xs sm:text-sm tracking-wide uppercase px-4 sm:px-5 py-2.5 sm:py-3 shadow-lg shadow-[#18b892]/30 ring-1 ring-white/25 transition-all cursor-pointer"
        >
          <Building2 className="w-4 h-4 shrink-0" />
          <span>CLIENT PORTAL</span>
          <ArrowUpRight className="w-4 h-4 shrink-0" />
        </button>
      </div>

      {/* Desktop Upper-Right Supporting Pillar (PLAN MANAGE EXECUTE DELIVER) */}
      <div className="absolute top-24 right-8 xl:top-28 xl:right-16 z-10 pointer-events-none">
        <UpperRightSupportingMessage />
      </div>

      {/* Desktop Lower-Left Supporting Message (People. Projects. Progress.) */}
      <div className="absolute left-8 xl:left-16 top-[54%] -translate-y-1/2 z-10 pointer-events-none">
        <LeftSupportingMessage />
      </div>

      {/* Central Interactive Column: Brand Header + Staff Login Panel */}
      <div className="w-full flex flex-col items-center justify-center z-10 my-auto pt-14 sm:pt-6 pb-6">
        {/* Brand Area */}
        <div className="mb-6 sm:mb-8">
          <BrandLogo />
        </div>

        {/* Primary Enterprise Staff Login Card */}
        <div className="w-full flex justify-center">
          <LoginForm />
        </div>

        {/* Optional Quick PWA Install Action */}
        <div className="mt-4 flex justify-center">
          <PWAInstallButton variant="outline" size="sm" />
        </div>
      </div>

      {/* Clean Modern Client Portal Access Modal */}
      {showClientPortalModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Access Your Project"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-950/55 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowClientPortalModal(false);
            }
          }}
        >
          <div className="w-full max-w-md space-y-3">
            <ClientPortalAccessPanel
              compact
              onVerified={handleClientVerified}
              onClose={() => setShowClientPortalModal(false)}
            />
            <div className="text-center">
              <Link
                to="/client-portal"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/90 hover:text-white transition-colors"
              >
                <span>Open dedicated Client Portal page</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>
      )}
    </main>
  );
};
