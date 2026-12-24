import { useMemo, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FolderArchive,
  ImagePlus,
  Sparkles,
  Trash2,
  UserCircle2,
} from 'lucide-react';
import type {
  PhotoAsset,
  PhotoMatchState,
  PhotoMatchStrategy,
  SpreadsheetRecord,
} from '../../types/spreadsheet';
import { useBlobUrl } from '../../hooks/useObjectUrl';
import { stripExtension } from '../../lib/photos/match';
import { importPhotosFromZip } from '../../lib/photos/zipImport';
import { createId } from '../../lib/templates/defaults';
import { validateImageFile } from '../../lib/validation/files';
import { Badge, Button, Card, Label, Select } from '../ui';
import { useToast } from '../../app/ToastContext';

function MiniPhotoThumb({ blob, alt }: { blob?: Blob | null; alt: string }) {
  const url = useBlobUrl(blob);
  if (!url) {
    return (
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-400 dark:bg-slate-800">
        <UserCircle2 className="h-5 w-5" />
      </div>
    );
  }
  return (
    <img
      src={url}
      alt={alt}
      className="h-9 w-9 shrink-0 rounded-lg object-cover ring-1 ring-slate-200 dark:ring-slate-700"
    />
  );
}

export function PhotoMatchingPanel({
  headers,
  records,
  photos,
  matchState,
  strategy,
  matchColumn,
  limits,
  onChangeStrategy,
  onChangeMatchColumn,
  onAddPhotos,
  onClearPhotos,
  onManualAssign,
  onLoadDemoAvatars,
}: {
  headers: string[];
  records: SpreadsheetRecord[];
  photos: PhotoAsset[];
  matchState: PhotoMatchState;
  strategy: PhotoMatchStrategy;
  matchColumn: string;
  limits: { maxPhotoSizeMb: number; maxPhotoCount: number; maxDecompressedMb: number };
  onChangeStrategy: (s: PhotoMatchStrategy) => void;
  onChangeMatchColumn: (col: string) => void;
  onAddPhotos: (next: PhotoAsset[]) => void;
  onClearPhotos: () => void;
  onManualAssign: (rowId: string, photoId: string) => void;
  onLoadDemoAvatars?: () => Promise<void>;
}) {
  const { notify } = useToast();
  const [importing, setImporting] = useState(false);
  const [skippedNotes, setSkippedNotes] = useState<Array<{ name: string; reason: string }>>([]);
  const [filter, setFilter] = useState<'all' | 'missing' | 'matched'>('all');

  const photoMap = useMemo(() => new Map(photos.map((p) => [p.id, p])), [photos]);
  const activeRecords = useMemo(() => records.filter((r) => !r.excluded), [records]);

  const displayedRecords = useMemo(() => {
    if (filter === 'missing') {
      return activeRecords.filter((r) => !matchState.assignments[r.id]);
    }
    if (filter === 'matched') {
      return activeRecords.filter((r) => Boolean(matchState.assignments[r.id]));
    }
    return activeRecords;
  }, [activeRecords, matchState.assignments, filter]);

  const handleUploadImages = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    const accepted: PhotoAsset[] = [];
    const rejected: Array<{ name: string; reason: string }> = [];

    for (const file of files) {
      if (photos.length + accepted.length >= limits.maxPhotoCount) {
        rejected.push({ name: file.name, reason: `Limit reached (${limits.maxPhotoCount} photos).` });
        continue;
      }
      const check = validateImageFile(file, limits.maxPhotoSizeMb);
      if (!check.ok) {
        rejected.push({ name: file.name, reason: check.error });
        continue;
      }
      accepted.push({
        id: createId('photo'),
        fileName: file.name,
        baseName: stripExtension(file.name),
        mimeType: file.type || 'image/jpeg',
        size: file.size,
        blob: file,
      });
    }

    if (accepted.length > 0) {
      onAddPhotos(accepted);
      notify(`Added ${accepted.length} photo(s) locally.`, 'success');
    }
    setSkippedNotes(rejected);
  };

  const handleUploadZip = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImporting(true);
    setSkippedNotes([]);
    try {
      const result = await importPhotosFromZip(file, limits);
      if (result.photos.length > 0) {
        onAddPhotos(result.photos);
        notify(`Extracted ${result.photos.length} photo(s) from ZIP.`, 'success');
      } else {
        notify('No valid images found in that ZIP archive.', 'warning');
      }
      setSkippedNotes(result.skipped);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to extract photo ZIP.', 'error');
    } finally {
      setImporting(false);
    }
  };

  const matchedCount = Object.keys(matchState.assignments).length;
  const missingCount = matchState.missingPhotoRowIds.length;

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Recipient Photo Matching
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Upload multiple images or a ZIP file. Photos stay strictly in browser memory.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="cursor-pointer">
              <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                <ImagePlus className="h-3.5 w-3.5" />
                Upload Photos
              </span>
              <input
                type="file"
                multiple
                accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={handleUploadImages}
                data-testid="photo-files-input"
              />
            </label>
            <label className="cursor-pointer">
              <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                <FolderArchive className="h-3.5 w-3.5" />
                {importing ? 'Extracting…' : 'Upload Photo ZIP'}
              </span>
              <input
                type="file"
                accept=".zip,application/zip"
                className="sr-only"
                onChange={(e) => void handleUploadZip(e)}
                disabled={importing}
                data-testid="photo-zip-input"
              />
            </label>
            {onLoadDemoAvatars && (
              <Button variant="outline" size="sm" onClick={() => void onLoadDemoAvatars()}>
                <Sparkles className="h-3.5 w-3.5 text-brand-600" />
                Load Demo Avatars
              </Button>
            )}
            {photos.length > 0 && (
              <Button variant="ghost" size="sm" onClick={onClearPhotos} className="text-rose-600">
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </Button>
            )}
          </div>
        </div>

        {/* Strategy Controls */}
        <div className="mt-4 grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 dark:border-slate-800">
          <div>
            <Label htmlFor="pm-strategy">Match Using</Label>
            <Select
              id="pm-strategy"
              className="mt-1 h-8 text-xs"
              value={strategy}
              onChange={(e) => onChangeStrategy(e.target.value as PhotoMatchStrategy)}
            >
              <option value="id_column">Filename without extension vs ID column (e.g. 001.jpg → 001)</option>
              <option value="filename">Exact filename in spreadsheet column (e.g. 001.jpg)</option>
              <option value="column">Selected spreadsheet column</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="pm-col">Spreadsheet Column</Label>
            <Select
              id="pm-col"
              className="mt-1 h-8 text-xs"
              value={matchColumn}
              onChange={(e) => onChangeMatchColumn(e.target.value)}
            >
              <option value="">— Select column —</option>
              {headers.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </Select>
          </div>
        </div>

        {/* Summary Stats */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Badge variant="success">
            <CheckCircle2 className="h-3 w-3" /> {matchedCount} matched
          </Badge>
          <Badge variant={missingCount > 0 ? 'warning' : 'default'}>
            {missingCount} missing
          </Badge>
          <Badge variant={matchState.duplicateFileNames.length > 0 ? 'danger' : 'default'}>
            {matchState.duplicateFileNames.length} duplicate filenames
          </Badge>
          <Badge variant="default">{matchState.unmatchedPhotoIds.length} unmatched photos</Badge>
          <div className="ml-auto flex gap-1">
            {(['all', 'missing', 'matched'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`rounded-md px-2 py-1 text-[11px] font-medium capitalize ${
                  filter === f
                    ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300'
                    : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        {matchState.duplicateFileNames.length > 0 && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Duplicate photo base names detected: {matchState.duplicateFileNames.join(', ')}. Review assignments below.
            </span>
          </div>
        )}

        {skippedNotes.length > 0 && (
          <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
            <div className="font-semibold">Skipped {skippedNotes.length} file(s):</div>
            <ul className="mt-1 list-disc pl-4">
              {skippedNotes.slice(0, 6).map((s, i) => (
                <li key={i}>
                  {s.name}: {s.reason}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      {/* Recipient Matching Table */}
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[540px] text-left text-xs">
          <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-900/60">
            <tr>
              <th className="px-4 py-2.5">Row</th>
              <th className="px-4 py-2.5">Recipient / Match Key</th>
              <th className="px-4 py-2.5">Thumbnail</th>
              <th className="px-4 py-2.5">Assigned Photo</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {displayedRecords.slice(0, 120).map((rec) => {
              const assignedId = matchState.assignments[rec.id] ?? '';
              const photo = assignedId ? photoMap.get(assignedId) : undefined;
              const matchVal = matchColumn ? rec.values[matchColumn] ?? '' : '';
              const displayName =
                rec.values.full_name || rec.values.Full_Name || rec.values.name || rec.values[headers[0]] || `Row ${rec.rowIndex}`;
              return (
                <tr key={rec.id}>
                  <td className="px-4 py-2 font-mono text-slate-500">{rec.rowIndex}</td>
                  <td className="px-4 py-2">
                    <div className="font-medium text-slate-900 dark:text-slate-100">{displayName}</div>
                    <div className="font-mono text-[10px] text-slate-500">
                      {matchColumn ? `${matchColumn}: ${matchVal || '(empty)'}` : 'No match column selected'}
                    </div>
                  </td>
                  <td className="px-4 py-2">
                    <MiniPhotoThumb blob={photo?.blob} alt={displayName} />
                  </td>
                  <td className="px-4 py-2">
                    <Select
                      aria-label={`Assign photo for ${displayName}`}
                      className="h-8 max-w-[240px] text-xs"
                      value={assignedId}
                      onChange={(e) => onManualAssign(rec.id, e.target.value)}
                    >
                      <option value="">— No photo —</option>
                      {photos.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.fileName}
                          {p.duplicate ? ' (dup)' : ''}
                        </option>
                      ))}
                    </Select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {displayedRecords.length > 120 && (
          <div className="border-t border-slate-100 px-4 py-2 text-[11px] text-slate-500 dark:border-slate-800">
            Showing first 120 of {displayedRecords.length} records. Use filter buttons above to locate missing photos.
          </div>
        )}
      </Card>
    </div>
  );
}
