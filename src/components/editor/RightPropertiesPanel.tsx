import type { ChangeEvent } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  Copy,
  Eye,
  EyeOff,
  Lock,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import type {
  BackgroundFit,
  DateFormat,
  FontWeight,
  OverflowMode,
  QRMode,
  TemplateElement,
  TemplatePage,
} from '../../types/template';
import { AVAILABLE_FONTS } from '../../lib/templates/presets';
import { sanitizeFieldKey } from '../../lib/templates/schema';
import { inspectQrWarnings, resolveQrContent } from '../../lib/qr/generate';
import { Input, Label, Select, Toggle, Button } from '../ui';

export function RightPropertiesPanel({
  page,
  selectedElement,
  onUpdateElement,
  onReorderElement,
  onDuplicateElement,
  onDeleteElement,
  onUpdateBackground,
  onReplaceBackgroundFile,
  onUpdatePageLabel,
}: {
  page: TemplatePage;
  selectedElement: TemplateElement | null;
  onUpdateElement: (id: string, patch: Partial<TemplateElement> | ((el: TemplateElement) => TemplateElement)) => void;
  onReorderElement: (id: string, action: 'front' | 'back' | 'forward' | 'backward') => void;
  onDuplicateElement: (id: string) => void;
  onDeleteElement: (id: string) => void;
  onUpdateBackground: (patch: Partial<TemplatePage['background']>) => void;
  onReplaceBackgroundFile: (file: File) => void;
  onUpdatePageLabel: (label: string) => void;
}) {
  const handleBgUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) onReplaceBackgroundFile(file);
  };

  if (!selectedElement) {
    return (
      <div className="space-y-4 p-4">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Page Properties
          </h3>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Select an element on the canvas to edit its field, font, position, or QR options.
          </p>
        </div>

        <div>
          <Label htmlFor="pg-label">Page / Side Label</Label>
          <Input
            id="pg-label"
            className="mt-1 h-8 text-xs"
            value={page.label}
            onChange={(e) => onUpdatePageLabel(e.target.value)}
          />
        </div>

        <div>
          <Label htmlFor="pg-color">Background Color</Label>
          <div className="mt-1 flex items-center gap-2">
            <input
              id="pg-color"
              type="color"
              value={page.background.color || '#ffffff'}
              onChange={(e) => onUpdateBackground({ color: e.target.value })}
              className="h-8 w-10 cursor-pointer rounded border border-slate-200 bg-transparent p-0.5 dark:border-slate-700"
            />
            <Input
              className="h-8 font-mono text-xs"
              value={page.background.color || '#ffffff'}
              onChange={(e) => onUpdateBackground({ color: e.target.value })}
            />
          </div>
        </div>

        <div>
          <Label htmlFor="pg-fit">Background Fit</Label>
          <Select
            id="pg-fit"
            className="mt-1 h-8 text-xs"
            value={page.background.placement.fit}
            onChange={(e) =>
              onUpdateBackground({
                placement: {
                  ...page.background.placement,
                  fit: e.target.value as BackgroundFit,
                },
              })
            }
          >
            <option value="fit">Fit (preserve aspect ratio)</option>
            <option value="fill">Fill (cover page)</option>
            <option value="manual">Manual position &amp; scale</option>
          </Select>
        </div>

        {page.background.placement.fit === 'manual' && (
          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label htmlFor="bg-mx">X</Label>
              <Input
                id="bg-mx"
                type="number"
                className="mt-1 h-8 text-xs"
                value={page.background.placement.x}
                onChange={(e) =>
                  onUpdateBackground({
                    placement: { ...page.background.placement, x: Number(e.target.value) || 0 },
                  })
                }
              />
            </div>
            <div>
              <Label htmlFor="bg-my">Y</Label>
              <Input
                id="bg-my"
                type="number"
                className="mt-1 h-8 text-xs"
                value={page.background.placement.y}
                onChange={(e) =>
                  onUpdateBackground({
                    placement: { ...page.background.placement, y: Number(e.target.value) || 0 },
                  })
                }
              />
            </div>
            <div>
              <Label htmlFor="bg-ms">Scale</Label>
              <Input
                id="bg-ms"
                type="number"
                step="0.05"
                min="0.1"
                max="10"
                className="mt-1 h-8 text-xs"
                value={page.background.placement.scale}
                onChange={(e) =>
                  onUpdateBackground({
                    placement: {
                      ...page.background.placement,
                      scale: Math.max(0.1, Number(e.target.value) || 1),
                    },
                  })
                }
              />
            </div>
          </div>
        )}

        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:border-brand-400 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
          <Upload className="h-3.5 w-3.5" />
          Replace background (PNG/JPG/PDF)
          <input
            type="file"
            accept=".png,.jpg,.jpeg,.pdf"
            className="sr-only"
            onChange={handleBgUpload}
          />
        </label>
      </div>
    );
  }

  const el = selectedElement;
  const updateStyle = (patch: Partial<TemplateElement['style']>) => {
    onUpdateElement(el.id, (prev) => ({
      ...prev,
      style: { ...prev.style, ...patch },
    }));
  };

  const qrWarnings =
    el.type === 'qrcode'
      ? inspectQrWarnings(el, resolveQrContent(el, {}) || el.sampleValue || 'SAMPLE')
      : [];

  return (
    <div className="space-y-4 p-4">
      {/* Header actions */}
      <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-800">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {el.type === 'qrcode' ? 'QR Code' : el.type}
        </span>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="xs"
            className="h-7 w-7 p-0"
            title={el.visible ? 'Hide element' : 'Show element'}
            aria-label={el.visible ? 'Hide element' : 'Show element'}
            onClick={() => onUpdateElement(el.id, { visible: !el.visible })}
          >
            {el.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
          </Button>
          <Button
            variant="ghost"
            size="xs"
            className="h-7 w-7 p-0"
            title={el.locked ? 'Unlock element' : 'Lock element'}
            aria-label={el.locked ? 'Unlock element' : 'Lock element'}
            onClick={() => onUpdateElement(el.id, { locked: !el.locked })}
          >
            {el.locked ? <Lock className="h-3.5 w-3.5 text-amber-600" /> : <Unlock className="h-3.5 w-3.5" />}
          </Button>
          <Button
            variant="ghost"
            size="xs"
            className="h-7 w-7 p-0"
            title="Duplicate"
            aria-label="Duplicate element"
            onClick={() => onDuplicateElement(el.id)}
          >
            <Copy className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="xs"
            className="h-7 w-7 p-0 text-rose-600 hover:bg-rose-50 dark:text-rose-400"
            title="Delete"
            aria-label="Delete element"
            onClick={() => onDeleteElement(el.id)}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Identity & Data Binding */}
      <div className="space-y-2.5">
        <div>
          <Label htmlFor="prop-name">Field Name</Label>
          <Input
            id="prop-name"
            className="mt-1 h-8 text-xs"
            value={el.name}
            onChange={(e) => onUpdateElement(el.id, { name: e.target.value })}
          />
        </div>

        {(el.type === 'text' || el.type === 'qrcode') && (
          <div>
            <Label htmlFor="prop-mode">Mode</Label>
            <Select
              id="prop-mode"
              className="mt-1 h-8 text-xs"
              value={el.mode}
              onChange={(e) =>
                onUpdateElement(el.id, {
                  mode: e.target.value as 'static' | 'dynamic',
                  fieldKey:
                    e.target.value === 'dynamic'
                      ? el.fieldKey || sanitizeFieldKey(el.name)
                      : el.fieldKey,
                })
              }
            >
              <option value="dynamic">Dynamic (from spreadsheet)</option>
              <option value="static">Static (same on all documents)</option>
            </Select>
          </div>
        )}

        {el.mode === 'dynamic' && el.type !== 'shape' && (
          <>
            {!(el.type === 'qrcode' && el.qrMode === 'template') &&
              !(el.type === 'qrcode' && (el.qrMode === 'url' || el.qrMode === 'text')) && (
                <div>
                  <Label htmlFor="prop-key">Unique Field Key</Label>
                  <Input
                    id="prop-key"
                    className="mt-1 h-8 font-mono text-xs"
                    value={el.fieldKey ?? ''}
                    onChange={(e) => onUpdateElement(el.id, { fieldKey: e.target.value })}
                    onBlur={() =>
                      onUpdateElement(el.id, {
                        fieldKey: sanitizeFieldKey(el.fieldKey || el.name),
                      })
                    }
                  />
                </div>
              )}

            <div>
              <Label htmlFor="prop-sample">Sample Value (editor preview)</Label>
              <Input
                id="prop-sample"
                className="mt-1 h-8 text-xs"
                value={el.sampleValue ?? ''}
                onChange={(e) => onUpdateElement(el.id, { sampleValue: e.target.value })}
              />
            </div>

            <div>
              <Label htmlFor="prop-default">Default Value (if cell empty)</Label>
              <Input
                id="prop-default"
                className="mt-1 h-8 text-xs"
                value={el.defaultValue ?? ''}
                onChange={(e) => onUpdateElement(el.id, { defaultValue: e.target.value })}
              />
            </div>

            <div className="flex items-center justify-between">
              <Label>Required Field</Label>
              <Toggle
                checked={el.required}
                onChange={(v) => onUpdateElement(el.id, { required: v })}
                label="Required field"
              />
            </div>
          </>
        )}

        {el.mode === 'static' && el.type === 'text' && (
          <div>
            <Label htmlFor="prop-static">Text Content</Label>
            <textarea
              id="prop-static"
              rows={3}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              value={el.staticValue ?? ''}
              onChange={(e) => onUpdateElement(el.id, { staticValue: e.target.value })}
            />
          </div>
        )}
      </div>

      {/* Position & Transform */}
      <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Position &amp; Size (canonical px)
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label htmlFor="prop-x">X</Label>
            <Input
              id="prop-x"
              type="number"
              className="mt-0.5 h-8 text-xs"
              value={Math.round(el.x * 10) / 10}
              onChange={(e) => onUpdateElement(el.id, { x: Number(e.target.value) || 0 })}
            />
          </div>
          <div>
            <Label htmlFor="prop-y">Y</Label>
            <Input
              id="prop-y"
              type="number"
              className="mt-0.5 h-8 text-xs"
              value={Math.round(el.y * 10) / 10}
              onChange={(e) => onUpdateElement(el.id, { y: Number(e.target.value) || 0 })}
            />
          </div>
          <div>
            <Label htmlFor="prop-w">Width</Label>
            <Input
              id="prop-w"
              type="number"
              min={4}
              className="mt-0.5 h-8 text-xs"
              value={Math.round(el.width * 10) / 10}
              onChange={(e) =>
                onUpdateElement(el.id, { width: Math.max(4, Number(e.target.value) || 4) })
              }
            />
          </div>
          <div>
            <Label htmlFor="prop-h">Height</Label>
            <Input
              id="prop-h"
              type="number"
              min={2}
              className="mt-0.5 h-8 text-xs"
              value={Math.round(el.height * 10) / 10}
              onChange={(e) =>
                onUpdateElement(el.id, { height: Math.max(2, Number(e.target.value) || 2) })
              }
            />
          </div>
          <div>
            <Label htmlFor="prop-rot">Rotation (°)</Label>
            <Input
              id="prop-rot"
              type="number"
              min={-360}
              max={360}
              className="mt-0.5 h-8 text-xs"
              value={Math.round(el.rotation * 10) / 10}
              onChange={(e) => onUpdateElement(el.id, { rotation: Number(e.target.value) || 0 })}
            />
          </div>
          <div>
            <Label htmlFor="prop-op">Opacity ({Math.round((el.style.opacity ?? 1) * 100)}%)</Label>
            <input
              id="prop-op"
              type="range"
              min={0.05}
              max={1}
              step={0.05}
              value={el.style.opacity ?? 1}
              onChange={(e) => updateStyle({ opacity: Number(e.target.value) })}
              className="mt-2 w-full accent-brand-600"
            />
          </div>
        </div>
      </div>

      {/* Typography Controls */}
      {el.type === 'text' && (
        <div className="space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Typography
          </div>
          <div>
            <Label htmlFor="prop-font">Font Family</Label>
            <Select
              id="prop-font"
              className="mt-1 h-8 text-xs"
              value={el.style.fontFamily ?? 'Inter Variable'}
              onChange={(e) => updateStyle({ fontFamily: e.target.value })}
            >
              {AVAILABLE_FONTS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="prop-fsize">Size (pt)</Label>
              <Input
                id="prop-fsize"
                type="number"
                min={4}
                max={200}
                step={0.5}
                className="mt-0.5 h-8 text-xs"
                value={el.style.fontSizePt ?? 14}
                onChange={(e) =>
                  updateStyle({ fontSizePt: Math.max(4, Math.min(200, Number(e.target.value) || 12)) })
                }
              />
            </div>
            <div>
              <Label htmlFor="prop-fweight">Weight</Label>
              <Select
                id="prop-fweight"
                className="mt-0.5 h-8 text-xs"
                value={el.style.fontWeight ?? '400'}
                onChange={(e) => updateStyle({ fontWeight: e.target.value as FontWeight })}
              >
                <option value="400">Regular (400)</option>
                <option value="500">Medium (500)</option>
                <option value="600">Semibold (600)</option>
                <option value="700">Bold (700)</option>
                <option value="800">Extrabold (800)</option>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="prop-tcolor">Text Color</Label>
              <div className="mt-0.5 flex items-center gap-1.5">
                <input
                  id="prop-tcolor"
                  type="color"
                  value={el.style.color ?? '#0f172a'}
                  onChange={(e) => updateStyle({ color: e.target.value })}
                  className="h-8 w-9 shrink-0 cursor-pointer rounded border border-slate-200 p-0.5 dark:border-slate-700"
                />
                <Input
                  className="h-8 font-mono text-[11px]"
                  value={el.style.color ?? '#0f172a'}
                  onChange={(e) => updateStyle({ color: e.target.value })}
                />
              </div>
            </div>
            <div>
              <Label htmlFor="prop-align">Text Align</Label>
              <Select
                id="prop-align"
                className="mt-0.5 h-8 text-xs"
                value={el.style.textAlign ?? 'left'}
                onChange={(e) =>
                  updateStyle({ textAlign: e.target.value as 'left' | 'center' | 'right' })
                }
              >
                <option value="left">Left</option>
                <option value="center">Center</option>
                <option value="right">Right</option>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="prop-valign">Vertical Align</Label>
              <Select
                id="prop-valign"
                className="mt-0.5 h-8 text-xs"
                value={el.style.verticalAlign ?? 'top'}
                onChange={(e) =>
                  updateStyle({ verticalAlign: e.target.value as 'top' | 'middle' | 'bottom' })
                }
              >
                <option value="top">Top</option>
                <option value="middle">Middle</option>
                <option value="bottom">Bottom</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="prop-lh">Line Spacing</Label>
              <Input
                id="prop-lh"
                type="number"
                step={0.05}
                min={0.8}
                max={3}
                className="mt-0.5 h-8 text-xs"
                value={el.style.lineHeight ?? 1.2}
                onChange={(e) =>
                  updateStyle({ lineHeight: Math.max(0.8, Math.min(3, Number(e.target.value) || 1.2)) })
                }
              />
            </div>
          </div>

          <div className="flex items-center justify-between">
            <Label>Text Wrapping</Label>
            <Toggle
              checked={el.style.wordWrap !== false}
              onChange={(v) => updateStyle({ wordWrap: v })}
              label="Text wrapping"
            />
          </div>

          <div>
            <Label htmlFor="prop-overflow">Overflow Behavior</Label>
            <Select
              id="prop-overflow"
              className="mt-0.5 h-8 text-xs"
              value={el.style.overflow ?? 'shrink'}
              onChange={(e) => updateStyle({ overflow: e.target.value as OverflowMode })}
            >
              <option value="shrink">Shrink font to fit</option>
              <option value="wrap">Wrap text</option>
              <option value="truncate">Truncate with ellipsis</option>
              <option value="warn">Show warning only</option>
            </Select>
          </div>

          {el.mode === 'dynamic' && (
            <div>
              <Label htmlFor="prop-datefmt">Date Format (if date field)</Label>
              <Select
                id="prop-datefmt"
                className="mt-0.5 h-8 text-xs"
                value={el.dateFormat ?? 'original'}
                onChange={(e) => onUpdateElement(el.id, { dateFormat: e.target.value as DateFormat })}
              >
                <option value="original">Keep original text</option>
                <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                <option value="DD MMM YYYY">DD MMM YYYY</option>
                <option value="MMMM D, YYYY">MMMM D, YYYY</option>
              </Select>
            </div>
          )}
        </div>
      )}

      {/* Image / Photo Controls */}
      {el.type === 'image' && (
        <div className="space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Image Style
          </div>
          <div>
            <Label htmlFor="prop-imgfit">Image Fit</Label>
            <Select
              id="prop-imgfit"
              className="mt-0.5 h-8 text-xs"
              value={el.style.imageFit ?? (el.mode === 'dynamic' ? 'cover' : 'contain')}
              onChange={(e) => updateStyle({ imageFit: e.target.value as 'contain' | 'cover' })}
            >
              <option value="cover">Cover (crop to fill frame)</option>
              <option value="contain">Contain (show full image)</option>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="prop-radius">Corner Radius</Label>
              <Input
                id="prop-radius"
                type="number"
                min={0}
                max={300}
                className="mt-0.5 h-8 text-xs"
                value={el.style.cornerRadius ?? 0}
                onChange={(e) => updateStyle({ cornerRadius: Math.max(0, Number(e.target.value) || 0) })}
              />
            </div>
            <div>
              <Label htmlFor="prop-sw">Border Width</Label>
              <Input
                id="prop-sw"
                type="number"
                min={0}
                max={20}
                step={0.5}
                className="mt-0.5 h-8 text-xs"
                value={el.style.strokeWidth ?? 0}
                onChange={(e) => updateStyle({ strokeWidth: Math.max(0, Number(e.target.value) || 0) })}
              />
            </div>
          </div>
          <div>
            <Label htmlFor="prop-stroke">Border Color</Label>
            <div className="mt-0.5 flex items-center gap-1.5">
              <input
                id="prop-stroke"
                type="color"
                value={el.style.stroke ?? '#cbd5e1'}
                onChange={(e) => updateStyle({ stroke: e.target.value })}
                className="h-8 w-9 cursor-pointer rounded border border-slate-200 p-0.5 dark:border-slate-700"
              />
              <Input
                className="h-8 font-mono text-xs"
                value={el.style.stroke ?? '#cbd5e1'}
                onChange={(e) => updateStyle({ stroke: e.target.value })}
              />
            </div>
          </div>
        </div>
      )}

      {/* QR Code Controls */}
      {el.type === 'qrcode' && (
        <div className="space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            QR Code Settings
          </div>
          <div>
            <Label htmlFor="prop-qrmode">Content Source</Label>
            <Select
              id="prop-qrmode"
              className="mt-0.5 h-8 text-xs"
              value={el.qrMode ?? 'field'}
              onChange={(e) => onUpdateElement(el.id, { qrMode: e.target.value as QRMode })}
            >
              <option value="field">Dynamic recipient field</option>
              <option value="template">Combined pattern (e.g. {'{{id}}'})</option>
              <option value="url">Fixed URL</option>
              <option value="text">Fixed text</option>
            </Select>
          </div>
          {(el.qrMode === 'template' || el.qrMode === 'url' || el.qrMode === 'text') && (
            <div>
              <Label htmlFor="prop-qrtpl">
                {el.qrMode === 'template' ? 'Pattern (use {{field_key}})' : 'Value'}
              </Label>
              <Input
                id="prop-qrtpl"
                className="mt-0.5 h-8 font-mono text-xs"
                value={el.qrMode === 'template' ? el.qrTemplate ?? '' : el.staticValue ?? ''}
                placeholder={
                  el.qrMode === 'template'
                    ? 'ID:{{student_id}}|{{full_name}}'
                    : 'https://example.org'
                }
                onChange={(e) =>
                  el.qrMode === 'template'
                    ? onUpdateElement(el.id, { qrTemplate: e.target.value })
                    : onUpdateElement(el.id, { staticValue: e.target.value })
                }
              />
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="prop-qrfg">Foreground</Label>
              <div className="mt-0.5 flex items-center gap-1">
                <input
                  id="prop-qrfg"
                  type="color"
                  value={el.style.qrForeground ?? '#0f172a'}
                  onChange={(e) => updateStyle({ qrForeground: e.target.value })}
                  className="h-8 w-8 cursor-pointer rounded border border-slate-200 p-0.5"
                />
                <Input
                  className="h-8 font-mono text-[11px]"
                  value={el.style.qrForeground ?? '#0f172a'}
                  onChange={(e) => updateStyle({ qrForeground: e.target.value })}
                />
              </div>
            </div>
            <div>
              <Label htmlFor="prop-qrbg">Background</Label>
              <div className="mt-0.5 flex items-center gap-1">
                <input
                  id="prop-qrbg"
                  type="color"
                  value={el.style.qrBackground ?? '#ffffff'}
                  onChange={(e) => updateStyle({ qrBackground: e.target.value })}
                  className="h-8 w-8 cursor-pointer rounded border border-slate-200 p-0.5"
                />
                <Input
                  className="h-8 font-mono text-[11px]"
                  value={el.style.qrBackground ?? '#ffffff'}
                  onChange={(e) => updateStyle({ qrBackground: e.target.value })}
                />
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="prop-qrmargin">Quiet Zone</Label>
              <Input
                id="prop-qrmargin"
                type="number"
                min={0}
                max={8}
                className="mt-0.5 h-8 text-xs"
                value={el.style.qrMargin ?? 2}
                onChange={(e) =>
                  updateStyle({ qrMargin: Math.max(0, Math.min(8, Number(e.target.value) || 0)) })
                }
              />
            </div>
            <div>
              <Label htmlFor="prop-qrec">Correction</Label>
              <Select
                id="prop-qrec"
                className="mt-0.5 h-8 text-xs"
                value={el.style.qrErrorCorrection ?? 'M'}
                onChange={(e) =>
                  updateStyle({ qrErrorCorrection: e.target.value as 'L' | 'M' | 'Q' | 'H' })
                }
              >
                <option value="L">L (7%)</option>
                <option value="M">M (15%)</option>
                <option value="Q">Q (25%)</option>
                <option value="H">H (30%)</option>
              </Select>
            </div>
          </div>
          <p className="text-[10px] leading-snug text-slate-500 dark:text-slate-400">
            QR codes are generated locally and encode raw data only. They do not verify document authenticity.
          </p>
          {qrWarnings.map((w, i) => (
            <div
              key={i}
              className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{w.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* Shape Controls */}
      {el.type === 'shape' && (
        <div className="space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Shape Style
          </div>
          {el.style.shapeKind !== 'line' && (
            <div>
              <Label htmlFor="prop-fill">Fill Color</Label>
              <div className="mt-0.5 flex items-center gap-1.5">
                <input
                  id="prop-fill"
                  type="color"
                  value={el.style.fill && el.style.fill !== 'transparent' ? el.style.fill : '#e0e7ff'}
                  onChange={(e) => updateStyle({ fill: e.target.value })}
                  className="h-8 w-9 cursor-pointer rounded border border-slate-200 p-0.5"
                />
                <Input
                  className="h-8 font-mono text-xs"
                  value={el.style.fill ?? '#e0e7ff'}
                  onChange={(e) => updateStyle({ fill: e.target.value })}
                />
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="prop-sstroke">Stroke Color</Label>
              <input
                id="prop-sstroke"
                type="color"
                value={el.style.stroke ?? '#4f46e5'}
                onChange={(e) => updateStyle({ stroke: e.target.value })}
                className="mt-0.5 h-8 w-full cursor-pointer rounded border border-slate-200 p-0.5"
              />
            </div>
            <div>
              <Label htmlFor="prop-ssw">Stroke Width</Label>
              <Input
                id="prop-ssw"
                type="number"
                min={0}
                max={40}
                className="mt-0.5 h-8 text-xs"
                value={el.style.strokeWidth ?? 1}
                onChange={(e) => updateStyle({ strokeWidth: Math.max(0, Number(e.target.value) || 0) })}
              />
            </div>
          </div>
          {(el.style.shapeKind === 'rect' || el.style.shapeKind === 'rounded_rect') && (
            <div>
              <Label htmlFor="prop-srad">Corner Radius</Label>
              <Input
                id="prop-srad"
                type="number"
                min={0}
                max={300}
                className="mt-0.5 h-8 text-xs"
                value={el.style.cornerRadius ?? 0}
                onChange={(e) => updateStyle({ cornerRadius: Math.max(0, Number(e.target.value) || 0) })}
              />
            </div>
          )}
        </div>
      )}

      {/* Layer Order */}
      <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Layer Order
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          <Button variant="outline" size="xs" onClick={() => onReorderElement(el.id, 'back')} title="Send to back">
            <ArrowDownToLine className="h-3.5 w-3.5" />
          </Button>
          <Button variant="outline" size="xs" onClick={() => onReorderElement(el.id, 'backward')} title="Send backward">
            <ArrowDown className="h-3.5 w-3.5" />
          </Button>
          <Button variant="outline" size="xs" onClick={() => onReorderElement(el.id, 'forward')} title="Bring forward">
            <ArrowUp className="h-3.5 w-3.5" />
          </Button>
          <Button variant="outline" size="xs" onClick={() => onReorderElement(el.id, 'front')} title="Bring to front">
            <ArrowUpToLine className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}
