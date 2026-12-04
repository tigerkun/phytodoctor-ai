import { NavLink, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Sun, Moon } from 'lucide-react';
import { useDayNightTheme } from '@/hooks/useDayNightTheme';
import { bottomBarDestinations, isDestinationActive } from '@/lib/navRoutes';

export default function MobileBottomNav() {
  const location = useLocation();
  const { theme, toggleTheme, isAutomatic } = useDayNightTheme();
  const navItems = bottomBarDestinations();

  return (
    <nav
      aria-label="Primary"
      className="fixed bottom-0 left-0 right-0 z-50 md:hidden flex justify-around items-center px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] border-t backdrop-blur-lg shadow-2xl"
      style={{
        background: theme === 'day' ? 'rgba(255, 248, 240, 0.88)' : 'rgba(15, 20, 25, 0.88)',
        borderColor: theme === 'day' ? 'rgba(90, 122, 90, 0.15)' : 'rgba(255, 255, 255, 0.08)'
      }}
    >
      {navItems.map((item) => {
        const active = isDestinationActive(item.path, location.pathname);
        const Icon = item.Icon;

        return (
          <NavLink
            key={item.path}
            to={item.path}
            end={item.path === '/'}
            // The visible label is set in the abbreviated 8px caps used by the
            // bar. This is the full name, so a screen reader says "Care-Off
            // Arena" rather than the four letters that fit at that size.
            aria-label={item.label}
            className="relative flex min-h-[44px] min-w-0 flex-1 flex-col items-center justify-center rounded-2xl py-1.5 px-1 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            style={{
              color: active
                ? 'var(--accent)'
                : 'var(--text-secondary)'
            }}
          >
            <div
              className="relative z-10 flex flex-col items-center gap-1 transition-transform duration-100 active:scale-[0.98]"
            >
              <Icon size={18} aria-hidden="true" className={active ? 'stroke-[2.5]' : 'stroke-[1.8]'} />
              <span aria-hidden="true" className="whitespace-nowrap text-[8px] font-black uppercase tracking-[0.08em] font-sans">
                {item.short}
              </span>
            </div>

            {active && (
              <motion.div
                layoutId="bottom-nav-active"
                className="absolute inset-0 rounded-2xl -z-0"
                style={{
                  background: theme === 'day'
                    ? 'rgba(90, 122, 90, 0.08)'
                    : 'rgba(255, 255, 255, 0.04)',
                }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
              />
            )}
          </NavLink>
        );
      })}

      {/* Day/Night Toggle */}
      <button
        onClick={toggleTheme}
        aria-label={theme === 'day' ? 'Switch to night theme' : 'Switch to day theme'}
        className="relative flex min-h-[44px] min-w-0 flex-1 flex-col items-center justify-center rounded-2xl py-1.5 px-1 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        style={{
          color: 'var(--text-secondary)'
        }}
      >
        <div
          className="relative z-10 flex flex-col items-center gap-1 transition-transform duration-100 active:scale-[0.98]"
        >
          {theme === 'day' ? <Moon size={18} aria-hidden="true" className="stroke-[1.8]" /> : <Sun size={18} aria-hidden="true" className="stroke-[1.8]" />}
          <span aria-hidden="true" className="whitespace-nowrap text-[8px] font-black uppercase tracking-[0.08em] font-sans">
            {theme === 'day' ? 'Night' : 'Day'}
          </span>
        </div>
      </button>
    </nav>
  );
}