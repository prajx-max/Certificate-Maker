import { Link, useLocation } from 'react-router-dom';
import { LayoutDashboard, Moon, Settings, ShieldCheck, Sun } from 'lucide-react';
import { useTheme } from '../../app/ThemeContext';
import { Button, cn } from '../ui';

export function LogoMark({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#4f46e5" />
      <rect x="7" y="6" width="14" height="17" rx="2.5" fill="white" fillOpacity="0.35" />
      <rect x="11" y="9" width="14" height="17" rx="2.5" fill="white" />
      <rect x="14" y="13" width="8" height="2" rx="1" fill="#4f46e5" />
      <rect x="14" y="17" width="5" height="2" rx="1" fill="#818cf8" />
      <circle cx="21" cy="21" r="2" fill="#4f46e5" />
    </svg>
  );
}

export function AppHeader({ compact = false }: { compact?: boolean }) {
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const isDashboard = location.pathname.startsWith('/dashboard');
  const isSettings = location.pathname.startsWith('/settings');

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-md dark:border-slate-800 dark:bg-slate-950/85">
      <div
        className={cn(
          'mx-auto flex items-center justify-between px-4 sm:px-6',
          compact ? 'h-12 max-w-full' : 'h-14 max-w-7xl',
        )}
      >
        <div className="flex items-center gap-6">
          <Link to="/" className="flex items-center gap-2.5 font-semibold tracking-tight text-slate-900 dark:text-white">
            <LogoMark className="h-7 w-7" />
            <span className="text-[15px]">TemplateFlow</span>
          </Link>
          <nav className="hidden items-center gap-1 sm:flex" aria-label="Primary navigation">
            <Link
              to="/dashboard"
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors',
                isDashboard
                  ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/70 dark:text-brand-300'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800',
              )}
            >
              <LayoutDashboard className="h-3.5 w-3.5" />
              Dashboard
            </Link>
            <Link
              to="/settings"
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors',
                isSettings
                  ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/70 dark:text-brand-300'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800',
              )}
            >
              <Settings className="h-3.5 w-3.5" />
              Settings
            </Link>
          </nav>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700 md:inline-flex dark:bg-emerald-950/60 dark:text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            100% Local Processing
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="h-8 w-8 p-0"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
          <Link to="/dashboard" className="sm:hidden">
            <Button variant="ghost" size="sm" className="h-8 w-8 p-0" aria-label="Dashboard">
              <LayoutDashboard className="h-4 w-4" />
            </Button>
          </Link>
          <Link to="/settings" className="sm:hidden">
            <Button variant="ghost" size="sm" className="h-8 w-8 p-0" aria-label="Settings">
              <Settings className="h-4 w-4" />
            </Button>
          </Link>
        </div>
      </div>
    </header>
  );
}
