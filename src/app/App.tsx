import { lazy, Suspense } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { ThemeProvider } from './ThemeContext';
import { ToastProvider } from './ToastContext';
import Landing from '../pages/Landing';

// Lazy-load heavy routes so landing page remains fast & lightweight
const Dashboard = lazy(() => import('../pages/Dashboard'));
const TemplateEditor = lazy(() => import('../pages/TemplateEditor'));
const Generate = lazy(() => import('../pages/Generate'));
const Settings = lazy(() => import('../pages/Settings'));

function RouteLoader() {
  return (
    <div className="flex h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
      <div className="flex items-center gap-2.5 text-sm text-slate-600 dark:text-slate-300">
        <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
        Loading…
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <HashRouter>
          <Suspense fallback={<RouteLoader />}>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/editor/:templateId" element={<TemplateEditor />} />
              <Route path="/generate/:templateId" element={<Generate />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </HashRouter>
      </ToastProvider>
    </ThemeProvider>
  );
}
