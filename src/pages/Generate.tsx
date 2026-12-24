import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FolderArchive,
  Image as ImageIcon,
  Loader2,
  Play,
  RotateCcw,
  Save,
  Sparkles,
} from 'lucide-react';
import type {
  ExportMode,
  ExportOptions,
  GenerationProgress,
  IndividualFormat,
  PrintSheetConfig,
} from '../types/generation';
import type {
  FieldMapping,
  ParsedSheetData,
  PhotoAsset,
  PhotoMatchStrategy,
  SpreadsheetRecord,
} from '../types/spreadsheet';
import type { DateFormat, SavedBatch, TemplateDocument } from '../types/template';
import { useToast } from '../app/ToastContext';
import { useBeforeUnload } from '../hooks/useBeforeUnload';
import { getTemplate } from '../lib/storage/templateRepo';
import {
  addHistoryEntry,
  getSettings,
  listSavedBatches,
  saveBatchLocally,
} from '../lib/storage/settingsRepo';
import {
  buildRecordsFromRows,
  loadWorkbookSheetRows,
  parseSpreadsheetFile,
} from '../lib/spreadsheet/parse';
import { buildAutoMappings, mapRecordValues } from '../lib/spreadsheet/mapping';
import { validateRecords } from '../lib/spreadsheet/validation';
import { generateSampleCsvBlob, generateSampleXlsxBlob } from '../lib/spreadsheet/sampleExport';
import { matchPhotosToRecords } from '../lib/photos/match';
import { buildFilename } from '../lib/export/filename';
import { computePrintSheetGrid } from '../lib/export/pdfExport';
import {
  runBulkGenerationJob,
  triggerBlobDownload,
  type GeneratedOutputFile,
} from '../lib/export/batchExport';
import { PRINT_SHEET_PRESETS } from '../lib/templates/presets';
import { validateSpreadsheetFile } from '../lib/validation/files';
import { buildDemoRecords, generateDemoAvatarPhotos } from '../lib/demo/demoData';
import { AppHeader } from '../components/layout/AppHeader';
import { PhotoMatchingPanel } from '../components/import/PhotoMatchingPanel';
import { PreviewPanel } from '../components/generation/PreviewPanel';
import {
  Badge,
  Button,
  Card,
  Input,
  Label,
  Modal,
  ProgressBar,
  Select,
  Toggle,
  cn,
} from '../components/ui';

type Step = 'data' | 'mapping' | 'photos' | 'export';

export default function Generate() {
  const { templateId } = useParams<{ templateId: string }>();
  const [searchParams] = useSearchParams();
  const { notify } = useToast();

  const [template, setTemplate] = useState<TemplateDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [step, setStep] = useState<Step>('data');
  const [limits, setLimits] = useState({ maxPhotoSizeMb: 10, maxPhotoCount: 2000, maxDecompressedMb: 250 });

  // Spreadsheet state (in-memory by default)
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sheetData, setSheetData] = useState<ParsedSheetData | null>(null);
  const [records, setRecords] = useState<SpreadsheetRecord[]>([]);
  const [mappings, setMappings] = useState<FieldMapping[]>([]);
  const [globalDateFormat, setGlobalDateFormat] = useState<DateFormat>('original');
  const [savedBatches, setSavedBatches] = useState<SavedBatch[]>([]);
  const [parsing, setParsing] = useState(false);

  // Photos state (in-memory)
  const [photos, setPhotos] = useState<PhotoAsset[]>([]);
  const [photoStrategy, setPhotoStrategy] = useState<PhotoMatchStrategy>('id_column');
  const [photoColumn, setPhotoColumn] = useState<string>('');
  const [manualOverrides, setManualOverrides] = useState<Record<string, string>>({});

  // Export configuration
  const [exportMode, setExportMode] = useState<ExportMode>('zip_png');
  const [individualFormat, setIndividualFormat] = useState<IndividualFormat>('pdf');
  const [dpi, setDpi] = useState<number>(300);
  const [jpgQuality, setJpgQuality] = useState<number>(0.92);
  const [filenamePattern, setFilenamePattern] = useState<string>('{full_name}_{student_id}');
  const [splitSize, setSplitSize] = useState<number>(0);
  const [includeAllPages, setIncludeAllPages] = useState<boolean>(true);
  const [includeFailedReport, setIncludeFailedReport] = useState<boolean>(true);
  const [pdfTextMode, setPdfTextMode] = useState<'auto' | 'raster'>('auto');
  const [printSheet, setPrintSheet] = useState<PrintSheetConfig>({
    enabled: false,
    pagePreset: 'a4_portrait',
    marginMm: 10,
    gapXMmm: 4,
    gapYMmm: 4,
    cutMarks: true,
    frontBackMode: 'duplex_sheets',
  });

  // Generation runtime state
  const [progress, setProgress] = useState<GenerationProgress>({
    phase: 'idle',
    current: 0,
    total: 0,
    completed: 0,
    failed: 0,
    currentLabel: '',
    failedRecords: [],
  });
  const [genModalOpen, setGenModalOpen] = useState(false);
  const [outputs, setOutputs] = useState<GeneratedOutputFile[]>([]);
  const [usedWorker, setUsedWorker] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const isGenerating =
    progress.phase === 'preparing' || progress.phase === 'rendering' || progress.phase === 'packaging';
  useBeforeUnload(
    isGenerating,
    'Documents are still being generated in this browser tab. Leaving now will cancel the job.',
  );

  useEffect(() => {
    if (!templateId) return;
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const [tpl, settings, batches] = await Promise.all([
          getTemplate(templateId),
          getSettings(),
          listSavedBatches(templateId),
        ]);
        if (!active) return;
        setLimits({
          maxPhotoSizeMb: settings.maxPhotoSizeMb,
          maxPhotoCount: settings.maxPhotoCount,
          maxDecompressedMb: settings.maxZipDecompressedMb,
        });
        setDpi(settings.defaultDpi);
        setExportMode(
          settings.defaultExportFormat === 'pdf'
            ? 'combined_pdf'
            : settings.defaultExportFormat === 'jpg'
              ? 'zip_jpg'
              : 'zip_png',
        );
        setSavedBatches(batches);
        setTemplate(tpl ?? null);

        if (tpl && searchParams.get('demo') === '1') {
          const demo = buildDemoRecords();
          const fakeSheet: ParsedSheetData = {
            fileName: 'fictional_demo_recipients.csv',
            sheetNames: ['Demo'],
            selectedSheet: 'Demo',
            rawRows: [demo.headers, ...demo.records.map((r) => demo.headers.map((h) => r.values[h]))],
            headerRowIndex: 0,
            headers: demo.headers,
            records: demo.records,
          };
          setSheetData(fakeSheet);
          setRecords(demo.records);
          setMappings(buildAutoMappings(tpl, demo.headers));
          setPhotoColumn('student_id');
          setPhotoStrategy('id_column');
          if (tpl.pages.some((p) => p.elements.some((e) => e.type === 'image' && e.mode === 'dynamic'))) {
            const demoPhotos = await generateDemoAvatarPhotos();
            if (active) setPhotos(demoPhotos);
          }
          setStep('export');
        }
      } catch (err) {
        if (active) notify(err instanceof Error ? err.message : 'Could not load template.', 'error');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [templateId, searchParams]);

  const hasPhotoSlot = useMemo(
    () => Boolean(template?.pages.some((p) => p.elements.some((e) => e.type === 'image' && e.mode === 'dynamic'))),
    [template],
  );

  const photoMatchState = useMemo(
    () =>
      matchPhotosToRecords(records, photos, {
        strategy: photoStrategy,
        matchColumn: photoColumn,
        manualOverrides,
      }),
    [records, photos, photoStrategy, photoColumn, manualOverrides],
  );

  const validationIssues = useMemo(
    () =>
      validateRecords(records, mappings, {
        photoAssignments: photoMatchState.assignments,
        requirePhotos: hasPhotoSlot,
      }),
    [records, mappings, photoMatchState.assignments, hasPhotoSlot],
  );

  const errorCount = useMemo(
    () => validationIssues.filter((i) => i.severity === 'error').length,
    [validationIssues],
  );
  const warningCount = useMemo(
    () => validationIssues.filter((i) => i.severity === 'warning').length,
    [validationIssues],
  );
  const activeRecords = useMemo(() => records.filter((r) => !r.excluded), [records]);

  const handleUploadSpreadsheet = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !template) return;
    const valid = validateSpreadsheetFile(file);
    if (!valid.ok) {
      notify(valid.error, 'error');
      return;
    }
    setParsing(true);
    try {
      const parsed = await parseSpreadsheetFile(file);
      setSourceFile(file);
      setSheetData(parsed);
      setRecords(parsed.records);
      const auto = buildAutoMappings(template, parsed.headers);
      setMappings(auto);
      // Guess best photo match column
      const guessIdCol =
        parsed.headers.find((h) => /student_id|employee_id|^id$|roll/i.test(h)) ||
        parsed.headers.find((h) => /photo|image|avatar/i.test(h)) ||
        parsed.headers[0] ||
        '';
      setPhotoColumn(guessIdCol);
      setPhotoStrategy(/photo|image/i.test(guessIdCol) ? 'filename' : 'id_column');
      setManualOverrides({});
      notify(`Loaded ${parsed.records.length} record(s) from "${file.name}".`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not parse spreadsheet.', 'error');
    } finally {
      setParsing(false);
    }
  };

  const handleSwitchSheet = async (sheetName: string) => {
    if (!sourceFile || !template || !sheetData) return;
    setParsing(true);
    try {
      const rawRows = await loadWorkbookSheetRows(sourceFile, sheetName);
      const built = buildRecordsFromRows(rawRows, 0);
      setSheetData({
        ...sheetData,
        selectedSheet: sheetName,
        rawRows,
        headerRowIndex: 0,
        headers: built.headers,
        records: built.records,
      });
      setRecords(built.records);
      setMappings(buildAutoMappings(template, built.headers));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to switch worksheet.', 'error');
    } finally {
      setParsing(false);
    }
  };

  const handleChangeHeaderRow = (newHeaderIdx: number) => {
    if (!sheetData || !template) return;
    const built = buildRecordsFromRows(sheetData.rawRows, newHeaderIdx);
    setSheetData({
      ...sheetData,
      headerRowIndex: newHeaderIdx,
      headers: built.headers,
      records: built.records,
    });
    setRecords(built.records);
    setMappings(buildAutoMappings(template, built.headers));
  };

  const handleLoadDemoData = async () => {
    if (!template) return;
    const demo = buildDemoRecords();
    setSheetData({
      fileName: 'fictional_demo_recipients.csv',
      sheetNames: ['Demo'],
      selectedSheet: 'Demo',
      rawRows: [demo.headers, ...demo.records.map((r) => demo.headers.map((h) => r.values[h]))],
      headerRowIndex: 0,
      headers: demo.headers,
      records: demo.records,
    });
    setRecords(demo.records);
    setMappings(buildAutoMappings(template, demo.headers));
    setPhotoColumn('student_id');
    setPhotoStrategy('id_column');
    if (hasPhotoSlot) {
      const demoPhotos = await generateDemoAvatarPhotos();
      setPhotos(demoPhotos);
    }
    notify('Loaded 20 fictional sample recipient records.', 'success');
  };

  const handleSaveBatchExplicitly = async () => {
    if (!template || !sheetData || records.length === 0) return;
    try {
      const mappingRecord: Record<string, string> = {};
      for (const m of mappings) mappingRecord[m.fieldKey] = m.column;
      const saved = await saveBatchLocally({
        templateId: template.id,
        name: `${sheetData.fileName} (${activeRecords.length} rows)`,
        headers: sheetData.headers,
        rows: records.map((r) => r.values),
        mappings: mappingRecord,
        dateFormat: globalDateFormat,
        photoColumn,
      });
      setSavedBatches((prev) => [saved, ...prev]);
      notify('Batch saved locally in IndexedDB.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save batch locally.', 'error');
    }
  };

  const handleLoadSavedBatch = (batch: SavedBatch) => {
    if (!template) return;
    const restored: SpreadsheetRecord[] = batch.rows.map((vals, i) => ({
      rowIndex: i + 2,
      id: `saved_${batch.id}_${i}`,
      values: vals,
      excluded: false,
    }));
    setSheetData({
      fileName: batch.name,
      sheetNames: ['Saved'],
      selectedSheet: 'Saved',
      rawRows: [batch.headers, ...batch.rows.map((r) => batch.headers.map((h) => r[h] ?? ''))],
      headerRowIndex: 0,
      headers: batch.headers,
      records: restored,
    });
    setRecords(restored);
    const auto = buildAutoMappings(template, batch.headers).map((m) => ({
      ...m,
      column: batch.mappings[m.fieldKey] ?? m.column,
    }));
    setMappings(auto);
    setGlobalDateFormat(batch.dateFormat);
    if (batch.photoColumn) setPhotoColumn(batch.photoColumn);
    notify(`Loaded saved batch "${batch.name}".`, 'success');
  };

  const updateCell = (rowId: string, col: string, value: string) => {
    setRecords((prev) =>
      prev.map((r) => (r.id === rowId ? { ...r, values: { ...r.values, [col]: value } } : r)),
    );
  };

  const toggleExclude = (rowId: string) => {
    setRecords((prev) =>
      prev.map((r) => (r.id === rowId ? { ...r, excluded: !r.excluded } : r)),
    );
  };

  const runGeneration = async (overrideRecords?: SpreadsheetRecord[]) => {
    if (!template) return;
    const targetRecords = overrideRecords ?? activeRecords;
    if (targetRecords.length === 0) {
      notify('No active records to generate.', 'warning');
      return;
    }

    const options: ExportOptions = {
      mode: exportMode,
      individualFormat,
      dpi,
      jpgQuality,
      filenamePattern,
      splitSize,
      includeFailedReport,
      includeAllPages,
      pdfTextMode,
      printSheet,
    };

    const controller = new AbortController();
    abortRef.current = controller;
    setOutputs([]);
    setUsedWorker(false);
    setProgress({
      phase: 'preparing',
      current: 0,
      total: targetRecords.length,
      completed: 0,
      failed: 0,
      currentLabel: 'Preparing assets…',
      failedRecords: [],
    });
    setGenModalOpen(true);

    try {
      const res = await runBulkGenerationJob({
        template,
        records: targetRecords,
        mappings,
        globalDateFormat,
        photos,
        photoAssignments: photoMatchState.assignments,
        options,
        onProgress: (p) => setProgress(p),
        signal: controller.signal,
      });

      setUsedWorker(res.usedWorker);
      setOutputs(res.files);
      setProgress({
        phase: res.cancelled ? 'cancelled' : 'done',
        current: res.completed + res.failed,
        total: targetRecords.length,
        completed: res.completed,
        failed: res.failed,
        currentLabel: res.cancelled ? 'Cancelled' : 'Complete',
        failedRecords: res.failedRecords,
      });

      if (!res.cancelled) {
        await addHistoryEntry({
          templateId: template.id,
          templateName: template.name,
          recordCount: targetRecords.length,
          successCount: res.completed,
          failedCount: res.failed,
          format: exportMode === 'individual' ? individualFormat : exportMode,
          dpi,
        });
      }

      if (res.files.length === 1 && !res.cancelled) {
        triggerBlobDownload(res.files[0].blob, res.files[0].filename);
      }
    } catch (err) {
      setProgress((prev) => ({
        ...prev,
        phase: 'error',
        message: err instanceof Error ? err.message : 'Generation failed.',
      }));
    } finally {
      abortRef.current = null;
    }
  };

  const handleRetryFailed = () => {
    const failedIds = new Set(progress.failedRecords.map((f) => f.rowId));
    const failedRows = records.filter((r) => failedIds.has(r.id));
    if (failedRows.length > 0) {
      void runGeneration(failedRows);
    }
  };

  const sampleFilename = useMemo(() => {
    const first = activeRecords[0];
    const ext =
      exportMode === 'zip_jpg' || (exportMode === 'individual' && individualFormat === 'jpg')
        ? 'jpg'
        : exportMode === 'zip_png' || (exportMode === 'individual' && individualFormat === 'png')
          ? 'png'
          : 'pdf';
    if (!first) return buildFilename(filenamePattern, { full_name: 'Aarav Rao', student_id: '001' }, 1, ext);
    return buildFilename(filenamePattern, mapRecordValues(first.values, mappings, globalDateFormat), first.rowIndex, ext);
  }, [activeRecords, exportMode, individualFormat, filenamePattern, mappings, globalDateFormat]);

  const printSheetPreview = useMemo(() => {
    if (!template) return null;
    return computePrintSheetGrid(template.physical, printSheet);
  }, [template, printSheet]);

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
        <Loader2 className="h-5 w-5 animate-spin text-brand-600" />
      </div>
    );
  }

  if (!template) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 bg-slate-50 p-6 text-center dark:bg-slate-950">
        <AlertCircle className="h-8 w-8 text-slate-400" />
        <h1 className="text-base font-semibold">Template not found</h1>
        <Link to="/dashboard">
          <Button variant="primary" size="sm">Back to Dashboard</Button>
        </Link>
      </div>
    );
  }

  const steps: Array<{ id: Step; label: string; done?: boolean }> = [
    { id: 'data', label: '1. Import Data', done: records.length > 0 },
    { id: 'mapping', label: '2. Map & Validate', done: records.length > 0 && errorCount === 0 },
    { id: 'photos', label: hasPhotoSlot ? '3. Photos' : '3. Photos (Optional)', done: photos.length > 0 },
    { id: 'export', label: '4. Preview & Export' },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      <AppHeader />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link to={`/editor/${template.id}`}>
              <Button variant="outline" size="sm">
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Editor
              </Button>
            </Link>
            <div>
              <h1 className="text-lg font-semibold text-slate-900 dark:text-white">{template.name}</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {records.length > 0
                  ? `${activeRecords.length} active record(s) ready • processed locally in your browser`
                  : 'Import Excel or CSV recipient data to generate documents locally'}
              </p>
            </div>
          </div>
          {template.isDemo && (
            <Badge variant="brand">Fictional Demo Template</Badge>
          )}
        </div>

        {/* Step Navigation */}
        <div className="mt-5 flex gap-2 overflow-x-auto pb-1">
          {steps.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStep(s.id)}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors',
                step === s.id
                  ? 'border-brand-500 bg-brand-600 text-white shadow-sm'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
              )}
            >
              {s.done && step !== s.id && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />}
              {s.label}
            </button>
          ))}
        </div>

        {/* Step 1: Data Import */}
        {step === 'data' && (
          <div className="mt-5 space-y-4">
            <Card className="p-6">
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-6 py-10 text-center transition-colors hover:border-brand-400 hover:bg-brand-50/20 dark:border-slate-700 dark:bg-slate-900/40">
                <FileSpreadsheet className="h-8 w-8 text-brand-600 dark:text-brand-400" />
                <span className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                  {parsing ? 'Parsing spreadsheet…' : sheetData ? sheetData.fileName : 'Select or drop an Excel (.xlsx) or CSV file'}
                </span>
                <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Leading zeros (e.g. 001) and Unicode names are preserved. Formulas &amp; macros are never executed.
                </span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="sr-only"
                  onChange={(e) => void handleUploadSpreadsheet(e)}
                  data-testid="spreadsheet-input"
                />
              </label>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const blob = generateSampleCsvBlob(template, 5);
                      triggerBlobDownload(blob, 'sample_recipients.csv');
                    }}
                  >
                    <Download className="h-3.5 w-3.5" />
                    Sample CSV
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={async () => {
                      const blob = await generateSampleXlsxBlob(template, 5);
                      triggerBlobDownload(blob, 'sample_recipients.xlsx');
                    }}
                  >
                    <Download className="h-3.5 w-3.5" />
                    Sample XLSX
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => void handleLoadDemoData()}>
                    <Sparkles className="h-3.5 w-3.5 text-brand-600" />
                    Load 20 Demo Records
                  </Button>
                </div>

                {sheetData && records.length > 0 && (
                  <Button variant="ghost" size="sm" onClick={() => void handleSaveBatchExplicitly()}>
                    <Save className="h-3.5 w-3.5" />
                    Save batch locally (optional)
                  </Button>
                )}
              </div>
            </Card>

            {/* Saved Batches */}
            {savedBatches.length > 0 && (
              <Card className="p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Saved Local Batches
                </h3>
                <div className="mt-2 flex flex-wrap gap-2">
                  {savedBatches.map((b) => (
                    <Button key={b.id} variant="outline" size="xs" onClick={() => handleLoadSavedBatch(b)}>
                      {b.name}
                    </Button>
                  ))}
                </div>
              </Card>
            )}

            {/* Sheet & Header selection + preview */}
            {sheetData && (
              <Card className="space-y-4 p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  {sheetData.sheetNames.length > 1 && (
                    <div>
                      <Label htmlFor="sheet-sel">Worksheet</Label>
                      <Select
                        id="sheet-sel"
                        className="mt-1 h-8 text-xs"
                        value={sheetData.selectedSheet}
                        onChange={(e) => void handleSwitchSheet(e.target.value)}
                      >
                        {sheetData.sheetNames.map((n) => (
                          <option key={n} value={n}>{n}</option>
                        ))}
                      </Select>
                    </div>
                  )}
                  <div>
                    <Label htmlFor="hdr-row">Header Row</Label>
                    <Select
                      id="hdr-row"
                      className="mt-1 h-8 text-xs"
                      value={String(sheetData.headerRowIndex)}
                      onChange={(e) => handleChangeHeaderRow(Number(e.target.value))}
                    >
                      {sheetData.rawRows.slice(0, 8).map((row, i) => (
                        <option key={i} value={String(i)}>
                          Row {i + 1}: {row.slice(0, 4).filter(Boolean).join(', ') || '(empty)'}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
                      <tr>
                        <th className="px-3 py-2">#</th>
                        {sheetData.headers.map((h) => (
                          <th key={h} className="whitespace-nowrap px-3 py-2">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {records.slice(0, 5).map((r) => (
                        <tr key={r.id}>
                          <td className="px-3 py-1.5 font-mono text-slate-400">{r.rowIndex}</td>
                          {sheetData.headers.map((h) => (
                            <td key={h} className="whitespace-nowrap px-3 py-1.5 font-mono text-[11px]">
                              {r.values[h]}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-500">
                    Showing first {Math.min(5, records.length)} of {records.length} record(s).
                  </span>
                  <Button variant="primary" size="sm" onClick={() => setStep('mapping')}>
                    Continue to Mapping
                  </Button>
                </div>
              </Card>
            )}
          </div>
        )}

        {/* Step 2: Column Mapping & Editable Validation Table */}
        {step === 'mapping' && (
          <div className="mt-5 space-y-4">
            <Card className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Column Mapping
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Match each dynamic template field to a spreadsheet column. Multiple fields may reuse the same column.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Label htmlFor="g-datefmt" className="shrink-0">Global Date Format</Label>
                  <div className="w-40 shrink-0">
                    <Select
                      id="g-datefmt"
                      className="h-8 text-xs"
                      value={globalDateFormat}
                      onChange={(e) => setGlobalDateFormat(e.target.value as DateFormat)}
                    >
                      <option value="original">Keep original</option>
                      <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                      <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                      <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                      <option value="DD MMM YYYY">DD MMM YYYY</option>
                      <option value="MMMM D, YYYY">MMMM D, YYYY</option>
                    </Select>
                  </div>
                </div>
              </div>

              {mappings.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500">
                  This template has no dynamic fields yet. Add fields in the visual editor first.
                </p>
              ) : (
                <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                  {mappings.map((m, idx) => (
                    <div
                      key={`${m.elementId}_${m.fieldKey}`}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 dark:border-slate-700 dark:bg-slate-900/50"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {m.elementName}
                          {m.required && <Badge variant="danger">Required</Badge>}
                        </div>
                        <div className="font-mono text-[10px] text-slate-500">{`{{${m.fieldKey}}}`}</div>
                      </div>
                      <div className="w-44 shrink-0">
                        <Select
                          aria-label={`Map column for ${m.elementName}`}
                          className="h-8 text-xs"
                          value={m.column}
                          onChange={(e) => {
                            const col = e.target.value;
                            setMappings((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, column: col } : item)),
                            );
                          }}
                        >
                          <option value="">— Unmapped —</option>
                          {(sheetData?.headers ?? []).map((h) => (
                            <option key={h} value={h}>{h}</option>
                          ))}
                        </Select>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* Validation Summary */}
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={errorCount > 0 ? 'danger' : 'success'}>
                {errorCount > 0 ? `${errorCount} blocking error(s)` : 'No required field errors'}
              </Badge>
              <Badge variant={warningCount > 0 ? 'warning' : 'default'}>
                {warningCount} warning(s)
              </Badge>
              <Badge variant="default">
                {activeRecords.length} included • {records.length - activeRecords.length} excluded
              </Badge>
              <Button
                variant="primary"
                size="sm"
                className="ml-auto"
                onClick={() => setStep(hasPhotoSlot ? 'photos' : 'export')}
              >
                {hasPhotoSlot ? 'Continue to Photos' : 'Continue to Preview'}
              </Button>
            </div>

            {validationIssues.length > 0 && (
              <Card className="max-h-40 overflow-y-auto p-3">
                <ul className="space-y-1 text-xs">
                  {validationIssues.slice(0, 30).map((issue, idx) => (
                    <li
                      key={idx}
                      className={
                        issue.severity === 'error'
                          ? 'flex items-center gap-1.5 text-rose-700 dark:text-rose-300'
                          : 'flex items-center gap-1.5 text-amber-800 dark:text-amber-300'
                      }
                    >
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      {issue.message}
                    </li>
                  ))}
                </ul>
              </Card>
            )}

            {/* Editable Records Table */}
            {sheetData && (
              <Card className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-900/60">
                    <tr>
                      <th className="px-3 py-2">Include</th>
                      <th className="px-3 py-2">Row</th>
                      {sheetData.headers.map((h) => (
                        <th key={h} className="whitespace-nowrap px-3 py-2">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {records.slice(0, 100).map((rec) => {
                      const rowHasError = validationIssues.some(
                        (i) => i.rowId === rec.id && i.severity === 'error',
                      );
                      return (
                        <tr
                          key={rec.id}
                          className={cn(
                            rec.excluded && 'opacity-45 line-through',
                            rowHasError && !rec.excluded && 'bg-rose-50/60 dark:bg-rose-950/20',
                          )}
                        >
                          <td className="px-3 py-1.5">
                            <input
                              type="checkbox"
                              checked={!rec.excluded}
                              onChange={() => toggleExclude(rec.id)}
                              aria-label={`Include row ${rec.rowIndex}`}
                            />
                          </td>
                          <td className="px-3 py-1.5 font-mono text-slate-500">{rec.rowIndex}</td>
                          {sheetData.headers.map((h) => (
                            <td key={h} className="px-1.5 py-1">
                              <input
                                type="text"
                                value={rec.values[h] ?? ''}
                                onChange={(e) => updateCell(rec.id, h, e.target.value)}
                                className="h-7 w-full min-w-[100px] rounded border border-transparent bg-transparent px-1.5 font-mono text-[11px] hover:border-slate-200 focus:border-brand-500 focus:bg-white focus:outline-none dark:hover:border-slate-700 dark:focus:bg-slate-900"
                              />
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {records.length > 100 && (
                  <p className="border-t border-slate-100 px-4 py-2 text-[11px] text-slate-500 dark:border-slate-800">
                    Editing view shows first 100 of {records.length} rows; all {activeRecords.length} active rows will be exported.
                  </p>
                )}
              </Card>
            )}
          </div>
        )}

        {/* Step 3: Photo Matching */}
        {step === 'photos' && (
          <div className="mt-5 space-y-4">
            <PhotoMatchingPanel
              headers={sheetData?.headers ?? []}
              records={records}
              photos={photos}
              matchState={photoMatchState}
              strategy={photoStrategy}
              matchColumn={photoColumn}
              limits={{
                maxPhotoSizeMb: limits.maxPhotoSizeMb,
                maxPhotoCount: limits.maxPhotoCount,
                maxDecompressedMb: limits.maxDecompressedMb,
              }}
              onChangeStrategy={setPhotoStrategy}
              onChangeMatchColumn={setPhotoColumn}
              onAddPhotos={(added) => setPhotos((prev) => [...prev, ...added])}
              onClearPhotos={() => {
                setPhotos([]);
                setManualOverrides({});
              }}
              onManualAssign={(rowId, photoId) =>
                setManualOverrides((prev) => ({ ...prev, [rowId]: photoId }))
              }
              onLoadDemoAvatars={async () => {
                const demoPhotos = await generateDemoAvatarPhotos();
                setPhotos(demoPhotos);
                setManualOverrides({});
                notify(`Loaded ${demoPhotos.length} fictional sample avatars.`, 'success');
              }}
            />
            <div className="flex justify-end">
              <Button variant="primary" size="sm" onClick={() => setStep('export')}>
                Continue to Preview &amp; Export
              </Button>
            </div>
          </div>
        )}

        {/* Step 4: Preview & Export */}
        {step === 'export' && (
          <div className="mt-5 grid gap-5 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <PreviewPanel
                template={template}
                records={records}
                mappings={mappings}
                globalDateFormat={globalDateFormat}
                photos={photos}
                photoAssignments={photoMatchState.assignments}
              />
            </div>

            <div className="space-y-4 lg:col-span-5">
              <Card className="space-y-4 p-4">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Export Options
                </h2>

                <div>
                  <Label htmlFor="exp-mode">Output Format</Label>
                  <Select
                    id="exp-mode"
                    className="mt-1 h-9 text-xs"
                    value={exportMode}
                    onChange={(e) => setExportMode(e.target.value as ExportMode)}
                  >
                    <option value="zip_png">ZIP of PNG images (Web Worker)</option>
                    <option value="zip_jpg">ZIP of JPG images (Web Worker)</option>
                    <option value="zip_pdf">ZIP of individual PDFs</option>
                    <option value="combined_pdf">Combined multi-page PDF</option>
                    <option value="print_sheet_pdf">Print sheet PDF (multiple cards per page)</option>
                    <option value="individual">Individual file downloads</option>
                  </Select>
                </div>

                {exportMode === 'individual' && (
                  <div>
                    <Label htmlFor="exp-ind-fmt">Individual Format</Label>
                    <Select
                      id="exp-ind-fmt"
                      className="mt-1 h-8 text-xs"
                      value={individualFormat}
                      onChange={(e) => setIndividualFormat(e.target.value as IndividualFormat)}
                    >
                      <option value="pdf">PDF</option>
                      <option value="png">PNG</option>
                      <option value="jpg">JPG</option>
                    </Select>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label htmlFor="exp-dpi">Resolution (DPI)</Label>
                    <Select
                      id="exp-dpi"
                      className="mt-1 h-8 text-xs"
                      value={String(dpi)}
                      onChange={(e) => setDpi(Number(e.target.value))}
                    >
                      <option value="150">150 DPI (Fast / screen)</option>
                      <option value="200">200 DPI (Standard)</option>
                      <option value="300">300 DPI (Print quality)</option>
                      <option value="450">450 DPI (High detail)</option>
                    </Select>
                  </div>
                  {(exportMode === 'zip_jpg' ||
                    (exportMode === 'individual' && individualFormat === 'jpg')) && (
                    <div>
                      <Label htmlFor="exp-q">JPG Quality ({Math.round(jpgQuality * 100)}%)</Label>
                      <input
                        id="exp-q"
                        type="range"
                        min={0.6}
                        max={1}
                        step={0.02}
                        value={jpgQuality}
                        onChange={(e) => setJpgQuality(Number(e.target.value))}
                        className="mt-2.5 w-full accent-brand-600"
                      />
                    </div>
                  )}
                  {(exportMode === 'combined_pdf' ||
                    exportMode === 'zip_pdf' ||
                    exportMode === 'print_sheet_pdf' ||
                    (exportMode === 'individual' && individualFormat === 'pdf')) && (
                    <div>
                      <Label htmlFor="exp-pdftext">PDF Text Rendering</Label>
                      <Select
                        id="exp-pdftext"
                        className="mt-1 h-8 text-xs"
                        value={pdfTextMode}
                        onChange={(e) => setPdfTextMode(e.target.value as 'auto' | 'raster')}
                      >
                        <option value="auto">Vector + Unicode fallback</option>
                        <option value="raster">High-res raster text</option>
                      </Select>
                    </div>
                  )}
                </div>

                {/* Filename pattern */}
                {exportMode !== 'combined_pdf' && exportMode !== 'print_sheet_pdf' && (
                  <div>
                    <Label htmlFor="exp-fn">Filename Pattern</Label>
                    <Input
                      id="exp-fn"
                      className="mt-1 h-8 font-mono text-xs"
                      value={filenamePattern}
                      onChange={(e) => setFilenamePattern(e.target.value)}
                      placeholder="{full_name}_{student_id}"
                    />
                    <p className="mt-1 truncate text-[10px] text-slate-500">
                      Example: <code className="font-mono">{sampleFilename}</code>
                    </p>
                  </div>
                )}

                {/* Print sheet configuration */}
                {exportMode === 'print_sheet_pdf' && (
                  <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/40">
                    <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      Print-Sheet Layout (Exact Physical Size)
                    </div>
                    <Select
                      className="h-8 text-xs"
                      value={printSheet.pagePreset}
                      onChange={(e) =>
                        setPrintSheet((p) => ({
                          ...p,
                          pagePreset: e.target.value as PrintSheetConfig['pagePreset'],
                        }))
                      }
                    >
                      {Object.entries(PRINT_SHEET_PRESETS).map(([k, v]) => (
                        <option key={k} value={k}>{v.label}</option>
                      ))}
                    </Select>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <Label>Margin (mm)</Label>
                        <Input
                          type="number"
                          min={0}
                          max={40}
                          className="mt-0.5 h-8 text-xs"
                          value={printSheet.marginMm}
                          onChange={(e) =>
                            setPrintSheet((p) => ({ ...p, marginMm: Math.max(0, Number(e.target.value) || 0) }))
                          }
                        />
                      </div>
                      <div>
                        <Label>Gap X (mm)</Label>
                        <Input
                          type="number"
                          min={0}
                          max={30}
                          className="mt-0.5 h-8 text-xs"
                          value={printSheet.gapXMmm}
                          onChange={(e) =>
                            setPrintSheet((p) => ({ ...p, gapXMmm: Math.max(0, Number(e.target.value) || 0) }))
                          }
                        />
                      </div>
                      <div>
                        <Label>Gap Y (mm)</Label>
                        <Input
                          type="number"
                          min={0}
                          max={30}
                          className="mt-0.5 h-8 text-xs"
                          value={printSheet.gapYMmm}
                          onChange={(e) =>
                            setPrintSheet((p) => ({ ...p, gapYMmm: Math.max(0, Number(e.target.value) || 0) }))
                          }
                        />
                      </div>
                    </div>
                    {template.pages.length > 1 && (
                      <Select
                        className="h-8 text-xs"
                        value={printSheet.frontBackMode}
                        onChange={(e) =>
                          setPrintSheet((p) => ({
                            ...p,
                            frontBackMode: e.target.value as PrintSheetConfig['frontBackMode'],
                          }))
                        }
                      >
                        <option value="duplex_sheets">Front &amp; mirrored Back sheets (duplex)</option>
                        <option value="interleaved">Front &amp; Back sheets (non-mirrored)</option>
                        <option value="front_only">Front side only</option>
                        <option value="back_only">Back side only</option>
                      </Select>
                    )}
                    <div className="flex items-center justify-between text-xs">
                      <span>Show cut marks</span>
                      <Toggle
                        checked={printSheet.cutMarks}
                        onChange={(v) => setPrintSheet((p) => ({ ...p, cutMarks: v }))}
                        label="Show cut marks"
                      />
                    </div>
                    {printSheetPreview && (
                      <p
                        className={cn(
                          'text-[11px] font-medium',
                          printSheetPreview.perSheet > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600',
                        )}
                      >
                        {printSheetPreview.perSheet > 0
                          ? `Fits ${printSheetPreview.cols} × ${printSheetPreview.rows} = ${printSheetPreview.perSheet} item(s) per sheet at 100% scale.`
                          : 'Document is larger than the printable area. Cards will not be silently scaled.'}
                      </p>
                    )}
                  </div>
                )}

                {/* Batch Split Option */}
                {(exportMode === 'zip_png' || exportMode === 'zip_jpg' || exportMode === 'zip_pdf' || exportMode === 'combined_pdf') && (
                  <div>
                    <Label htmlFor="exp-split">Split Batch (optional, for low-memory devices)</Label>
                    <Select
                      id="exp-split"
                      className="mt-1 h-8 text-xs"
                      value={String(splitSize)}
                      onChange={(e) => setSplitSize(Number(e.target.value))}
                    >
                      <option value="0">Single archive / file</option>
                      <option value="50">Split every 50 records</option>
                      <option value="100">Split every 100 records</option>
                      <option value="250">Split every 250 records</option>
                    </Select>
                  </div>
                )}

                {template.pages.length > 1 && exportMode !== 'print_sheet_pdf' && (
                  <div className="flex items-center justify-between">
                    <Label>Include all pages / sides ({template.pages.map((p) => p.label).join(', ')})</Label>
                    <Toggle
                      checked={includeAllPages}
                      onChange={setIncludeAllPages}
                      label="Include all pages"
                    />
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <Label>Include failed-record CSV report</Label>
                  <Toggle
                    checked={includeFailedReport}
                    onChange={setIncludeFailedReport}
                    label="Include failed record report"
                  />
                </div>

                {errorCount > 0 && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      {errorCount} row validation issue(s) exist. You can fix or exclude them in Step 2, or generate anyway.
                    </span>
                  </div>
                )}

                <Button
                  variant="primary"
                  size="lg"
                  className="w-full"
                  disabled={activeRecords.length === 0 || isGenerating}
                  onClick={() => void runGeneration()}
                  data-testid="start-generate-btn"
                >
                  <Play className="h-4 w-4" />
                  Generate {activeRecords.length} Document{activeRecords.length === 1 ? '' : 's'} Locally
                </Button>
                <p className="text-center text-[10px] text-slate-500 dark:text-slate-400">
                  Keep this tab open until generation completes. Processing runs on your device.
                </p>
              </Card>
            </div>
          </div>
        )}
      </main>

      {/* Progress / Completion Modal */}
      <Modal
        open={genModalOpen}
        onClose={() => {
          if (!isGenerating) setGenModalOpen(false);
        }}
        title={
          progress.phase === 'done'
            ? 'Generation Complete'
            : progress.phase === 'cancelled'
              ? 'Generation Cancelled'
              : progress.phase === 'error'
                ? 'Generation Error'
                : 'Generating Documents Locally…'
        }
        maxWidth="max-w-lg"
        footer={
          isGenerating ? (
            <Button
              variant="danger"
              size="sm"
              onClick={() => abortRef.current?.abort()}
            >
              Cancel
            </Button>
          ) : (
            <div className="flex w-full items-center justify-between">
              <div>
                {progress.failedRecords.length > 0 && (
                  <Button variant="outline" size="sm" onClick={handleRetryFailed}>
                    <RotateCcw className="h-3.5 w-3.5" />
                    Retry Failed ({progress.failedRecords.length})
                  </Button>
                )}
              </div>
              <Button variant="primary" size="sm" onClick={() => setGenModalOpen(false)}>
                Done
              </Button>
            </div>
          )
        }
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-200">
              {progress.currentLabel || 'Working…'}
            </span>
            <span className="font-mono text-slate-500">
              {progress.current} / {progress.total}
            </span>
          </div>
          <ProgressBar value={progress.current} max={Math.max(1, progress.total)} />
          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded-lg bg-emerald-50 p-2 dark:bg-emerald-950/40">
              <div className="font-mono text-base font-semibold text-emerald-700 dark:text-emerald-300">
                {progress.completed}
              </div>
              <div className="text-[10px] text-emerald-800/80 dark:text-emerald-300/80">Completed</div>
            </div>
            <div className="rounded-lg bg-rose-50 p-2 dark:bg-rose-950/40">
              <div className="font-mono text-base font-semibold text-rose-700 dark:text-rose-300">
                {progress.failed}
              </div>
              <div className="text-[10px] text-rose-800/80 dark:text-rose-300/80">Failed</div>
            </div>
            <div className="rounded-lg bg-slate-100 p-2 dark:bg-slate-800">
              <div className="font-mono text-base font-semibold text-slate-700 dark:text-slate-200">
                {progress.total}
              </div>
              <div className="text-[10px] text-slate-500">Total</div>
            </div>
          </div>

          {usedWorker && progress.phase === 'done' && (
            <p className="text-center text-[11px] text-slate-500">
              Rendered off the main thread using Web Worker + OffscreenCanvas.
            </p>
          )}

          {progress.phase === 'error' && progress.message && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
              {progress.message}
            </div>
          )}

          {outputs.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Ready to Download ({outputs.length} file{outputs.length === 1 ? '' : 's'})
              </div>
              <div className="max-h-48 space-y-1.5 overflow-y-auto">
                {outputs.map((out, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700"
                  >
                    <span className="flex min-w-0 items-center gap-2 truncate font-mono">
                      {out.filename.endsWith('.zip') ? (
                        <FolderArchive className="h-4 w-4 shrink-0 text-brand-600" />
                      ) : (
                        <ImageIcon className="h-4 w-4 shrink-0 text-slate-500" />
                      )}
                      <span className="truncate">{out.filename}</span>
                    </span>
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => triggerBlobDownload(out.blob, out.filename)}
                      data-testid={`download-output-${i}`}
                    >
                      <Download className="h-3 w-3" />
                      Download
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
