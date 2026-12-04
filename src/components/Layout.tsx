import React, { ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { MessageCircle, Moon, Sun } from 'lucide-react';
import { NavigationBar } from './home/NavigationBar';
import MobileBottomNav from './home/MobileBottomNav';
import { Sidebar } from './home/Sidebar';
import { PageTransitionProvider } from './home/PageTransitionContext';
import GardenAmbience from './GardenAmbience';
import QuickActionsFab from './QuickActionsFab';
import FloatingAssistant from './FloatingAssistant';
import RouteAnnouncer from './RouteAnnouncer';
import { useDayNightTheme } from '../hooks/useDayNightTheme';

import { supabase } from '../lib/supabase';
import { rememberAuthReturn } from '../lib/guestHandoff';
import { isPublicPath } from '../lib/publicPaths';
import { GameService } from '../services/gameService';

interface LayoutProps {
  children: ReactNode;
}

export default function Layout({ children }: LayoutProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const { theme, toggleTheme } = useDayNightTheme();
  const isAuthPage = location.pathname.startsWith('/auth');
  // Pages a visitor may hold without an account. /lab is the whole point of
  // the guest lane: the scan is the product, and a signed-out visitor has to
  // be able to reach it before we ask them for anything.
  const isPublicPage = isPublicPath(location.pathname);
  // Tracks auth so the nav/footer don't flash for logged-out visitors.
  const [hasAuth, setHasAuth] = React.useState(() =>
    Boolean(localStorage.getItem('botanical_guardian_auth_token'))
  );
  const [isOnboarded, setIsOnboarded] = React.useState(() =>
    typeof window !== 'undefined' && localStorage.getItem('botanical_guardian_onboarded') === '1'
  );
  const [hasLocalUser, setHasLocalUser] = React.useState(() =>
    typeof window !== 'undefined' && Boolean(localStorage.getItem('botanical_guardian_userId'))
  );

  React.useEffect(() => {
    const checkUser = () => {
      setIsOnboarded(localStorage.getItem('botanical_guardian_onboarded') === '1');
      setHasLocalUser(Boolean(localStorage.getItem('botanical_guardian_userId')));
    };
    window.addEventListener('storage', checkUser);
    return () => window.removeEventListener('storage', checkUser);
  }, []);

  const showNav = !isAuthPage && (hasAuth || isOnboarded || hasLocalUser);

  // Auth guard & Supabase session sync. This used to re-run on every route
  // change, refetching the session and hitting /api/economy/profile each time
  // — a per-navigation round trip. Split into a one-time hydrate and a
  // separate cheap redirect guard.
  React.useEffect(() => {
    const hydrate = async () => {
      // If Supabase isn't configured, fall back to local token check
      if (!supabase) {
        setHasAuth(Boolean(localStorage.getItem('botanical_guardian_auth_token')));
        return;
      }

      const { data: { session } } = await supabase.auth.getSession();
      setHasAuth(Boolean(session || localStorage.getItem('botanical_guardian_auth_token')));

      if (session) {
        // Ensure local storage is synced for Dexie / GameService
        const u = session.user;
        const userId = `sb_${u.id}`;
        localStorage.setItem('botanical_guardian_auth_token', session.access_token);
        localStorage.setItem('botanical_guardian_userId', userId);
        localStorage.setItem('botanical_guardian_user_email', u.email ?? '');
        localStorage.setItem('botanical_guardian_onboarded', '1');
        // Drain anything the outbox still owes the server BEFORE pulling.
        // Order matters: pullServerProfile deliberately bails while entries
        // are queued, because it must not overwrite a local balance the
        // server hasn't caught up with. So without a flush first, deltas
        // stranded by an outage would sit indefinitely — the pull would keep
        // deferring to a queue that nothing else on this path ever drains,
        // and they'd only move if the user happened to earn something.
        GameService.flushSeedSyncOutbox(userId)
          .catch((err) => {
            // A flush that throws must not take the pull down with it. Chaining
            // straight to .then() would leave the balance unsynced for the whole
            // session on any IndexedDB hiccup, with nothing on screen to say so.
            console.error('[Layout] Seed outbox flush failed:', err);
          })
          .then(() => {
            GameService.pullServerProfile(userId);
          });
      }
    };

    hydrate();

    // Listen for auth state changes (login, logout, token refresh)
    if (supabase) {
      const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
        if (session) {
          setHasAuth(true);
          localStorage.setItem('botanical_guardian_auth_token', session.access_token);
        } else {
          setHasAuth(Boolean(localStorage.getItem('botanical_guardian_auth_token')));
        }
      });
      return () => subscription.unsubscribe();
    }
  }, []);

  // Auto-logout after 15 minutes of inactivity.
  React.useEffect(() => {
    if (!hasAuth) return;
    let t: ReturnType<typeof setTimeout>;
    let last = Date.now();
    const logout = () => {
      supabase?.auth.signOut();
      localStorage.removeItem('botanical_guardian_auth_token');
      try {
        document.cookie = 'sb-access-token=; path=/; max-age=0; SameSite=Lax';
      } catch {}
      navigate('/auth', { state: { message: 'Session expired due to inactivity.' }, replace: true });
    };
    const reset = () => {
      const now = Date.now();
      if (now - last > 1000) {
        last = now;
        clearTimeout(t);
        t = setTimeout(logout, 900_000);
      }
    };
    t = setTimeout(logout, 900_000);
    const events = ['pointerdown', 'keydown', 'scroll', 'mousemove', 'touchstart'];
    events.forEach(e => window.addEventListener(e, reset, { passive: true }));
    return () => {
      clearTimeout(t);
      events.forEach(e => window.removeEventListener(e, reset));
    };
  }, [hasAuth, navigate]);

  // Redirect guard only — depends on the route so a fresh visit to a protected
  // page still bounces to /auth, but navigation between pages is free.
  React.useEffect(() => {
    if (hasAuth) return;
    const token = localStorage.getItem('botanical_guardian_auth_token');
    if (!token && !isPublicPage) {
      // Send them back to whatever they were reaching for once they sign up.
      rememberAuthReturn(`${location.pathname}${location.search}`);
      navigate('/auth', { replace: true });
    }
  }, [hasAuth, isPublicPage, navigate, location.pathname, location.search]);

  return (
    <div className="min-h-screen flex flex-col font-sans relative overflow-x-hidden" id="app-shell" style={{ background: 'var(--bg-primary)', color: 'var(--text-primary)' }}>
      <GardenAmbience />
      <PageTransitionProvider>
        {/* First Tab stop on every page. With a header, a hero and a nav row
            ahead of the content, a keyboard user otherwise tabs through a dozen
            decorative controls to reach the page they asked for. */}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[200] focus:px-5 focus:py-3 focus:rounded-xl focus:bg-[var(--moss)] focus:text-white focus:text-sm focus:font-bold focus:shadow-lg"
        >
          Skip to main content
        </a>

        <RouteAnnouncer />

        {/* Navigation chrome: Sidebar on desktop, NavigationBar on mobile, MobileBottomNav on small phones */}
        <div className="flex-grow flex flex-col md:flex-row w-full min-w-0">
          {showNav && <Sidebar />}

          <div className="flex-1 flex flex-col min-w-0 w-full">
            {showNav && <NavigationBar className="md:hidden" />}
            {!showNav && !isAuthPage && (
              <div className="w-full px-4 sm:px-6 pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label={theme === 'night' ? 'Switch to Day theme' : 'Switch to Night theme'}
                  aria-pressed={theme === 'night'}
                  className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border-light bg-bg-secondary/90 text-xs font-medium text-text-primary hover:bg-bg-secondary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--moss)]"
                >
                  {theme === 'night' ? <Sun size={14} aria-hidden="true" /> : <Moon size={14} aria-hidden="true" />}
                  <span>{theme === 'night' ? 'Night' : 'Day'}</span>
                </button>
              </div>
            )}

            {/* tabIndex and focus:outline-none are a pair: the outline rule gives
                RouteAnnouncer somewhere to put focus after a route change, and
                outline-none stops that programmatic move from painting a ring
                around the whole page. The skip link keeps its own ring. */}
            <main
              id="main-content"
              tabIndex={-1}
              className="flex-grow relative z-10 w-full min-w-0 pb-28 md:pb-12 overflow-x-hidden overflow-y-auto focus:outline-none"
            >
              {children}
            </main>

            {!isAuthPage && !(!hasAuth && location.pathname === '/' && typeof window !== 'undefined' && localStorage.getItem('botanical_guardian_onboarded') !== '1') && <Footer showNav={showNav} />}
          </div>
        </div>

        {showNav && <MobileBottomNav />}
        {showNav && <QuickActionsFab />}
        {showNav && <FloatingAssistant />}
      </PageTransitionProvider>
    </div>
  );
}


function Footer({ showNav }: { showNav: boolean }) {
  return (
    <footer className={`w-full px-6 pt-8 ${showNav ? 'pb-28 pr-20 md:pb-8 md:pr-24' : 'pb-8'} mt-12 border-t border-border-light flex flex-col md:flex-row justify-between items-center gap-4 text-xs font-black uppercase tracking-widest text-text-muted`}>
      <div className="flex items-center gap-2">
        <MessageCircle size={14} aria-hidden="true" />
        <span>Diagnostic Research Protocol v1.4.0 active</span>
      </div>
      {/* min-h-[44px] guarantees a 44px tap height across all widths, and md:pr-24
          clears the fixed bottom-right FAB column on desktop. Library is here
          because the bottom bar caps at five and cannot carry it; this is the
          phone's only route to the Field Library now. */}
      <div className="flex flex-wrap justify-center gap-x-4 gap-y-1">
        <Link to="/lab" className="min-h-[44px] inline-flex items-center px-1.5">Lab Notes</Link>
        <Link to="/library" className="min-h-[44px] inline-flex items-center px-1.5">Library</Link>
        <Link to="/settings" className="min-h-[44px] inline-flex items-center px-1.5">Settings</Link>
        <Link to="/help" className="min-h-[44px] inline-flex items-center px-1.5">Help &amp; FAQ</Link>
        <Link to="/privacy" className="min-h-[44px] inline-flex items-center px-1.5">Privacy</Link>
        <Link to="/terms" className="min-h-[44px] inline-flex items-center px-1.5">Terms</Link>
      </div>
    </footer>
  );
}
