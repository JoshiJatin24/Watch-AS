import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useScroll, useSpring } from 'framer-motion';
import { Compass, Home, ListVideo, LogOut } from 'lucide-react';
import { Wordmark } from './Wordmark';
import { useAuth } from '../context/AuthContext';
import { ConfirmModal } from './ConfirmModal';

interface HeaderProps {
  onOpenSearch?: () => void;
}

const NAV_ITEMS = [
  { id: 'home', to: '/', label: 'Home', icon: Home },
  { id: 'playlists', to: '/playlists', label: 'Watchlists', icon: ListVideo },
  { id: 'feature', to: '/feature', label: 'Feature', icon: Compass },
];

export const Header: React.FC<HeaderProps> = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const [accountOpen, setAccountOpen] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);

  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 240,
    damping: 32,
    restDelta: 0.001,
  });

  useEffect(() => {
    setAccountOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) {
        setAccountOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const displayName =
    (user?.user_metadata?.full_name as string | undefined) ||
    (user?.user_metadata?.display_name as string | undefined) ||
    user?.email?.split('@')[0] ||
    'Member';

  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  const handleConfirmSignOut = async () => {
    setSigningOut(true);
    const res = await signOut();
    setSigningOut(false);
    setConfirmSignOut(false);
    if (!res.error) {
      navigate('/login');
    }
  };

  const isNavActive = (itemId: string) => {
    if (itemId === 'home') return location.pathname === '/';
    if (itemId === 'playlists') return location.pathname.startsWith('/playlists');
    if (itemId === 'feature') {
      return (
        location.pathname.startsWith('/feature') ||
        location.pathname.startsWith('/discover-history')
      );
    }
    return false;
  };

  return (
    <>
      <header className="header-banner-bg sticky top-0 z-50 border-b-2 border-[#4d625a] pt-[env(safe-area-inset-top)] no-print">
        {/* Clipped subtle-blurred Banner background */}
        <div className="banner-clip" aria-hidden="true">
          <div className="banner-clip-img" />
          <div className="banner-clip-scrim" />
        </div>

        {/* Scroll progress bar */}
        <motion.div
          aria-hidden="true"
          className="h-[3px] w-full origin-left"
          style={{
            scaleX,
            backgroundColor: 'var(--accent-lime)',
            boxShadow: '0 0 14px var(--accent-lime-glow)',
          }}
        />

        {/* Responsive Top Bar: Exact-center Logo on mobile; 3-column centered nav on sm+ */}
        <div className="mx-auto max-w-7xl px-3.5 sm:px-6 lg:px-8 h-[68px] sm:h-[78px] grid grid-cols-[44px_1fr_44px] sm:grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-3">
          {/* Mobile left spacer (keeps WATCH AS dead-center) */}
          <div className="sm:hidden" aria-hidden="true" />

          {/* WATCH AS Clapperboard Logo (centered on mobile, left on sm+) */}
          <div className="flex items-center justify-center sm:justify-start min-w-0">
            <motion.div
              whileHover={{ scale: 1.035, y: -1 }}
              whileTap={{ scale: 0.98 }}
              transition={{ type: 'spring', stiffness: 420, damping: 24 }}
              className="shrink-0"
            >
              <Link
                to="/"
                className="inline-flex items-center justify-center px-3 sm:px-4 py-1.5 rounded-2xl border-2 border-[#ffd13b]/60 bg-[#0b100f]/92 transition-[border-color,box-shadow] duration-200 hover:border-[#ffd13b] focus-visible:rounded-2xl"
                style={{
                  boxShadow:
                    '0 1px 0 rgba(255,255,255,0.14) inset, 0 4px 0 0 #050707, 0 0 22px -6px rgba(255, 209, 59, 0.45)',
                }}
                aria-label="WATCH AS Home"
              >
                <span className="inline-flex scale-[0.92] sm:scale-[0.94] origin-center">
                  <Wordmark size="sm" />
                </span>
              </Link>
            </motion.div>
          </div>

          {/* Center: Desktop/Tablet Navigation (hidden on narrow phones; replaced by bottom app bar) */}
          <nav
            aria-label="Primary Navigation"
            className="hidden sm:flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-2 rounded-2xl border-2 border-[#c8ff2e]/50 bg-[#0b1010]/92"
            style={{
              boxShadow:
                '0 1px 0 rgba(255,255,255,0.14) inset, 0 5px 0 0 #050808, 0 0 28px -8px rgba(200, 255, 46, 0.4)',
            }}
          >
            {NAV_ITEMS.map((item, idx) => {
              const active = isNavActive(item.id);
              const isFirst = idx === 0;
              const isLast = idx === NAV_ITEMS.length - 1;

              return (
                <div key={item.id} className="flex items-center gap-1.5 sm:gap-2">
                  {isFirst && (
                    <span
                      aria-hidden="true"
                      className="hidden lg:inline-flex items-center gap-1 px-2 py-1 mr-0.5 rounded-lg border-2 border-[#0c0f0e] font-display font-black text-[9.5px] tracking-[0.06em] uppercase select-none whitespace-nowrap"
                      style={{
                        backgroundColor: '#ffd13b',
                        color: '#0c0f0e',
                        transform: 'rotate(-3deg)',
                        textShadow: '0 1px 0 rgba(255,255,255,0.45)',
                        boxShadow:
                          '0 1px 0 rgba(255,255,255,0.65) inset, 0 2px 0 0 #9f7500, 0 0 14px -3px rgba(255, 209, 59, 0.6)',
                      }}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[#0c0f0e]" />
                      Movies
                    </span>
                  )}

                  <motion.div
                    whileHover={{ scale: 1.04, y: -1 }}
                    whileTap={{ scale: 0.96, y: 1 }}
                    transition={{ type: 'spring', stiffness: 460, damping: 24 }}
                    className="flex items-center"
                  >
                    <Link
                      to={item.to}
                      aria-current={active ? 'page' : undefined}
                      className="relative inline-flex items-center justify-center h-9 min-w-[92px] lg:min-w-[110px] px-3.5 lg:px-4 rounded-xl border-2 font-display font-black text-[11px] tracking-[0.04em] whitespace-nowrap transition-[color,border-color,background-color,box-shadow] duration-150"
                      style={{
                        color: active ? '#0c0f0e' : '#f6f2e8',
                        borderColor: active ? 'transparent' : 'rgba(77, 103, 96, 0.5)',
                        backgroundColor: active ? 'transparent' : 'rgba(18, 26, 25, 0.72)',
                        textShadow: active
                          ? '0 1px 0 rgba(255,255,255,0.35)'
                          : '0 2px 6px rgba(0,0,0,0.9)',
                      }}
                    >
                      {active && (
                        <motion.span
                          layoutId="nav-active-pill"
                          transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                          className="absolute inset-[-1px] rounded-xl border-2 border-[#0c0f0e]"
                          style={{
                            backgroundColor: 'var(--accent-lime)',
                            boxShadow:
                              '0 1px 0 rgba(255,255,255,0.75) inset, 0 3px 0 0 var(--accent-lime-rim), 0 0 20px -3px var(--accent-lime-glow)',
                          }}
                        />
                      )}
                      <span className="relative z-10">{item.label}</span>
                    </Link>
                  </motion.div>

                  {isLast && (
                    <span
                      aria-hidden="true"
                      className="hidden lg:inline-flex items-center gap-1 px-2 py-1 ml-0.5 rounded-lg border-2 border-[#0c0f0e] font-display font-black text-[9.5px] tracking-[0.06em] uppercase select-none whitespace-nowrap"
                      style={{
                        backgroundColor: '#20e6d2',
                        color: '#0c0f0e',
                        transform: 'rotate(3deg)',
                        textShadow: '0 1px 0 rgba(255,255,255,0.45)',
                        boxShadow:
                          '0 1px 0 rgba(255,255,255,0.65) inset, 0 2px 0 0 #008a7e, 0 0 14px -3px rgba(32, 230, 210, 0.6)',
                      }}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[#0c0f0e]" />
                      Series
                    </span>
                  )}
                </div>
              );
            })}
          </nav>

          {/* Right: Profile Avatar */}
          <div className="flex items-center justify-end shrink-0">
            {user && (
              <div className="relative" ref={accountRef}>
                <motion.button
                  whileHover={{ scale: 1.06, y: -1 }}
                  whileTap={{ scale: 0.95 }}
                  transition={{ type: 'spring', stiffness: 450, damping: 22 }}
                  type="button"
                  onClick={() => setAccountOpen((prev) => !prev)}
                  aria-expanded={accountOpen}
                  aria-label="Account Menu"
                  className="btn-3d h-10 w-10 !p-0 rounded-xl border-2 border-[#0c0f0e] bg-[#ff5a26] hover:bg-[#ff7345]"
                  style={{
                    boxShadow:
                      '0 1px 0 rgba(255,255,255,0.45) inset, 0 4px 0 0 #9f2905, 0 0 22px -4px rgba(255, 90, 38, 0.65)',
                  }}
                >
                  <span className="ink-sharp font-display font-black text-xs text-[#0c0f0e]">
                    {initials || 'WA'}
                  </span>
                </motion.button>

                <AnimatePresence>
                  {accountOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 8, scale: 0.95 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 6, scale: 0.96 }}
                      transition={{ duration: 0.14 }}
                      className="absolute right-0 mt-3 w-[min(16rem,calc(100vw-2rem))] rounded-2xl p-4 panel-3d-elevated z-50"
                    >
                      <p className="font-display font-bold text-sm text-[var(--ink-primary)] truncate">
                        {displayName}
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--ink-muted)] truncate">
                        {user.email}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setAccountOpen(false);
                          setConfirmSignOut(true);
                        }}
                        className="mt-4 w-full btn-3d btn-3d-surface px-3.5 py-2.5 text-xs tracking-wider justify-center"
                      >
                        <LogOut size={14} strokeWidth={2.5} />
                        Sign Out
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Native App-Style Mobile Bottom Tab Navigation (< 640px) */}
      <nav
        aria-label="Mobile Navigation"
        className="sm:hidden fixed bottom-0 left-0 right-0 z-[80] border-t-2 border-[#c8ff2e]/45 bg-[#0a1010]/96 px-2.5 pt-2 pb-[max(0.55rem,env(safe-area-inset-bottom))] no-print"
        style={{
          boxShadow: '0 -10px 30px rgba(0, 0, 0, 0.85)',
        }}
      >
        <div className="grid grid-cols-3 gap-2 max-w-md mx-auto">
          {NAV_ITEMS.map((item) => {
            const active = isNavActive(item.id);
            const Icon = item.icon;
            return (
              <Link
                key={item.id}
                to={item.to}
                aria-current={active ? 'page' : undefined}
                className="relative flex flex-col items-center justify-center gap-1 min-h-[50px] rounded-xl font-display font-black text-[10px] tracking-[0.04em] transition-colors"
                style={{
                  color: active ? '#0c0f0e' : '#d5e0db',
                }}
              >
                {active && (
                  <motion.span
                    layoutId="mobile-nav-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                    className="absolute inset-0 rounded-xl border-2 border-[#0c0f0e]"
                    style={{
                      backgroundColor: 'var(--accent-lime)',
                      boxShadow:
                        '0 1px 0 rgba(255,255,255,0.7) inset, 0 2px 0 0 var(--accent-lime-rim), 0 0 18px -3px var(--accent-lime-glow)',
                    }}
                  />
                )}
                <Icon size={18} strokeWidth={2.5} className="relative z-10" />
                <span className="relative z-10 leading-none">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      <ConfirmModal
        open={confirmSignOut}
        title="Sign Out Of WATCH AS?"
        description="Your Watchlists Stay Safely Saved In Supabase And Will Be Waiting When You Sign Back In."
        confirmLabel="Sign Out"
        tone="lime"
        loading={signingOut}
        onConfirm={() => void handleConfirmSignOut()}
        onCancel={() => setConfirmSignOut(false)}
      />
    </>
  );
};
