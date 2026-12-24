import { test, expect } from '@playwright/test';
import JSZip from 'jszip';
import fs from 'node:fs';
import path from 'node:path';

// Tiny 1x1 PNG buffer (valid image) for deterministic E2E uploads
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const CSV_20 = [
  'full_name,student_id,department,course,issue_date,photo',
  ...Array.from({ length: 20 }, (_, i) => {
    const id = String(i + 1).padStart(3, '0');
    return `Student ${id},${id},CSE,Robotics Lab,2026-12-24,${id}.png`;
  }),
].join('\n');

test.describe('TemplateFlow End-to-End Workflows', () => {
  test('Static offline guarantee: no external network requests', async ({ page }) => {
    const externalRequests: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (url.startsWith('http://') || url.startsWith('https://')) {
        if (!url.startsWith('http://127.0.0.1') && !url.startsWith('http://localhost')) {
          externalRequests.push(url);
        }
      }
    });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Turn one design into hundreds/i })).toBeVisible();
    await page.getByRole('link', { name: /Open Dashboard/i }).click();
    await expect(page.getByRole('heading', { name: 'Your Templates' })).toBeVisible();
    expect(externalRequests).toEqual([]);
  });

  test('Scenario A: Upload certificate, add dynamic fields, persist across refresh, generate 20 ZIP outputs', async ({ page }) => {
    await page.goto('/#/dashboard');
    await page.getByRole('button', { name: 'Create Template' }).first().click();

    await page.getByLabel('Template Name').fill('E2E Certificate Batch');
    await page.getByTestId('wizard-bg-input').setInputFiles({
      name: 'cert-bg.png',
      mimeType: 'image/png',
      buffer: TINY_PNG,
    });
    await page.getByRole('button', { name: 'Open Visual Editor' }).click();
    await expect(page).toHaveURL(/#\/editor\//);

    // Add dynamic name field
    await page.getByRole('button', { name: 'Dynamic Text Field' }).click();
    await page.getByLabel('Field Name').fill('Full Name');
    await page.getByLabel('Unique Field Key').fill('full_name');

    // Add dynamic date field
    await page.getByRole('button', { name: 'Dynamic Text Field' }).click();
    await page.getByLabel('Field Name').fill('Issue Date');
    await page.getByLabel('Unique Field Key').fill('issue_date');

    // Save explicitly and reload to verify IndexedDB persistence
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Saved', { exact: true })).toBeVisible();
    const editorUrl = page.url();

    await page.reload();
    await expect(page).toHaveURL(editorUrl);
    await expect(page.getByLabel('Template name')).toHaveValue('E2E Certificate Batch');
    await expect(page.getByText('Full Name')).toBeVisible();
    await expect(page.getByText('Issue Date')).toBeVisible();

    // Go to generation flow
    await page.getByRole('button', { name: /Generate Documents/i }).click();
    await expect(page).toHaveURL(/#\/generate\//);

    // Import 20 recipient CSV
    await page.getByTestId('spreadsheet-input').setInputFiles({
      name: 'recipients_20.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(CSV_20, 'utf-8'),
    });
    await expect(page.getByText('Showing first 5 of 20 record(s).')).toBeVisible();

    // Mapping step
    await page.getByRole('button', { name: 'Continue to Mapping' }).click();
    await expect(page.getByLabel('Map column for Full Name')).toHaveValue('full_name');
    await expect(page.getByLabel('Map column for Issue Date')).toHaveValue('issue_date');

    // Preview & export step
    await page.getByRole('button', { name: /Continue to Preview/i }).click();
    await expect(page.getByTestId('preview-canvas')).toBeVisible();
    await page.getByRole('button', { name: 'Next recipient' }).click();
    await expect(page.getByText('2 / 20')).toBeVisible();

    // Switch to ZIP of PNGs and generate
    await page.getByLabel('Output Format').selectOption('zip_png');
    await page.getByLabel('Resolution (DPI)').selectOption('150');
    const downloadPromise = page.waitForEvent('download', { timeout: 60000 });
    await page.getByTestId('start-generate-btn').click();
    await expect(page.getByText('Generation Complete')).toBeVisible({ timeout: 60000 });
    const download = await downloadPromise;
    const tmpPath = path.join(process.cwd(), 'test-results', `scenario-a-${Date.now()}.zip`);
    fs.mkdirSync(path.dirname(tmpPath), { recursive: true });
    await download.saveAs(tmpPath);

    const zipBytes = fs.readFileSync(tmpPath);
    const zip = await JSZip.loadAsync(zipBytes);
    const pngEntries = Object.keys(zip.files).filter((n) => n.endsWith('.png'));
    expect(pngEntries).toHaveLength(20);
    expect(pngEntries.some((n) => n.includes('Student_001'))).toBe(true);
    expect(pngEntries.some((n) => n.includes('Student_020'))).toBe(true);
    fs.unlinkSync(tmpPath);
  });

  test('Scenario B: Two-sided ID card, match photos, resolve missing photo, verify front/back outputs', async ({ page }) => {
    await page.goto('/#/dashboard');
    await page.getByRole('button', { name: 'Create Template' }).first().click();

    await page.getByRole('button', { name: /Student ID Card/i }).click();
    await page.getByLabel('Template Name').fill('E2E Two-Sided ID');
    await page.getByTestId('wizard-bg-input').setInputFiles({
      name: 'id-front.png',
      mimeType: 'image/png',
      buffer: TINY_PNG,
    });
    await page.getByTestId('wizard-back-bg-input').setInputFiles({
      name: 'id-back.png',
      mimeType: 'image/png',
      buffer: TINY_PNG,
    });
    await page.getByRole('button', { name: 'Open Visual Editor' }).click();

    // Front side: add name & photo slot
    await page.getByRole('button', { name: 'Dynamic Text Field' }).click();
    await page.getByRole('button', { name: 'Dynamic Photo Slot' }).click();
    // Switch to Back side & add dynamic field
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.getByRole('button', { name: 'Dynamic Text Field' }).click();
    await page.getByLabel('Field Name').fill('Department');
    await page.getByLabel('Unique Field Key').fill('department');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Saved', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /Generate Documents/i }).click();

    const csv3 = [
      'full_name,student_id,department,photo',
      'Aarav Rao,001,CSE,001.png',
      'Rahul Kumar,002,ECE,002.png',
      'Sneha R,003,IT,003.png',
    ].join('\n');
    await page.getByTestId('spreadsheet-input').setInputFiles({
      name: 'students_3.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv3, 'utf-8'),
    });
    await page.getByRole('button', { name: 'Continue to Mapping' }).click();
    await page.getByRole('button', { name: 'Continue to Photos' }).click();

    // Upload only 2 photos so 003 is missing
    await page.getByTestId('photo-files-input').setInputFiles([
      { name: '001.png', mimeType: 'image/png', buffer: TINY_PNG },
      { name: '002.png', mimeType: 'image/png', buffer: TINY_PNG },
      { name: 'extra_for_sneha.png', mimeType: 'image/png', buffer: TINY_PNG },
    ]);
    await expect(page.getByText('2 matched')).toBeVisible();
    await expect(page.getByText('1 missing')).toBeVisible();

    // Manually resolve Sneha R's missing photo
    await page.getByLabel('Assign photo for Sneha R').selectOption({ label: 'extra_for_sneha.png' });
    await expect(page.getByText('3 matched')).toBeVisible();
    await expect(page.getByText('0 missing')).toBeVisible();

    await page.getByRole('button', { name: /Continue to Preview/i }).click();
    await page.getByLabel('Output Format').selectOption('zip_png');
    await page.getByLabel('Resolution (DPI)').selectOption('150');
    const dlPromise = page.waitForEvent('download', { timeout: 30000 });
    await page.getByTestId('start-generate-btn').click();
    await expect(page.getByText('Generation Complete')).toBeVisible({ timeout: 30000 });

    const dl = await dlPromise;
    const tmpPath = path.join(process.cwd(), 'test-results', `scenario-b-${Date.now()}.zip`);
    fs.mkdirSync(path.dirname(tmpPath), { recursive: true });
    await dl.saveAs(tmpPath);
    const zip = await JSZip.loadAsync(fs.readFileSync(tmpPath));
    const entries = Object.keys(zip.files).filter((n) => n.endsWith('.png'));
    expect(entries).toHaveLength(6); // 3 records × 2 sides (Front + Back)
    expect(entries.filter((n) => n.includes('_Front.png'))).toHaveLength(3);
    expect(entries.filter((n) => n.includes('_Back.png'))).toHaveLength(3);
    fs.unlinkSync(tmpPath);
  });

  test('Scenario C: Export .templateflow file, delete local template, re-import and verify layers restored', async ({ page }) => {
    await page.goto('/#/dashboard');
    await page.getByRole('button', { name: 'Create Template' }).first().click();
    await page.getByLabel('Template Name').fill('Portable Cert');
    await page.getByTestId('wizard-bg-input').setInputFiles({
      name: 'bg.png',
      mimeType: 'image/png',
      buffer: TINY_PNG,
    });
    await page.getByRole('button', { name: 'Open Visual Editor' }).click();
    await page.getByRole('button', { name: 'Dynamic Text Field' }).click();
    await page.getByLabel('Field Name').fill('Recipient Title');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Saved', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Back to dashboard' }).click();
    await expect(page.getByRole('link', { name: 'Portable Cert', exact: true }).last()).toBeVisible();

    const dlPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export Portable Cert' }).click();
    const dl = await dlPromise;
    const archivePath = path.join(process.cwd(), 'test-results', `portable-${Date.now()}.templateflow`);
    fs.mkdirSync(path.dirname(archivePath), { recursive: true });
    await dl.saveAs(archivePath);

    // Delete local template
    await page.getByRole('button', { name: 'Delete Portable Cert' }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Portable Cert', exact: true })).toHaveCount(0);

    // Re-import archive
    await page.getByTestId('import-template-input').setInputFiles(archivePath);
    await expect(page.getByRole('link', { name: 'Portable Cert', exact: true }).last()).toBeVisible();
    await page.getByRole('link', { name: 'Portable Cert', exact: true }).last().click();
    await expect(page.getByText('Recipient Title')).toBeVisible();
    fs.unlinkSync(archivePath);
  });
});
