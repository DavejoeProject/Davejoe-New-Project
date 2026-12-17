import React, { useState } from 'react';
import { CircleHelp } from 'lucide-react';

interface HelpTipProps {
  content: string;
  label?: string;
}

export const HelpTip: React.FC<HelpTipProps> = ({
  content,
  label = 'More information',
}) => {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <span className="group relative inline-flex shrink-0 align-middle">
      <button
        type="button"
        aria-label={label}
        aria-haspopup="true"
        aria-expanded={isOpen}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setIsOpen((open) => !open);
        }}
        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-slate-400 transition hover:bg-emerald-50 hover:text-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-300"
      >
        <CircleHelp className="h-4 w-4" />
      </button>
      <span
        role="tooltip"
        className={`absolute left-0 top-full z-[90] mt-2 w-56 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left text-[11px] font-normal leading-relaxed text-slate-600 shadow-xl ${isOpen ? 'block' : 'hidden group-hover:block group-focus-within:block'}`}
      >
        {content}
      </span>
    </span>
  );
};
