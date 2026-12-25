import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, MessageSquare, Send, X } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { isValidEmail } from '../lib/format';
import { useAuth } from '../context/AuthContext';

export const ContactWidget: React.FC = () => {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const prevOpenRef = useRef(false);

  useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    prevOpenRef.current = open;
    if (justOpened && user) {
      setEmail((prev) => prev || user.email || '');
      const userName =
        (user.user_metadata?.full_name as string | undefined) ||
        (user.user_metadata?.display_name as string | undefined);
      if (userName) setName((prev) => prev || userName);
    }
  }, [open, user]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitted(false);

    if (name.trim().length < 2) {
      setError('Please enter your name (at least 2 characters).');
      return;
    }
    if (!isValidEmail(email)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (message.trim().length < 5) {
      setError('Please write a message of at least 5 characters.');
      return;
    }

    if (!isSupabaseConfigured || !supabase) {
      setError(
        'Contact storage is unavailable because Supabase is not configured in .env yet. Your message was not sent.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const { error: insertErr } = await supabase.from('contact_messages').insert({
        user_id: user?.id ?? null,
        name: name.trim(),
        email: email.trim(),
        message: message.trim(),
        page_url: window.location.pathname,
      });

      if (insertErr) throw insertErr;

      setSubmitted(true);
      setMessage('');
    } catch (err) {
      setError(
        err instanceof Error
          ? `Could not send message: ${err.message}`
          : 'Could not send message. Make sure the contact_messages table migration has been applied.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed bottom-[88px] sm:bottom-5 right-4 sm:right-5 z-[76] floating-ui no-print">
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 400, damping: 28 }}
            role="dialog"
            aria-modal="false"
            aria-labelledby="contact-widget-title"
            className="absolute bottom-16 right-0 w-[calc(100vw-2.5rem)] max-w-sm rounded-3xl p-5 panel-3d-elevated"
            style={{
              boxShadow:
                '0 1px 0 var(--bevel-top) inset, 0 28px 60px -16px rgba(0,0,0,0.85), 0 0 0 1.5px var(--border-strong), 0 0 36px -8px var(--accent-tangerine-glow)',
            }}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono-num text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--accent-tangerine-text)]">
                  Feedback Desk
                </p>
                <h2
                  id="contact-widget-title"
                  className="font-display font-bold text-lg text-[var(--ink-primary)]"
                >
                  Send a Note
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close contact dialog"
                className="btn-3d btn-3d-surface w-8 h-8 !p-0"
              >
                <X size={15} />
              </button>
            </div>

            {submitted ? (
              <div className="mt-5 rounded-2xl border-2 border-[var(--accent-lime)] bg-[var(--accent-lime-soft)] p-4 text-center space-y-2.5">
                <CheckCircle2
                  size={28}
                  className="mx-auto"
                  style={{ color: 'var(--accent-lime)' }}
                />
                <p className="font-display font-bold text-sm text-[var(--ink-primary)]">
                  Message saved
                </p>
                <p className="text-xs text-[var(--ink-secondary)]">
                  Your note has been recorded in Supabase. Thanks for helping shape WATCH AS.
                </p>
                <button
                  type="button"
                  onClick={() => setSubmitted(false)}
                  className="btn-3d btn-3d-surface px-3.5 py-2 text-[11px] uppercase"
                >
                  Send Another
                </button>
              </div>
            ) : (
              <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3">
                {error && (
                  <div
                    role="alert"
                    className="rounded-xl border-2 border-[#e63946] bg-[#e63946]/15 px-3 py-2 text-xs text-[var(--ink-primary)]"
                  >
                    {error}
                  </div>
                )}

                <div>
                  <label
                    htmlFor="contact-name"
                    className="block font-mono-num text-[10px] uppercase tracking-[0.16em] text-[var(--ink-muted)] mb-1"
                  >
                    Name
                  </label>
                  <input
                    id="contact-name"
                    type="text"
                    maxLength={100}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your Name"
                    className="input-3d !py-2.5 !text-sm"
                  />
                </div>

                <div>
                  <label
                    htmlFor="contact-email"
                    className="block font-mono-num text-[10px] uppercase tracking-[0.16em] text-[var(--ink-muted)] mb-1"
                  >
                    Email
                  </label>
                  <input
                    id="contact-email"
                    type="email"
                    maxLength={254}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="input-3d !py-2.5 !text-sm"
                  />
                </div>

                <div>
                  <label
                    htmlFor="contact-message"
                    className="block font-mono-num text-[10px] uppercase tracking-[0.16em] text-[var(--ink-muted)] mb-1"
                  >
                    Message
                  </label>
                  <textarea
                    id="contact-message"
                    rows={3}
                    maxLength={2000}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Bug Report, Watchlist Feature Idea, Or Hello..."
                    className="input-3d !py-2.5 !text-sm resize-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-3d btn-3d-tangerine w-full py-2.5 text-xs uppercase tracking-wider"
                >
                  <Send size={14} strokeWidth={2.5} />
                  {submitting ? 'Sending...' : 'Send Message'}
                </button>
              </form>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <motion.button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        whileHover={{ scale: 1.06 }}
        whileTap={{ scale: 0.96 }}
        aria-expanded={open}
        aria-label={open ? 'Close contact form' : 'Open contact form'}
        className="w-13 h-13 rounded-2xl btn-3d btn-3d-tangerine !p-0"
      >
        {open ? <X size={21} strokeWidth={2.6} /> : <MessageSquare size={21} strokeWidth={2.5} />}
      </motion.button>
    </div>
  );
};
