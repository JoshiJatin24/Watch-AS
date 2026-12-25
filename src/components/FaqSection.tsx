import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Plus } from 'lucide-react';

interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'what-is',
    question: 'What Is WATCH AS Built For?',
    answer:
      'WATCH AS Is Focused Strictly On Movie And TV-Series Watchlists. It Is Not A Review Site Or Social Feed. You Can Discover Top Movies And Series, Build Private Watchlists, And Rank Titles In Any Order You Like.',
  },
  {
    id: 'ranking',
    question: 'How Does Drag-And-Drop Ranking Work?',
    answer:
      'Open Any Watchlist And Switch The Sort Control To Rank. Drag Entries By Their Grip Handle (Or Use The Accessible Up And Down Buttons On Touch Or Keyboard) To Rearrange Them. Your Exact Order Is Saved Immediately To Supabase.',
  },
  {
    id: 'duplicates',
    question: 'Can The Same Movie Or Series Live In Multiple Watchlists?',
    answer:
      'Yes. You Can Add The Same Movie Or Series To As Many Different Watchlists As You Want. WATCH AS Only Blocks Duplicate Copies Inside The Exact Same Watchlist.',
  },
  {
    id: 'data-source',
    question: 'Where Do Posters And Release Dates Come From?',
    answer:
      'All Movie And Series Listings, Metadata, Poster Artwork, And Search Results Are Fetched Live From The TMDB API. When A Title Has No Confirmed Release Date Yet, WATCH AS Displays TBA.',
  },
  {
    id: 'print-copy',
    question: 'Can I Share Or Print My Ranked Watchlists?',
    answer:
      'Inside Every Watchlist View You Can Copy The Full Ranked List As Clean Formatted Text With One Click, Or Press Your Browser Print Command To Generate A Crisp Printer-Friendly Sheet Without Navigation Chrome.',
  },
  {
    id: 'privacy',
    question: 'How Are My Watchlists And Preferences Protected?',
    answer:
      'Watchlists Are Stored In Supabase Postgres With Strict Row Level Security Policies So Only Your Authenticated Account Can Read Or Modify Them. Cookie Consent Controls Whether Optional UTM Campaign Attribution Is Stored.',
  },
];

export const FaqSection: React.FC = () => {
  const [openId, setOpenId] = useState<string | null>(FAQ_ITEMS[0].id);

  const toggle = (id: string) => {
    setOpenId((prev) => (prev === id ? null : id));
  };

  return (
    <section
      aria-labelledby="faq-heading"
      className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8"
    >
      <div className="text-center mb-10">
        <p className="font-mono-num text-[11px] font-bold uppercase tracking-[0.24em] text-[var(--accent-aqua-text)]">
          Projection Notes / FAQ
        </p>
        <h2
          id="faq-heading"
          className="mt-2 font-display font-black text-3xl sm:text-4xl tracking-[-0.04em] text-[var(--ink-primary)]"
        >
          Frequently Asked
        </h2>
      </div>

      <div className="space-y-3.5">
        {FAQ_ITEMS.map((item, idx) => {
          const isOpen = openId === item.id;
          const num = idx + 1 < 10 ? `0${idx + 1}` : String(idx + 1);
          const panelId = `faq-panel-${item.id}`;
          const btnId = `faq-trigger-${item.id}`;

          return (
            <div
              key={item.id}
              className="rounded-2xl border-2 overflow-hidden transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5"
              style={{
                backgroundColor: isOpen ? 'var(--bg-elevated)' : 'var(--bg-surface)',
                borderColor: isOpen ? 'var(--accent-lime)' : 'var(--border-crisp)',
                boxShadow: isOpen
                  ? '0 5px 0 0 #0c0f0e, 0 0 26px -10px var(--accent-lime-glow)'
                  : '0 4px 0 0 #0c0f0e',
              }}
            >
              <h3>
                <button
                  id={btnId}
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => toggle(item.id)}
                  className="w-full px-5 py-4 sm:px-6 sm:py-5 flex items-center justify-between gap-4 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span
                      className="shrink-0 font-mono-num text-xs font-bold px-2 py-1 rounded-lg border border-[#0c0f0e]"
                      style={{
                        backgroundColor: isOpen ? 'var(--accent-lime)' : 'var(--bg-inset)',
                        color: isOpen ? '#0c0f0e' : 'var(--ink-muted)',
                      }}
                    >
                      {num}
                    </span>
                    <span className="font-display font-bold text-sm sm:text-base text-[var(--ink-primary)] leading-snug">
                      {item.question}
                    </span>
                  </div>
                  <motion.span
                    animate={{ rotate: isOpen ? 45 : 0 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 26 }}
                    className="shrink-0 w-8 h-8 rounded-lg border-2 border-[var(--border-strong)] flex items-center justify-center text-[var(--ink-primary)]"
                    aria-hidden="true"
                  >
                    <Plus size={16} strokeWidth={2.6} />
                  </motion.span>
                </button>
              </h3>

              <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.div
                    id={panelId}
                    role="region"
                    aria-labelledby={btnId}
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.22, ease: 'easeOut' }}
                    className="overflow-hidden"
                  >
                    <div className="px-5 sm:px-6 pb-5 pt-0 pl-16 sm:pl-[4.75rem] text-sm leading-relaxed text-[var(--ink-secondary)]">
                      {item.answer}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>
    </section>
  );
};
