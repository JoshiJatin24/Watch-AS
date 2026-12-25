import React from 'react';
import { Link } from 'react-router-dom';
import { Wordmark } from './Wordmark';
import { usePreferences } from '../context/PreferencesContext';
import { formatDateTime } from '../lib/format';

export const Footer: React.FC = () => {
  const { lastUpdatedAt, reopenCookieBanner } = usePreferences();

  return (
    <footer className="mt-16 border-t-2 border-[#4d625a] footer-banner-bg no-print">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-8 pb-28 sm:pb-8">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          {/* Brand + Live Timestamp */}
          <div className="flex flex-wrap items-center gap-4">
            <Wordmark size="sm" animated={false} />
            <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-[#c8ff2e]/40 bg-[#0d1312]/88 font-mono-num text-[11px] text-[#d6e0da]">
              <span
                aria-hidden="true"
                className="w-2 h-2 rounded-full"
                style={{
                  backgroundColor: lastUpdatedAt ? '#c8ff2e' : '#ffd13b',
                  boxShadow: lastUpdatedAt
                    ? '0 0 10px rgba(200,255,46,0.75)'
                    : '0 0 10px rgba(255,209,59,0.75)',
                }}
              />
              Updated: {formatDateTime(lastUpdatedAt)}
            </span>
          </div>

          {/* Concise Quick Links */}
          <nav aria-label="Footer Navigation" className="flex flex-wrap items-center gap-4 text-xs font-display font-bold tracking-wider">
            <Link to="/" className="text-[#f6f2e8] hover:text-[#c8ff2e] transition-colors">
              Home
            </Link>
            <Link to="/playlists" className="text-[#f6f2e8] hover:text-[#c8ff2e] transition-colors">
              Watchlists
            </Link>
            <Link to="/feature" className="text-[#f6f2e8] hover:text-[#c8ff2e] transition-colors">
              Feature
            </Link>
            <button
              type="button"
              onClick={reopenCookieBanner}
              className="text-[#d6e0da] hover:text-[#20e6d2] transition-colors cursor-pointer"
            >
              Cookies
            </button>
          </nav>

          {/* Compact TMDB Attribution */}
          <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl border border-[#3d5450] bg-[#0e1515]/88">
            <span
              aria-hidden="true"
              className="ink-sharp shrink-0 px-2 py-0.5 rounded-md border border-[#0c0f0e] font-mono-num font-bold text-[10px] tracking-wider"
              style={{ backgroundColor: '#01b4e4', color: '#0d253f' }}
            >
              TMDB
            </span>
            <p className="text-[11px] text-[#c7d3cc] leading-tight">
              Uses TMDB API. Not Endorsed By TMDB.
            </p>
          </div>
        </div>
      </div>
    </footer>
  );
};
