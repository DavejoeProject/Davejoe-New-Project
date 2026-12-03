import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  Loader2,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import {
  ClientPortalAccessService,
  sanitizeClientPortalError,
} from '../../services/clientPortalAccessService';

interface ClientPortalAccessPanelProps {
  onVerified: () => void;
  onClose?: () => void;
  compact?: boolean;
}

export const ClientPortalAccessPanel: React.FC<ClientPortalAccessPanelProps> = ({
  onVerified,
  onClose,
  compact = false,
}) => {
  const [step, setStep] = useState<'email' | 'verify'>('email');
  const [email, setEmail] = useState('');
  const [normalizedEmail, setNormalizedEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleRequestAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setIsSubmitting(true);

    try {
      const result = await ClientPortalAccessService.requestClientPortalAccess(email);
      setNormalizedEmail(result.normalizedEmail);
      setInfoMessage(result.message);
      setOtpCode('');
      setStep('verify');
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

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const result = await ClientPortalAccessService.verifyClientPortalOtp(
        normalizedEmail || email,
        otpCode
      );
      if (!result.success) {
        setError(
          result.error ||
            'The verification code is invalid or has expired. Please request a new code.'
        );
        return;
      }
      onVerified();
    } catch (err) {
      setError(
        sanitizeClientPortalError(
          err,
          'Unable to verify your code right now. Please try again.'
        )
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResend = async () => {
    setError(null);
    setIsSubmitting(true);
    try {
      const result = await ClientPortalAccessService.requestClientPortalAccess(
        normalizedEmail || email
      );
      setInfoMessage(result.message);
    } catch (err) {
      setError(sanitizeClientPortalError(err));
    } finally {
      setIsSubmitting(false);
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
            Access Your Project
          </h2>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            Enter the email address registered with Davejoe Interiors to access your project portal.
          </p>
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close client portal access panel"
            className="text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors"
          >
            Close
          </button>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="mb-5 rounded-xl border border-red-200 bg-red-50/90 px-4 py-3 text-sm text-red-700 leading-snug"
        >
          {error}
        </div>
      )}

      {step === 'email' ? (
        <form onSubmit={handleRequestAccess} className="space-y-4" noValidate>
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
                <span>Checking Access...</span>
              </>
            ) : (
              <>
                <span>Access Project</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>

          <p className="text-xs text-slate-500 leading-relaxed pt-1">
            We will send a one-time verification code and secure sign-in link to confirm ownership of
            your registered email before opening your project workspace.
          </p>
        </form>
      ) : (
        <form onSubmit={handleVerifyCode} className="space-y-4" noValidate>
          {infoMessage && (
            <div className="rounded-xl border border-[#18b892]/30 bg-[#f0fbf8] px-4 py-3.5 text-sm text-slate-700 flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#118c6e] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="leading-snug">{infoMessage}</p>
                <p className="text-xs text-slate-500">
                  Checked address: <span className="font-mono text-slate-700">{normalizedEmail}</span>
                </p>
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="client-portal-otp"
              className="block text-sm font-semibold text-slate-800 mb-1.5"
            >
              Email Verification Code
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="client-portal-otp"
                name="otpCode"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={8}
                required
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/[^\d]/g, ''))}
                placeholder="Enter 6-digit code"
                disabled={isSubmitting}
                className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-base font-mono tracking-[0.22em] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#18b892]/35 focus:border-[#18b892] transition-all disabled:opacity-60"
              />
            </div>
            <p className="mt-1.5 text-xs text-slate-500">
              Enter the code from your email or click the verification link in that message.
            </p>
          </div>

          <button
            type="submit"
            disabled={isSubmitting || otpCode.trim().length < 6}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#18b892] hover:bg-[#139c7b] active:bg-[#0f8568] text-white font-semibold text-sm px-5 py-3.5 shadow-sm shadow-[#18b892]/25 transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Verifying Ownership...</span>
              </>
            ) : (
              <>
                <span>Verify &amp; Open Project Portal</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>

          <div className="flex items-center justify-between gap-3 pt-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setStep('email');
                setError(null);
                setInfoMessage(null);
                setOtpCode('');
              }}
              className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Use different email</span>
            </button>

            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleResend}
              className="font-semibold text-[#118c6e] hover:text-[#0d6e56] transition-colors disabled:opacity-50"
            >
              Resend verification
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
