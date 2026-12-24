import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Cpu,
  FileSpreadsheet,
  FolderArchive,
  Layers,
  Lock,
  QrCode,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { AppHeader, LogoMark } from '../components/layout/AppHeader';
import { Button } from '../components/ui';
import { createDemoCertificateTemplate, createDemoStudentIdTemplate } from '../lib/demo/demoData';
import { listTemplates } from '../lib/storage/templateRepo';
import { useToast } from '../app/ToastContext';

const SAMPLE_PREVIEW_CARDS = [
  { name: 'Aarav Rao', course: 'Robotics Foundations', id: '001', date: '24 Dec 2026', accent: 'bg-brand-600' },
  { name: 'Rahul Kumar', course: 'Applied AI Workshop', id: '002', date: '24 Dec 2026', accent: 'bg-violet-600' },
  { name: 'Sneha R', course: 'IoT Systems Lab', id: '003', date: '24 Dec 2026', accent: 'bg-indigo-700' },
];

export default function Landing() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const [loadingDemo, setLoadingDemo] = useState(false);

  const handleTryDemo = async () => {
    setLoadingDemo(true);
    try {
      const existing = await listTemplates();
      let demoCert = existing.find((t) => t.isDemo && t.documentType === 'certificate');
      const demoId = existing.find((t) => t.isDemo && t.documentType === 'student_id');
      if (!demoCert) {
        demoCert = await createDemoCertificateTemplate();
      }
      if (!demoId) {
        await createDemoStudentIdTemplate();
      }
      notify('Sample certificate and student pass templates added locally.', 'success');
      navigate(`/generate/${demoCert.id}?demo=1`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not initialize demo templates.', 'error');
    } finally {
      setLoadingDemo(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <AppHeader />

      <main>
        {/* Hero */}
        <section className="mx-auto max-w-7xl px-4 pb-16 pt-12 sm:px-6 sm:pt-16">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <div className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-medium text-brand-700 dark:border-brand-900/60 dark:bg-brand-950/60 dark:text-brand-300">
                <Lock className="h-3 w-3" />
                Runs entirely inside your browser — zero uploads
              </div>
              <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-5xl sm:leading-[1.1] dark:text-white">
                Turn one design into hundreds of personalized documents.
              </h1>
              <p className="mt-4 max-w-xl text-base leading-relaxed text-slate-600 dark:text-slate-300">
                Upload your ID card, certificate, or event badge design, place dynamic text, photo, and QR fields visually, import Excel or CSV data, and export print-ready PDFs, PNGs, or ZIP archives locally on your device.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Link to="/dashboard?create=1">
                  <Button variant="primary" size="lg">
                    Create Template
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Button variant="outline" size="lg" onClick={handleTryDemo} loading={loadingDemo}>
                  <Sparkles className="h-4 w-4 text-brand-600 dark:text-brand-400" />
                  Try Demo
                </Button>
                <Link to="/dashboard" className="text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100">
                  Open Dashboard
                </Link>
              </div>

              <p className="mt-5 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                No account needed. Your templates, spreadsheets, photos, and generated files never leave this device.
              </p>
            </div>

            {/* Visual illustration: one master template becoming personalized certificates */}
            <div className="lg:col-span-6">
              <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-3 flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <span>1 Template</span>
                  <span>→</span>
                  <span>Personalized Batch (Example)</span>
                </div>

                <div className="grid gap-4 sm:grid-cols-12 sm:items-center">
                  {/* Master Template Card */}
                  <div className="sm:col-span-5">
                    <div className="rounded-xl border-2 border-dashed border-brand-300 bg-brand-50/40 p-3 dark:border-brand-800 dark:bg-brand-950/20">
                      <div className="aspect-[1.414/1] rounded-lg border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-700 dark:bg-slate-950">
                        <div className="flex h-full flex-col justify-between text-center">
                          <div>
                            <div className="text-[7px] font-bold uppercase tracking-widest text-brand-600 dark:text-brand-400">
                              Certificate Template
                            </div>
                            <div className="mt-1 h-1 w-10 mx-auto rounded bg-slate-200 dark:bg-slate-700" />
                          </div>
                          <div className="space-y-1.5">
                            <div className="mx-auto inline-block rounded border border-brand-400 bg-brand-50 px-2 py-0.5 font-mono text-[9px] font-semibold text-brand-700 dark:bg-brand-950 dark:text-brand-300">
                              {'{{full_name}}'}
                            </div>
                            <div className="mx-auto block w-fit rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-mono text-[7px] text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              {'{{course}}'}
                            </div>
                          </div>
                          <div className="flex items-end justify-between text-[6px] font-mono text-slate-500">
                            <span className="rounded border border-slate-200 px-1 py-0.5 dark:border-slate-700">
                              {'{{issue_date}}'}
                            </span>
                            <span className="rounded border border-slate-200 px-1 py-0.5 dark:border-slate-700">
                              QR: {'{{student_id}}'}
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="mt-2 flex items-center justify-center gap-1 text-[10px] font-medium text-brand-700 dark:text-brand-300">
                        <FileSpreadsheet className="h-3 w-3" />
                        + recipients.xlsx
                      </div>
                    </div>
                  </div>

                  {/* Output Stack */}
                  <div className="space-y-2.5 sm:col-span-7">
                    {SAMPLE_PREVIEW_CARDS.map((card) => (
                      <div
                        key={card.id}
                        className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-2.5 shadow-sm transition-transform hover:-translate-y-0.5 dark:border-slate-700/80 dark:bg-slate-950"
                      >
                        <div className={`h-11 w-1.5 shrink-0 rounded-full ${card.accent}`} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {card.name}
                            </span>
                            <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              #{card.id}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="truncate">{card.course}</span>
                            <span className="shrink-0">{card.date}</span>
                          </div>
                        </div>
                        <QrCode className="h-7 w-7 shrink-0 text-slate-700 dark:text-slate-300" />
                      </div>
                    ))}
                    <p className="pt-0.5 text-center text-[10px] text-slate-400">
                      Illustrative fictional sample outputs • PDF, PNG, JPG &amp; ZIP
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Three Steps */}
        <section className="border-t border-slate-200/80 bg-white py-14 dark:border-slate-800 dark:bg-slate-900/50">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
              How it works
            </h2>
            <div className="mt-6 grid gap-5 md:grid-cols-3">
              {[
                {
                  step: '01',
                  icon: Upload,
                  title: 'Upload your design',
                  text: 'Start with a PNG, JPG, or multi-page PDF design (or a blank canvas). Set real-world dimensions in mm, inches, or pixels—including front & back for ID cards.',
                },
                {
                  step: '02',
                  icon: Layers,
                  title: 'Place dynamic fields',
                  text: 'Use the visual canvas editor to drag, resize, and style dynamic text, recipient photos, logos, shapes, and QR codes with snapping guides and autosave.',
                },
                {
                  step: '03',
                  icon: FolderArchive,
                  title: 'Import data & export bulk files',
                  text: 'Drop in an Excel or CSV file, map columns, match photos by ID or filename, preview every record, and download individual files, a ZIP, combined PDF, or A4 print sheets.',
                },
              ].map(({ step, icon: Icon, title, text }) => (
                <div
                  key={step}
                  className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-5 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-950/70 dark:text-brand-400">
                      <Icon className="h-4.5 w-4.5" />
                    </div>
                    <span className="font-mono text-xs font-semibold text-slate-400">{step}</span>
                  </div>
                  <h3 className="mt-4 text-sm font-semibold text-slate-900 dark:text-white">{title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">{text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Feature Highlights */}
        <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                icon: Cpu,
                title: 'Fast Local Rendering',
                text: 'Web Workers and OffscreenCanvas generate print-resolution batches in chunks with progress and cancellation.',
              },
              {
                icon: FileSpreadsheet,
                title: 'Safe Excel & CSV Import',
                text: 'Preserves leading zeros (like 001), supports Unicode names, validates missing fields, and never executes formulas.',
              },
              {
                icon: QrCode,
                title: 'Local QR Codes',
                text: 'Generate custom-styled QR codes per recipient directly in the browser with contrast and quiet-zone warnings.',
              },
              {
                icon: ShieldCheck,
                title: 'Portable Project Files',
                text: 'Export any template as a self-contained .templateflow archive to reuse or share without recipient data.',
              },
            ].map(({ icon: Icon, title, text }) => (
              <div
                key={title}
                className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <Icon className="h-5 w-5 text-brand-600 dark:text-brand-400" />
                <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">{title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">{text}</p>
              </div>
            ))}
          </div>

          {/* Privacy Statement */}
          <div className="mt-10 rounded-2xl border border-emerald-200/80 bg-emerald-50/60 p-5 sm:flex sm:items-center sm:justify-between sm:gap-6 dark:border-emerald-900/60 dark:bg-emerald-950/30">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400" />
              <div>
                <h3 className="text-sm font-semibold text-emerald-950 dark:text-emerald-100">
                  Private by architecture
                </h3>
                <p className="mt-0.5 text-xs leading-relaxed text-emerald-900/80 dark:text-emerald-200/80">
                  TemplateFlow has no backend server, no database service, no analytics, and no tracking. All document processing happens locally in your browser memory and IndexedDB storage on your device.
                </p>
              </div>
            </div>
            <Link to="/dashboard?create=1" className="mt-4 inline-block shrink-0 sm:mt-0">
              <Button variant="primary" size="sm">
                Get Started
              </Button>
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200/80 bg-white py-6 dark:border-slate-800 dark:bg-slate-950">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 text-xs text-slate-500 sm:flex-row sm:px-6 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <LogoMark className="h-5 w-5" />
            <span className="font-medium text-slate-700 dark:text-slate-300">TemplateFlow</span>
            <span>• Static client-side document generator</span>
          </div>
          <div className="flex items-center gap-4">
            <Link to="/dashboard" className="hover:text-slate-900 dark:hover:text-slate-200">
              Dashboard
            </Link>
            <Link to="/settings" className="hover:text-slate-900 dark:hover:text-slate-200">
              Settings &amp; Storage
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
