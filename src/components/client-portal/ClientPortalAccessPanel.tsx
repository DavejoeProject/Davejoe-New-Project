import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import {
  ClientPortalAccessService,
  normalizeClientEmail,
  sanitizeClientPortalError,
} from '../../services/clientPortalAccessService';

interface ClientPortalAccessPanelProps {
  onVerified: () => void;
  onClose?: () => void;
  compact?: boolean;
  initialRecoveryMode?: boolean;
  onCancelRecovery?: () => void;
}

type AccessStep = 'email' | 'password' | 'recovery';

export const ClientPortalAccessPanel: React.FC<ClientPortalAccessPanelProps> = ({
  onVerified,
  onClose,
  compact = false,
  initialRecoveryMode = false,
  onCancelRecovery,
}) => {
  const [step, setStep] = useState<AccessStep>(initialRecoveryMode ? 'recovery' : 'email');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [isInternalStaffError, setIsInternalStaffError] = useState(false);
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSendingReset, setIsSendingReset] = useState(false);

  useEffect(() => {
    if (initialRecoveryMode) {
      setStep('recovery');
      setError(null);
      setIsInternalStaffError(false);
    }
  }, [initialRecoveryMode]);

  const handleEmailStepSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResetMessage(null);
    setIsInternalStaffError(false);
    setIsSubmitting(true);

    try {
      const result = await ClientPortalAccessService.checkClientEmailEligibility(email);
      if (!result.canProceedToPassword) {
        setIsInternalStaffError(Boolean(result.isInternalStaff));
        setError(
          result.message ||
            'Project portal access is not available for this email address.'
        );
        return;
      }

      setEmail(result.normalizedEmail);
      setPassword('');
      setStep('password');
    } catch (err) {
      setError(
        sanitizeClientPortalError(
          err,
          'Please enter a valid registered email address and try again.'
        )
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePasswordStepSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResetMessage(null);
    setIsInternalStaffError(false);
    setIsSubmitting(true);

    try {
      const result = await ClientPortalAccessService.authenticateClientWithPassword(
        email,
        password
      );
      if (!result.success) {
        setIsInternalStaffError(Boolean(result.isInternalStaff));
        setError(
          result.error ||
            'Unable to sign in to the project portal. Please verify your credentials.'
        );
        return;
      }
      onVerified();
    } catch (err) {
      setError(
        sanitizeClientPortalError(
          err,
          'Unable to sign in right now. Please try again.'
        )
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSendPasswordSetup = async () => {
    setError(null);
    setResetMessage(null);
    setIsInternalStaffError(false);
    setIsSendingReset(true);

    try {
      const res = await ClientPortalAccessService.requestClientPasswordReset(email);
      if (!res.success) {
        setIsInternalStaffError(Boolean(res.isInternalStaff));
        setError(res.message);
        return;
      }
      setResetMessage(res.message);
    } catch (err) {
      setError(
        sanitizeClientPortalError(
          err,
          'Unable to send password setup email right now. Please try again.'
        )
      );
    } finally {
      setIsSendingReset(false);
    }
  };

  const handleRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsInternalStaffError(false);

    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match. Please re-enter carefully.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await ClientPortalAccessService.completeClientPasswordRecovery(newPassword);
      if (!res.success) {
        setIsInternalStaffError(Boolean(res.isInternalStaff));
        setError(res.error || 'Unable to set your portal password.');
        return;
      }
      onVerified();
    } catch (err) {
      setError(
        sanitizeClientPortalError(
          err,
          'Unable to complete password setup right now.'
        )
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBackToEmail = () => {
    setStep('email');
    setPassword('');
    setError(null);
    setResetMessage(null);
    setIsInternalStaffError(false);
    if (initialRecoveryMode && onCancelRecovery) {
      onCancelRecovery();
    }
  };

  return (
    <div
      className={`w-full bg-white border border-slate-200/90 rounded-2xl shadow-xl shadow-slate-950/10 ${
        compact ? 'p-6 sm:p-7' : 'p-7 sm:p-9'
      }`}
    >
      <div className="flex items-start justify-between gap-4 mb-6">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-[#118c6e] mb-2">
            <ShieldCheck className="w-4 h-4 text-[#18b892]" />
            <span>Davejoe Client Portal</span>
          </div>
          <h2 className="text-2xl sm:text-[26px] font-bold tracking-tight text-slate-900 leading-tight">
            {step === 'recovery' ? 'Set Your Portal Password' : 'Access Your Project'}
          </h2>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            {step === 'recovery'
              ? 'Create your portal password to securely access your authorized Davejoe Interiors projects.'
              : 'Enter the email address registered with Davejoe Interiors to access your project portal.'}
          </p>
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close client portal access panel"
            className="text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors cursor-pointer"
          >
            Close
          </button>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="mb-5 rounded-xl border border-red-200 bg-red-50/90 px-4 py-3 text-sm text-red-700 leading-snug space-y-2"
        >
          <p>{error}</p>
          {isInternalStaffError && (
            <div>
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-red-800 underline hover:text-red-950"
              >
                <span>Go to Staff Login</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}
        </div>
      )}

      {resetMessage && (
        <div
          role="status"
          className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-sm text-emerald-800 leading-snug flex items-start gap-2.5"
        >
          <CheckCircle2 className="w-4 h-4 text-[#18b892] shrink-0 mt-0.5" />
          <span>{resetMessage}</span>
        </div>
      )}

      {step === 'email' && (
        <form onSubmit={handleEmailStepSubmit} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="client-portal-email"
              className="block text-sm font-semibold text-slate-800 mb-1.5"
            >
              Registered Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="client-portal-email"
                name="clientEmail"
                type="email"
                inputMode="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                disabled={isSubmitting}
                className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-[#18b892]/35 focus:border-[#18b892] transition-all disabled:opacity-60"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting || !email.trim()}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#18b892] hover:bg-[#139c7b] active:bg-[#0f8568] text-white font-semibold text-sm px-5 py-3.5 shadow-sm shadow-[#18b892]/25 transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Verifying Email...</span>
              </>
            ) : (
              <>
                <span>Access Project</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>

          <p className="text-xs text-slate-500 leading-relaxed pt-1">
            Dedicated project access for active, registered Davejoe Interiors client and partner
            contacts.
          </p>
        </form>
      )}

      {step === 'password' && (
        <form onSubmit={handlePasswordStepSubmit} className="space-y-4" noValidate>
          <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <Mail className="w-4 h-4 text-[#18b892] shrink-0" />
              <span className="text-xs sm:text-sm font-medium text-slate-800 truncate">
                {normalizeClientEmail(email)}
              </span>
            </div>
            <button
              type="button"
              onClick={handleBackToEmail}
              disabled={isSubmitting || isSendingReset}
              className="text-xs font-semibold text-[#118c6e] hover:text-[#0d6e56] hover:underline shrink-0 cursor-pointer disabled:opacity-50"
            >
              Change
            </button>
          </div>

          <div>
            <label
              htmlFor="client-portal-password"
              className="block text-sm font-semibold text-slate-800 mb-1.5"
            >
              Portal Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="client-portal-password"
                name="clientPassword"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your portal password"
                disabled={isSubmitting}
                className="w-full pl-10 pr-11 py-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-[#18b892]/35 focus:border-[#18b892] transition-all disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting || !password.trim()}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#18b892] hover:bg-[#139c7b] active:bg-[#0f8568] text-white font-semibold text-sm px-5 py-3.5 shadow-sm shadow-[#18b892]/25 transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Signing In to Project Portal...</span>
              </>
            ) : (
              <>
                <span>Sign In to Project Portal</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>

          <div className="pt-1 flex items-center justify-between gap-3 flex-wrap">
            <button
              type="button"
              onClick={handleSendPasswordSetup}
              disabled={isSubmitting || isSendingReset}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#118c6e] hover:text-[#0d6e56] hover:underline cursor-pointer disabled:opacity-50"
            >
              {isSendingReset ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Sending setup email...</span>
                </>
              ) : (
                <>
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>First time or forgot password? Send password setup email</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}

      {step === 'recovery' && (
        <form onSubmit={handleRecoverySubmit} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="client-portal-new-password"
              className="block text-sm font-semibold text-slate-800 mb-1.5"
            >
              New Portal Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="client-portal-new-password"
                name="newPassword"
                type={showNewPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                disabled={isSubmitting}
                className="w-full pl-10 pr-11 py-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-[#18b892]/35 focus:border-[#18b892] transition-all disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((prev) => !prev)}
                aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
              >
                {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="client-portal-confirm-password"
              className="block text-sm font-semibold text-slate-800 mb-1.5"
            >
              Confirm Portal Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="client-portal-confirm-password"
                name="confirmPassword"
                type={showNewPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                disabled={isSubmitting}
                className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-[#18b892]/35 focus:border-[#18b892] transition-all disabled:opacity-60"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting || !newPassword || !confirmPassword}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#18b892] hover:bg-[#139c7b] active:bg-[#0f8568] text-white font-semibold text-sm px-5 py-3.5 shadow-sm shadow-[#18b892]/25 transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Saving Password &amp; Opening Portal...</span>
              </>
            ) : (
              <>
                <span>Set Password &amp; Open Portal</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleBackToEmail}
            disabled={isSubmitting}
            className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 py-1.5 cursor-pointer disabled:opacity-50"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Registered Email Step</span>
          </button>
        </form>
      )}
    </div>
  );
};
