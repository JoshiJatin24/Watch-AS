import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  BrowserRouter,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom';
import { MotionConfig, motion } from 'framer-motion';
import { PreferencesProvider } from './context/PreferencesContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { PlaylistProvider } from './context/PlaylistContext';
import { TrackerProvider } from './context/TrackerContext';
import { Header } from './components/Header';
import { Footer } from './components/Footer';
import { CookieBanner } from './components/CookieBanner';
import { BackToTop } from './components/BackToTop';
import { ContactWidget } from './components/ContactWidget';
import { ToastStack } from './components/ToastStack';
import { QuickAddModal } from './components/QuickAddModal';
import { CinemaLoader } from './components/CinemaLoader';
import type { TmdbMediaItem } from './types';

// Lazy-load route chunks and heavy Ctrl+K overlay to keep initial bundle lean
const LoginPage = lazy(() =>
  import('./pages/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const AuthCallbackPage = lazy(() =>
  import('./pages/AuthCallbackPage').then((m) => ({ default: m.AuthCallbackPage }))
);
const HomePage = lazy(() =>
  import('./pages/HomePage').then((m) => ({ default: m.HomePage }))
);
const PlaylistsPage = lazy(() =>
  import('./pages/PlaylistsPage').then((m) => ({ default: m.PlaylistsPage }))
);
const PlaylistDetailPage = lazy(() =>
  import('./pages/PlaylistDetailPage').then((m) => ({ default: m.PlaylistDetailPage }))
);
const DiscoverHistoryPage = lazy(() =>
  import('./pages/DiscoverHistoryPage').then((m) => ({ default: m.DiscoverHistoryPage }))
);
const GlobalSearchModal = lazy(() =>
  import('./components/GlobalSearchModal').then((m) => ({ default: m.GlobalSearchModal }))
);

const RouteFallback: React.FC<{ label?: string }> = ({ label = 'Loading Reel' }) => (
  <div className="min-h-[55vh] flex items-center justify-center px-4 py-12">
    <div className="panel-3d rounded-3xl px-8 py-7">
      <CinemaLoader compact label={label} />
    </div>
  </div>
);

const ProtectedShell: React.FC<{
  onOpenSearch: () => void;
}> = ({ onOpenSearch }) => {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center studio-backdrop">
        <div className="panel-3d-elevated rounded-3xl px-10 py-8">
          <CinemaLoader label="Opening projection booth" />
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return (
    <div className="min-h-screen flex flex-col studio-backdrop">
      <Header onOpenSearch={onOpenSearch} />
      <main id="main-content" className="flex-1 outline-none" tabIndex={-1}>
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
        >
          <Suspense fallback={<RouteFallback />}>
            <Outlet />
          </Suspense>
        </motion.div>
      </main>
      <Footer />
    </div>
  );
};

const AppRoutes: React.FC = () => {
  const [searchOpen, setSearchOpen] = useState(false);
  const [quickAddMedia, setQuickAddMedia] = useState<TmdbMediaItem | null>(null);
  const { user } = useAuth();

  // Global keyboard shortcut: Ctrl+K / Cmd+K opens Site Search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (!user) return;
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user]);

  return (
    <>
      {/* Exact provided cinema collage background across all pages */}
      <div className="cinema-bg-layer no-print" aria-hidden="true" />
      <div className="cinema-bg-scrim no-print" aria-hidden="true" />

      <a href="#main-content" className="skip-link">
        Skip To Content
      </a>

      <Suspense
        fallback={
          <div className="min-h-screen flex items-center justify-center studio-backdrop">
            <div className="panel-3d-elevated rounded-3xl px-10 py-8">
              <CinemaLoader label="Opening projection booth" />
            </div>
          </div>
        }
      >
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/auth/callback" element={<AuthCallbackPage />} />

          <Route element={<ProtectedShell onOpenSearch={() => setSearchOpen(true)} />}>
            <Route
              path="/"
              element={<HomePage onAddMediaToPlaylist={(media) => setQuickAddMedia(media)} />}
            />
            <Route path="/playlists" element={<PlaylistsPage />} />
            <Route path="/playlists/:id" element={<PlaylistDetailPage />} />
            <Route
              path="/feature"
              element={
                <DiscoverHistoryPage
                  onAddMediaToPlaylist={(media) => setQuickAddMedia(media)}
                />
              }
            />
            <Route path="/news" element={<Navigate to="/feature?tab=news" replace />} />
            <Route path="/discover-history" element={<Navigate to="/feature" replace />} />
          </Route>

          <Route path="*" element={<Navigate to={user ? '/' : '/login'} replace />} />
        </Routes>
      </Suspense>

      {/* Global overlays & utilities */}
      {user && (
        <>
          {searchOpen && (
            <Suspense fallback={null}>
              <GlobalSearchModal
                open={searchOpen}
                onClose={() => setSearchOpen(false)}
                onSelectMediaToAdd={(media) => setQuickAddMedia(media)}
              />
            </Suspense>
          )}
          <QuickAddModal media={quickAddMedia} onClose={() => setQuickAddMedia(null)} />
        </>
      )}

      <BackToTop />
      <ContactWidget />
      <CookieBanner />
      <ToastStack />
    </>
  );
};

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <PreferencesProvider>
          <AuthProvider>
            <PlaylistProvider>
              <TrackerProvider>
                <AppRoutes />
              </TrackerProvider>
            </PlaylistProvider>
          </AuthProvider>
        </PreferencesProvider>
      </BrowserRouter>
    </MotionConfig>
  );
}

export default App;
