import React, { useState } from 'react';
import {
  ArrowRight,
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
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const result = await ClientPortalAccessService.authenticateClientByEmail(email);
      if (!result.success) {
        setError(
          result.error ||
            'Project portal access is not available for this email address.'
        );
        return;
      }
      onVerified();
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

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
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
              <span>Signing In to Project Portal...</span>
            </>
          ) : (
            <>
              <span>Access Project</span>
              <ArrowRight className="w-4 h-4" />
            </>
          )}
        </button>

        <p className="text-xs text-slate-500 leading-relaxed pt-1">
          Direct project access is enabled exclusively for active, registered Davejoe Interiors
          client and partner contacts.
        </p>
      </form>
    </div>
  );
};
