import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Eye, EyeOff, CheckCircle2, AlertCircle, Film, Sparkles } from 'lucide-react';
import { Wordmark } from '../components/Wordmark';
import { useAuth } from '../context/AuthContext';
import { isValidEmail, toTitleCase } from '../lib/format';
import { getSupabaseConfigMessage } from '../lib/supabase';

type AuthMode = 'login' | 'signup';

const STRIP_WORDS = [
  'WATCH AS',
  '35MM WATCHLISTS',
  'TOP REELS',
  'RANK IT',
  'MOVIE CLUB',
  'SERIES QUEUE',
  'NO SPOILERS',
  'JUST LISTS',
];

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, configured, signInWithEmail, signUpWithEmail } = useAuth();
  const [mode, setMode] = useState<AuthMode>('login');

  // Form states
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      navigate('/', { replace: true });
    }
  }, [user, navigate]);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setSuccess(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (mode === 'signup' && name.trim().length < 2) {
      setError('Please Enter Your Name (At Least 2 Characters).');
      return;
    }

    if (!isValidEmail(email)) {
      setError('Please Enter A Valid Email Address.');
      return;
    }

    if (password.length < 6) {
      setError('Password Must Be At Least 6 Characters.');
      return;
    }

    if (mode === 'signup' && password !== confirmPassword) {
      setError('Passwords Do Not Match.');
      return;
    }

    setSubmitting(true);
    const result =
      mode === 'login'
        ? await signInWithEmail(email, password)
        : await signUpWithEmail(name, email, password);
    setSubmitting(false);

    if (result.error) {
      setError(result.error);
      return;
    }

    if (result.message) {
      setSuccess(result.message);
    }

    if (mode === 'login') {
      navigate('/', { replace: true });
    }
  };

  return (
    <main
      id="main-content"
      className="relative min-h-screen w-full overflow-hidden flex items-center justify-center p-4 sm:p-8 studio-backdrop"
    >
      {/* Architectural grid */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 studio-grid opacity-90" />

      {/* Atmospheric phosphor glow spotlights (pure radial gradients — zero blur lag) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-[2%] top-[14%] w-[520px] h-[520px] rounded-full opacity-38"
        style={{ background: 'radial-gradient(circle, var(--accent-tangerine) 0%, transparent 66%)' }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-[2%] bottom-[10%] w-[540px] h-[540px] rounded-full opacity-38"
        style={{ background: 'radial-gradient(circle, var(--accent-aqua) 0%, transparent 66%)' }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[680px] h-[680px] rounded-full opacity-30"
        style={{ background: 'radial-gradient(circle, var(--accent-lime) 0%, transparent 64%)' }}
      />

      {/* Atmospheric kinetic diagonal film-strip ribbons */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-24 -right-24 top-[9%] -rotate-6 overflow-hidden border-y-2 border-[var(--accent-lime)]/45 py-3 bg-[#080d0c]/92"
        style={{
          boxShadow:
            '0 0 36px -8px rgba(200, 255, 46, 0.35), 0 12px 30px rgba(0, 0, 0, 0.72)',
        }}
      >
        <div className="film-marquee-track gap-9 pr-9 font-display font-black text-2xl sm:text-3xl tracking-tight">
          {[...STRIP_WORDS, ...STRIP_WORDS].map((word, idx) => (
            <span key={idx} className="inline-flex items-center gap-7 whitespace-nowrap">
              <span
                style={{
                  color:
                    idx % 3 === 0
                      ? 'var(--accent-lime)'
                      : idx % 3 === 1
                        ? '#f6f2e8'
                        : 'var(--accent-tangerine)',
                  textShadow:
                    idx % 3 === 0
                      ? '0 0 22px rgba(200, 255, 46, 0.65)'
                      : idx % 3 === 2
                        ? '0 0 22px rgba(255, 90, 38, 0.65)'
                        : '0 2px 10px rgba(0, 0, 0, 0.9)',
                }}
              >
                {word}
              </span>
              <span
                className="w-3.5 h-3.5 rounded-sm rotate-45 border-2"
                style={{
                  borderColor: idx % 2 === 0 ? 'var(--accent-gold)' : 'var(--accent-aqua)',
                  boxShadow:
                    idx % 2 === 0
                      ? '0 0 12px rgba(255, 209, 59, 0.6)'
                      : '0 0 12px rgba(32, 230, 210, 0.6)',
                }}
              />
            </span>
          ))}
        </div>
      </div>

      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-24 -right-24 bottom-[8%] rotate-4 overflow-hidden border-y-2 border-[var(--accent-aqua)]/45 py-3 bg-[#080d0c]/92"
        style={{
          boxShadow:
            '0 0 36px -8px rgba(32, 230, 210, 0.35), 0 12px 30px rgba(0, 0, 0, 0.72)',
        }}
      >
        <div className="film-marquee-track-reverse gap-9 pr-9 font-mono-num font-bold text-sm sm:text-base tracking-[0.26em]">
          {[...STRIP_WORDS, ...STRIP_WORDS].map((word, idx) => (
            <span key={idx} className="inline-flex items-center gap-7 whitespace-nowrap">
              <span
                style={{
                  color:
                    idx % 2 === 0 ? 'var(--accent-aqua)' : 'var(--accent-gold)',
                  textShadow:
                    idx % 2 === 0
                      ? '0 0 16px rgba(32, 230, 210, 0.6)'
                      : '0 0 14px rgba(255, 209, 59, 0.45)',
                }}
              >
                {word}
              </span>
              <span className="text-[#6f857e]">//</span>
            </span>
          ))}
        </div>
      </div>

      {/* Dimensional REEL 01 Poster Card (left) */}
      <motion.div
        aria-hidden="true"
        initial={{ opacity: 0, x: -32, rotate: -14 }}
        animate={{ opacity: 1, x: 0, rotate: -10, y: [0, -8, 0] }}
        transition={{
          opacity: { duration: 0.55 },
          x: { type: 'spring', stiffness: 200, damping: 22 },
          y: { duration: 5.5, repeat: Infinity, ease: 'easeInOut' },
        }}
        className="pointer-events-none hidden lg:block absolute left-[4%] xl:left-[7%] top-[22%] w-48 xl:w-56 h-[284px] xl:h-[330px] rounded-[24px] overflow-hidden border-[3px] border-[var(--accent-tangerine)] bg-[#0b100f]"
        style={{
          boxShadow:
            '0 1px 0 rgba(255, 210, 170, 0.5) inset, 0 10px 0 0 #702109, 0 32px 68px rgba(0, 0, 0, 0.85), 0 0 64px -6px rgba(255, 90, 38, 0.68)',
        }}
      >
        <img
          src="/reel-01-poster.jpg"
          alt=""
          className="absolute inset-0 w-full h-full object-cover brightness-105 contrast-105"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(10,12,12,0.82) 0%, rgba(10,12,12,0.12) 40%, rgba(10,12,12,0.18) 58%, rgba(10,12,12,0.92) 100%)',
          }}
        />
        {/* Side film sprocket accents */}
        <div className="absolute right-2 top-10 bottom-10 flex flex-col justify-between opacity-55">
          {Array.from({ length: 6 }).map((_, i) => (
            <span
              key={i}
              className="w-1.5 h-2.5 rounded-[2px] border border-[#ffd13b]/70 bg-black/50"
            />
          ))}
        </div>
        <div className="relative z-10 p-4 h-full flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span
              className="ink-sharp inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border-2 border-[#0c0f0e] font-mono-num text-[10px] font-black tracking-[0.14em]"
              style={{
                backgroundColor: 'var(--accent-tangerine)',
                color: '#0c0f0e',
                boxShadow: '0 0 18px -2px rgba(255, 90, 38, 0.8)',
              }}
            >
              <Film size={11} strokeWidth={2.8} />
              REEL 01
            </span>
          </div>
          <div className="space-y-1">
            <span
              className="block font-display font-black text-2xl xl:text-[26px] leading-[0.94] tracking-tight text-[#fff7ee]"
              style={{
                textShadow:
                  '0 3px 14px rgba(0, 0, 0, 0.95), 0 0 24px rgba(255, 90, 38, 0.65)',
              }}
            >
              RANK
              <br />
              YOUR
              <br />
              NIGHT.
            </span>
            <span className="inline-block h-1 w-12 rounded-full bg-[var(--accent-tangerine)] shadow-[0_0_12px_rgba(255,90,38,0.9)]" />
          </div>
        </div>
      </motion.div>

      {/* Dimensional FRAME 24 Poster Card (right) */}
      <motion.div
        aria-hidden="true"
        initial={{ opacity: 0, x: 32, rotate: 14 }}
        animate={{ opacity: 1, x: 0, rotate: 10, y: [0, 8, 0] }}
        transition={{
          opacity: { duration: 0.55 },
          x: { type: 'spring', stiffness: 200, damping: 22 },
          y: { duration: 6, repeat: Infinity, ease: 'easeInOut' },
        }}
        className="pointer-events-none hidden lg:block absolute right-[4%] xl:right-[7%] bottom-[20%] w-48 xl:w-56 h-[292px] xl:h-[338px] rounded-[24px] overflow-hidden border-[3px] border-[var(--accent-aqua)] bg-[#091212]"
        style={{
          boxShadow:
            '0 1px 0 rgba(190, 255, 248, 0.5) inset, 0 10px 0 0 #096e64, 0 32px 68px rgba(0, 0, 0, 0.85), 0 0 64px -6px rgba(32, 230, 210, 0.68)',
        }}
      >
        <img
          src="/frame-24-poster.jpg"
          alt=""
          className="absolute inset-0 w-full h-full object-cover brightness-105 contrast-105"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(6,14,14,0.84) 0%, rgba(6,14,14,0.12) 40%, rgba(6,14,14,0.2) 58%, rgba(6,14,14,0.92) 100%)',
          }}
        />
        {/* Side film sprocket accents */}
        <div className="absolute left-2 top-10 bottom-10 flex flex-col justify-between opacity-55">
          {Array.from({ length: 6 }).map((_, i) => (
            <span
              key={i}
              className="w-1.5 h-2.5 rounded-[2px] border border-[#20e6d2]/75 bg-black/50"
            />
          ))}
        </div>
        <div className="relative z-10 p-4 h-full flex flex-col justify-between text-right">
          <div className="flex items-center justify-end">
            <span
              className="ink-sharp inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border-2 border-[#0c0f0e] font-mono-num text-[10px] font-black tracking-[0.14em]"
              style={{
                backgroundColor: 'var(--accent-aqua)',
                color: '#0c0f0e',
                boxShadow: '0 0 18px -2px rgba(32, 230, 210, 0.8)',
              }}
            >
              <Sparkles size={11} strokeWidth={2.8} />
              FRAME 24
            </span>
          </div>
          <div className="space-y-1">
            <span
              className="block font-display font-black text-2xl xl:text-[26px] leading-[0.94] tracking-tight text-[#f0fffe]"
              style={{
                textShadow:
                  '0 3px 14px rgba(0, 0, 0, 0.95), 0 0 24px rgba(32, 230, 210, 0.68)',
              }}
            >
              MOVIES
              <br />
              &amp; TV
              <br />
              ONLY.
            </span>
            <span className="ml-auto block h-1 w-12 rounded-full bg-[var(--accent-aqua)] shadow-[0_0_12px_rgba(32,230,210,0.9)]" />
          </div>
        </div>
      </motion.div>

      {/* Center Floating Login / Create Account Window */}
      <motion.section
        initial={{ opacity: 0, scale: 0.93, y: 24 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 320, damping: 25 }}
        aria-label="Sign in or create account"
        className="relative z-10 w-full max-w-[468px] rounded-[32px] overflow-hidden border-2 border-[#c8ff2e]/65 bg-[#0c1413]/95"
        style={{
          backgroundImage:
            'radial-gradient(circle at 12% 8%, rgba(200, 255, 46, 0.14), transparent 44%), radial-gradient(circle at 90% 92%, rgba(32, 230, 210, 0.14), transparent 46%), radial-gradient(rgba(255,255,255,0.035) 1px, transparent 1px)',
          backgroundSize: '100% 100%, 100% 100%, 16px 16px',
          boxShadow:
            '0 1px 0 rgba(255, 255, 255, 0.18) inset, 0 10px 0 0 #070b0a, 0 36px 90px -16px rgba(0, 0, 0, 0.92), 0 0 70px -16px rgba(200, 255, 46, 0.45), 0 0 42px -18px rgba(32, 230, 210, 0.35)',
        }}
      >
        {/* Top luminous phosphor accent bar */}
        <div
          aria-hidden="true"
          className="h-1.5 w-full"
          style={{
            background:
              'linear-gradient(90deg, var(--accent-tangerine) 0%, var(--accent-gold) 32%, var(--accent-lime) 64%, var(--accent-aqua) 100%)',
            boxShadow: '0 0 20px rgba(200, 255, 46, 0.65)',
          }}
        />

        <div className="p-6 sm:p-8">
          {/* Header Row */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 mb-5">
            <span className="inline-flex sm:hidden">
              <Wordmark size="sm" />
            </span>
            <span className="hidden sm:inline-flex">
              <Wordmark size="md" />
            </span>
            <span
              className="hidden sm:inline-flex items-center gap-2 font-mono-num text-[10px] font-black uppercase tracking-[0.2em] px-3 py-1.5 rounded-xl border-2 border-[#ffd13b]/55 text-[#ffd13b] bg-[#16150a]/90"
              style={{
                boxShadow:
                  '0 0 18px -6px rgba(255, 209, 59, 0.55), 0 3px 0 0 #070a09',
              }}
            >
              <span className="w-2 h-2 rounded-full bg-[#c8ff2e] animate-pulse shadow-[0_0_8px_#c8ff2e]" />
              35MM CLUB
            </span>
          </div>

          <p className="text-sm font-medium text-[#d8e3dd] leading-relaxed">
            Build, Rank, And Organize Your Personal Movie And TV-Series Watchlists.
          </p>

          {/* Honest notice when Supabase env keys are not yet configured */}
          {!configured && (
            <div
              role="note"
              className="mt-4 rounded-2xl border-2 border-[var(--accent-gold)] bg-[#1c180a] p-3.5 text-xs leading-relaxed text-[#f6f2e8]"
            >
              <strong className="font-mono-num uppercase tracking-wider text-[var(--accent-gold)]">
                Setup required:{' '}
              </strong>
              {getSupabaseConfigMessage()}
            </div>
          )}

          {/* Segmented tabs: Login | Create Account */}
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="mt-6 grid grid-cols-2 p-2 rounded-2xl border-2 border-[#344a45] bg-[#080e0e] gap-2"
            style={{ boxShadow: '0 3px 10px rgba(0,0,0,0.45) inset' }}
          >
            {(
              [
                { id: 'login', label: 'Login' },
                { id: 'signup', label: 'Create Account' },
              ] as const
            ).map((tab) => {
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => switchMode(tab.id)}
                  className="relative py-2.5 px-3 rounded-xl font-display font-black text-xs uppercase tracking-[0.06em] cursor-pointer transition-colors"
                  style={{ color: active ? '#0c0f0e' : '#cdd8d1' }}
                >
                  {active && (
                    <motion.span
                      layoutId="auth-tab-pill"
                      transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                      className="absolute inset-0 rounded-xl border-2 border-[#0c0f0e]"
                      style={{
                        backgroundColor: 'var(--accent-lime)',
                        boxShadow:
                          '0 1px 0 rgba(255,255,255,0.75) inset, 0 3px 0 0 var(--accent-lime-rim), 0 0 22px -2px rgba(200, 255, 46, 0.78)',
                      }}
                    />
                  )}
                  <span className={`relative z-10 ${active ? 'ink-sharp' : ''}`}>
                    {tab.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Feedback alerts */}
          <AnimatePresence mode="wait">
            {error && (
              <motion.div
                key="auth-error"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                role="alert"
                className="mt-4 rounded-xl border-2 border-[#ff5a69] bg-[#2a0e13]/92 px-3.5 py-2.5 flex items-start gap-2.5 font-display text-xs font-bold tracking-[0.01em] text-[#ffe6e9] leading-relaxed shadow-[0_0_20px_-8px_rgba(255,90,105,0.6)]"
              >
                <AlertCircle size={16} className="shrink-0 mt-0.5 text-[#ff6b7a]" />
                <span>{toTitleCase(error)}</span>
              </motion.div>
            )}
            {success && (
              <motion.div
                key="auth-success"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                role="status"
                className="mt-4 rounded-xl border-2 border-[var(--accent-lime)] bg-[#14200c]/92 px-3.5 py-2.5 flex items-start gap-2.5 font-display text-xs font-bold tracking-[0.01em] text-[#f2ffcb] leading-relaxed shadow-[0_0_20px_-8px_rgba(200,255,46,0.55)]"
              >
                <CheckCircle2
                  size={16}
                  className="shrink-0 mt-0.5"
                  style={{ color: 'var(--accent-lime)' }}
                />
                <span>{toTitleCase(success)}</span>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Form */}
          <form
            onSubmit={(e) => void handleSubmit(e)}
            noValidate
            className="mt-6 space-y-4"
          >
            {mode === 'signup' && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="block font-mono-num text-[11px] font-bold uppercase tracking-[0.16em] text-[#e6efe9] mb-1.5"
                >
                  Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your Display Name"
                  className="input-3d !border-[#3a524c] !bg-[#08100f] font-medium"
                  required
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block font-mono-num text-[11px] font-bold uppercase tracking-[0.16em] text-[#e6efe9] mb-1.5"
              >
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="input-3d !border-[#3a524c] !bg-[#08100f] font-medium"
                required
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block font-mono-num text-[11px] font-bold uppercase tracking-[0.16em] text-[#e6efe9] mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'login' ? 'Enter Password' : 'Minimum 6 Characters'}
                  className="input-3d !pr-12 !border-[#3a524c] !bg-[#08100f] font-medium"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-[#cdd8d1] hover:text-[var(--accent-lime)] cursor-pointer transition-colors"
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>

            {mode === 'signup' && (
              <div>
                <label
                  htmlFor="auth-confirm-password"
                  className="block font-mono-num text-[11px] font-bold uppercase tracking-[0.16em] text-[#e6efe9] mb-1.5"
                >
                  Confirm Password
                </label>
                <div className="relative">
                  <input
                    id="auth-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-Enter Password"
                    className="input-3d !pr-12 !border-[#3a524c] !bg-[#08100f] font-medium"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    aria-label={
                      showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                    }
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-[#cdd8d1] hover:text-[var(--accent-lime)] cursor-pointer transition-colors"
                  >
                    {showConfirmPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="btn-3d btn-3d-lime w-full !mt-6 py-4 text-sm font-black uppercase tracking-[0.12em]"
            >
              {submitting
                ? mode === 'login'
                  ? 'Signing In...'
                  : 'Creating Account...'
                : mode === 'login'
                  ? 'Login'
                  : 'Create Account'}
            </button>
          </form>
        </div>
      </motion.section>
    </main>
  );
};
