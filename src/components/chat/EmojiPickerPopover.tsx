import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';

interface EmojiCategory {
  id: string;
  label: string;
  emojis: Array<{ char: string; keywords: string }>;
}

const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: 'frequent',
    label: 'Work & Quick',
    emojis: [
      { char: '👍', keywords: 'thumbs up ok approve yes' },
      { char: '✅', keywords: 'check done complete approved' },
      { char: '🙏', keywords: 'thanks please appreciate' },
      { char: '👋', keywords: 'hello hi wave greeting' },
      { char: '👀', keywords: 'looking checking inspect review' },
      { char: '⚠️', keywords: 'warning alert issue caution' },
      { char: '📌', keywords: 'pin important note reminder' },
      { char: '📋', keywords: 'checklist report spec notes' },
      { char: '📸', keywords: 'photo camera evidence picture' },
      { char: '🚚', keywords: 'delivery truck dispatch logistics' },
      { char: '🛠️', keywords: 'tools fix repair maintenance' },
      { char: '🏭', keywords: 'factory rehab production plant' },
    ],
  },
  {
    id: 'faces',
    label: 'Expressions',
    emojis: [
      { char: '😊', keywords: 'smile happy friendly' },
      { char: '😄', keywords: 'grin glad cheerful' },
      { char: '🤝', keywords: 'handshake agree deal partner' },
      { char: '👏', keywords: 'clap well done congrats' },
      { char: '🙌', keywords: 'celebrate great work' },
      { char: '🤔', keywords: 'think question consider' },
      { char: '😅', keywords: 'relief oops sorry' },
      { char: '👌', keywords: 'okay fine perfect' },
      { char: '💪', keywords: 'strong team effort' },
      { char: '🎉', keywords: 'party milestone completed' },
      { char: '⏳', keywords: 'waiting pending time' },
      { char: '🔔', keywords: 'bell notify reminder' },
    ],
  },
  {
    id: 'operations',
    label: 'Site & QC',
    emojis: [
      { char: '🎨', keywords: 'paint colour finish coating' },
      { char: '🧱', keywords: 'wall masonry site construction' },
      { char: '📐', keywords: 'measurement plan drawing design' },
      { char: '📦', keywords: 'package stock box inventory' },
      { char: '🧪', keywords: 'lab qc test batch formulation' },
      { char: '🔒', keywords: 'lock secure restricted' },
      { char: '📄', keywords: 'document invoice file waybill' },
      { char: '📞', keywords: 'call phone contact' },
      { char: '🗓️', keywords: 'calendar schedule date meeting' },
      { char: '📍', keywords: 'location site address pin' },
      { char: '✔️', keywords: 'tick verified' },
      { char: '❌', keywords: 'no reject cancel' },
    ],
  },
];

interface EmojiPickerPopoverProps {
  onSelect: (emoji: string) => void;
  onClose: () => void;
}

export const EmojiPickerPopover: React.FC<EmojiPickerPopoverProps> = ({
  onSelect,
  onClose,
}) => {
  const [search, setSearch] = useState('');
  const [activeCat, setActiveCat] = useState<string>('frequent');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) {
      return EMOJI_CATEGORIES.find((c) => c.id === activeCat)?.emojis || [];
    }
    return EMOJI_CATEGORIES.flatMap((c) => c.emojis).filter((e) =>
      e.keywords.includes(q)
    );
  }, [activeCat, search]);

  return (
    <div
      className="w-72 rounded-xl border border-slate-200 bg-white shadow-xl p-2.5 z-50"
      role="dialog"
      aria-label="Emoji picker"
    >
      <div className="relative mb-2">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search emoji..."
          aria-label="Search emoji"
          className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-800 focus:outline-none focus:border-[#18b892]"
        />
      </div>

      {!search.trim() && (
        <div className="flex items-center gap-1 border-b border-slate-100 pb-1.5 mb-2">
          {EMOJI_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCat(cat.id)}
              className={`px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                activeCat === cat.id
                  ? 'bg-[#22372a] text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      )}

      {filtered.length === 0 ? (
        <p className="py-6 text-center text-xs text-slate-400">No matching emojis</p>
      ) : (
        <div className="grid grid-cols-6 gap-1 max-h-40 overflow-y-auto">
          {filtered.map((item) => (
            <button
              key={item.char}
              type="button"
              onClick={() => {
                onSelect(item.char);
                onClose();
              }}
              title={item.keywords}
              className="h-9 rounded-lg hover:bg-slate-100 text-lg flex items-center justify-center cursor-pointer transition-colors"
            >
              {item.char}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
