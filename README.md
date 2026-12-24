# TemplateFlow

**TemplateFlow** is a lightweight, 100% browser-based bulk document generator for ID cards, certificates, event badges, membership cards, and custom printable documents.

No backend server, database service, user accounts, payment gateway, external APIs, or environment variables are required. Every uploaded template, spreadsheet, photo, QR code, and generated PDF/PNG/JPG/ZIP is processed locally inside your browser.

## Tech Stack
- **React 18 + Vite 6 + TypeScript + Tailwind CSS 3**
- **React Router (`HashRouter`)** for static-host compatibility without rewrite rules
- **React Konva / Konva** for the interactive visual template editor
- **Dexie.js (IndexedDB)** for local templates, assets, thumbnails, settings, and optional history
- **SheetJS (`xlsx`)** + built-in RFC-4180 CSV parser (preserves leading zeros, ignores formulas & macros)
- **`pdf-lib`** for vector PDF generation, merging, PDF background embedding, and exact-scale A4 print sheets
- **`pdfjs-dist`** for rendering uploaded PDF template pages (bundled worker, lazy-loaded)
- **`jszip`** for ZIP exports, safe photo ZIP imports, and portable `.templateflow` archives
- **`qrcode`** for local QR code rendering with contrast & quiet-zone checks
- **Web Workers + `OffscreenCanvas`** (with main-thread Canvas fallback) for chunked bulk rendering
- **Zod** for versioned schema validation and migrations
- **Vitest** (unit tests) & **Playwright** (E2E tests)

## Local Development

```bash
npm install
npm run dev        # Start local dev server
npm run typecheck  # Type-check app and config files
npm run test       # Run Vitest unit tests
npm run test:e2e   # Run Playwright E2E tests against production build
npm run build      # Build static output to dist/
npm run preview    # Preview the built dist/ locally
```

## Static Deployment

### Vercel
- **Framework preset**: Vite
- **Build command**: `npm run build`
- **Output directory**: `dist`
- **Environment variables**: None required

### Netlify
- **Build command**: `npm run build`
- **Publish directory**: `dist`
- **Environment variables**: None required
- `netlify.toml` is already included in the repo root.

## Project Structure

```text
src/
  app/                 # App shell, HashRouter, Theme & Toast providers
  components/
    ui/                # Accessible UI primitives
    layout/            # Header & LogoMark
    dashboard/         # CreateTemplateWizardModal
    editor/            # CanvasStage (React Konva), RightPropertiesPanel, PreviewQuickModal
    import/            # PhotoMatchingPanel
    generation/        # PreviewPanel
  pages/               # Landing, Dashboard, TemplateEditor, Generate, Settings
  lib/
    storage/           # Dexie schema & repositories
    templates/         # Zod schema v1, migrations, presets, defaults, .templateflow ZIP
    units/             # Canonical coordinate system (96 DPI) & mm/in/px/pt conversions
    spreadsheet/       # RFC-4180 CSV + dynamic SheetJS XLSX, mapping, validation, samples
    photos/            # Matching engine & safe ZIP extraction
    qr/                # Local QR rendering & contrast/quiet-zone warnings
    rendering/         # Shared Canvas/OffscreenCanvas renderer & PDF.js helper
    export/            # Filename sanitization, pdf-lib vector export, print-sheet imposition, batch runner
    validation/        # File type/size checks & unsafe ZIP path detection
    demo/              # Fictional certificate & two-sided student ID generators + 20 sample records
  workers/
    generation.worker.ts
  hooks/               # useUndoRedo, useAutosave, useObjectUrl, useBeforeUnload
  types/               # Shared TypeScript interfaces
  tests/
    unit/              # Vitest unit tests
    e2e/               # Playwright end-to-end tests
```

## Fonts & Script Support
- Locally bundled open-source fonts (zero external CDN requests): **Inter Variable** (sans-serif) and **Merriweather** (serif).
- System fallback stacks (Helvetica/Arial, Georgia/Times, Courier/Mono) are also selectable.
- In PDF export (`auto` mode), WinAnsi characters use embedded standard PDF vector fonts (`Helvetica`, `TimesRoman`, `Courier` with bold/italic), while non-WinAnsi Unicode scripts (e.g., Devanagari, Tamil, CJK, accented/symbol combinations) automatically fall back to a high-resolution transparent Canvas raster overlay so output matches the preview faithfully.
- **Limitation**: Complex bidirectional (RTL) shaping and rare scripts rely on the operating system's installed browser fonts when rendered via Canvas.

## Privacy & Local Storage
- Templates, assets, thumbnails, settings, and optional generation history live in this browser's IndexedDB (`templateflow_db`).
- Recipient spreadsheets and photos remain strictly in temporary memory by default unless you explicitly click **Save batch locally**.
- `localStorage` stores only the tiny light/dark theme preference (`templateflow_theme`).
- Browser storage is device-specific and may be cleared by the user or browser; export important templates as `.templateflow` files.
- Locally generated QR codes encode raw text only and do **not** provide cryptographic verification or authenticity proof.
