import { TEMPLATE_SCHEMA_VERSION, type TemplateDocument } from '../../types/template';
import type { PhotoAsset, SpreadsheetRecord } from '../../types/spreadsheet';
import { createId } from '../templates/defaults';
import { saveAsset } from '../storage/assetRepo';
import { saveTemplate } from '../storage/templateRepo';
import { buildDimensions, ptToCanonical } from '../units/convert';
import { renderPageToBlob } from '../rendering/canvasRender';
import { renderQrToCanvas } from '../qr/generate';

export interface FictionalRecipient {
  full_name: string;
  student_id: string;
  department: string;
  course: string;
  issue_date: string;
  expiry_date: string;
  photo: string;
}

/**
 * 20 clearly fictional sample recipient records for demo mode.
 */
export const DEMO_RECIPIENTS: FictionalRecipient[] = [
  { full_name: 'Aarav Rao', student_id: '001', department: 'CSE', course: 'Robotics Foundations', issue_date: '2026-12-24', expiry_date: '2027-12-24', photo: '001.png' },
  { full_name: 'Rahul Kumar', student_id: '002', department: 'ECE', course: 'Applied AI Workshop', issue_date: '2026-12-24', expiry_date: '2027-12-24', photo: '002.png' },
  { full_name: 'Sneha R', student_id: '003', department: 'IT', course: 'IoT Systems Lab', issue_date: '2026-12-24', expiry_date: '2027-12-24', photo: '003.png' },
  { full_name: 'Maya Patel', student_id: '004', department: 'Design', course: 'Product UX Studio', issue_date: '2026-12-24', expiry_date: '2027-12-24', photo: '004.png' },
  { full_name: 'Daniel Kim', student_id: '005', department: 'CSE', course: 'Web Graphics Track', issue_date: '2026-12-24', expiry_date: '2027-12-24', photo: '005.png' },
  { full_name: 'Nadia Benali', student_id: '006', department: 'Physics', course: 'Quantum Computing 101', issue_date: '2026-12-24', expiry_date: '2027-12-24', photo: '006.png' },
  { full_name: 'Lucas Mendes', student_id: '007', department: 'Mechanical', course: 'CAD Prototyping', issue_date: '2026-12-24', expiry_date: '2027-12-24', photo: '007.png' },
  { full_name: 'Priya Nair', student_id: '008', department: 'Data Science', course: 'Statistical Modeling', issue_date: '2026-12-24', expiry_date: '2027-12-24', photo: '008.png' },
  { full_name: 'Hannah Lindqvist', student_id: '009', department: 'Biotech', course: 'Bioinformatics Seminar', issue_date: '2026-12-24', expiry_date: '2027-12-24', photo: '009.png' },
  { full_name: 'Karthik Iyer', student_id: '010', department: 'ECE', course: 'Embedded Firmware', issue_date: '2026-12-24', expiry_date: '2027-12-24', photo: '010.png' },
  { full_name: 'Sophia Alvarez', student_id: '011', department: 'Architecture', course: 'Sustainable Design', issue_date: '2026-12-24', expiry_date: '2027-12-24', photo: '011.png' },
  { full_name: 'Omar Farooq', student_id: '012', department: 'IT', course: 'Cloud Security Basics', issue_date: '2026-12-24', expiry_date: '2027-12-24', photo: '012.png' },
  { full_name: 'Mei-Ling Zhou', student_id: '013', department: 'CSE', course: 'Distributed Systems', issue_date: '2026-12-24', expiry_date: '2027-12-24', photo: '013.png' },
  { full_name: 'Ananya Deshmukh', student_id: '014', department: 'Design', course: 'Typography Workshop', issue_date: '2026-12-24', expiry_date: '2027-12-24', photo: '014.png' },
  { full_name: 'Ethan Brooks', student_id: '015', department: 'Mathematics', course: 'Optimization Methods', issue_date: '2026-12-24', expiry_date: '2027-12-24', photo: '015.png' },
  { full_name: 'Zara Siddiqui', student_id: '016', department: 'CSE', course: 'Human-AI Interaction', issue_date: '2026-12-24', expiry_date: '2027-12-24', photo: '016.png' },
  { full_name: 'Mateo Silva', student_id: '017', department: 'ECE', course: 'Signal Processing', issue_date: '2026-12-24', expiry_date: '2027-12-24', photo: '017.png' },
  { full_name: 'Divya Krishnan', student_id: '018', department: 'IT', course: 'Accessible Web Apps', issue_date: '2026-12-24', expiry_date: '2027-12-24', photo: '018.png' },
  { full_name: 'Noah Okafor', student_id: '019', department: 'Mechanical', course: 'Autonomous Drones', issue_date: '2026-12-24', expiry_date: '2027-12-24', photo: '019.png' },
  { full_name: 'Elena Petrova-Novak', student_id: '020', department: 'Data Science', course: 'Responsible Analytics', issue_date: '2026-12-24', expiry_date: '2027-12-24', photo: '020.png' },
];

export function buildDemoRecords(): { headers: string[]; records: SpreadsheetRecord[] } {
  const headers = ['full_name', 'student_id', 'department', 'course', 'issue_date', 'expiry_date', 'photo'];
  const records: SpreadsheetRecord[] = DEMO_RECIPIENTS.map((r, i) => ({
    rowIndex: i + 2,
    id: `demo_row_${r.student_id}`,
    values: { ...r },
    excluded: false,
  }));
  return { headers, records };
}

function getInitials(name: string): string {
  return name
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

const AVATAR_PALETTES: Array<[string, string]> = [
  ['#4f46e5', '#eef2ff'],
  ['#0f766e', '#f0fdfa'],
  ['#7c3aed', '#f5f3ff'],
  ['#1d4ed8', '#eff6ff'],
  ['#0369a1', '#f0f9ff'],
  ['#475569', '#f1f5f9'],
  ['#6d28d9', '#f5f3ff'],
  ['#334155', '#e2e8f0'],
];

async function renderCanvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to render demo graphic.'))), 'image/png');
  });
  canvas.width = 0;
  canvas.height = 0;
  return blob;
}

export async function generateDemoAvatarPhotos(): Promise<PhotoAsset[]> {
  const photos: PhotoAsset[] = [];
  for (let i = 0; i < DEMO_RECIPIENTS.length; i++) {
    const rec = DEMO_RECIPIENTS[i];
    const [accent, bg] = AVATAR_PALETTES[i % AVATAR_PALETTES.length];
    const canvas = document.createElement('canvas');
    canvas.width = 360;
    canvas.height = 420;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 360, 420);

    // Neutral silhouette + subtle decorative ring (explicitly fictional placeholder avatar)
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.14;
    ctx.beginPath();
    ctx.arc(180, 155, 118, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Shoulders
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    ctx.arc(180, 390, 128, Math.PI, 0);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Avatar circle with initials
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(180, 162, 72, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 48px "Inter Variable", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(getInitials(rec.full_name), 180, 165);

    ctx.fillStyle = '#475569';
    ctx.font = '600 18px "Inter Variable", system-ui, sans-serif';
    ctx.fillText(`SAMPLE ${rec.student_id}`, 180, 386);

    const blob = await renderCanvasToPngBlob(canvas);
    photos.push({
      id: `demo_photo_${rec.student_id}`,
      fileName: rec.photo,
      baseName: rec.student_id,
      mimeType: 'image/png',
      size: blob.size,
      blob,
    });
  }
  return photos;
}

async function generateDemoCertificateBackground(): Promise<{ blob: Blob; width: number; height: number }> {
  const width = 2338;
  const height = 1654; // ~200 DPI A4 landscape
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // Clean ivory/white backdrop
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // Subtle corner accents
  ctx.fillStyle = '#eef2ff';
  ctx.fillRect(0, 0, width, 44);
  ctx.fillRect(0, height - 44, width, 44);

  ctx.fillStyle = '#4f46e5';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(360, 0);
  ctx.lineTo(0, 320);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#6366f1';
  ctx.globalAlpha = 0.25;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(480, 0);
  ctx.lineTo(0, 420);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.fillStyle = '#4f46e5';
  ctx.beginPath();
  ctx.moveTo(width, height);
  ctx.lineTo(width - 360, height);
  ctx.lineTo(width, height - 320);
  ctx.closePath();
  ctx.fill();

  // Double border frame
  ctx.strokeStyle = '#c7d2fe';
  ctx.lineWidth = 4;
  ctx.strokeRect(72, 72, width - 144, height - 144);
  ctx.strokeStyle = '#4f46e5';
  ctx.lineWidth = 2;
  ctx.strokeRect(92, 92, width - 184, height - 184);

  // Header badge text (fictional)
  ctx.fillStyle = '#4f46e5';
  ctx.font = '700 28px "Inter Variable", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('NORTHSTAR OPEN LEARNING LAB  •  SAMPLE DEMO', width / 2, 230);

  ctx.fillStyle = '#0f172a';
  ctx.font = '700 92px Merriweather, Georgia, serif';
  ctx.fillText('Certificate of Completion', width / 2, 370);

  ctx.strokeStyle = '#4f46e5';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(width / 2 - 140, 426);
  ctx.lineTo(width / 2 + 140, 426);
  ctx.stroke();

  ctx.fillStyle = '#475569';
  ctx.font = '400 34px "Inter Variable", system-ui, sans-serif';
  ctx.fillText('This fictional sample certificate is proudly presented to', width / 2, 540);

  // Signature line area
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(310, 1340);
  ctx.lineTo(790, 1340);
  ctx.moveTo(width / 2 - 220, 1340);
  ctx.lineTo(width / 2 + 220, 1340);
  ctx.stroke();

  ctx.fillStyle = '#64748b';
  ctx.font = '600 22px "Inter Variable", system-ui, sans-serif';
  ctx.fillText('ISSUE DATE', 550, 1380);
  ctx.fillText('PROGRAM COORDINATOR (DEMO)', width / 2, 1380);

  // Subtle decorative seal
  ctx.fillStyle = '#eef2ff';
  ctx.beginPath();
  ctx.arc(width - 420, 1280, 96, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#4f46e5';
  ctx.lineWidth = 4;
  ctx.setLineDash([10, 6]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#4f46e5';
  ctx.font = '700 22px "Inter Variable", system-ui, sans-serif';
  ctx.fillText('DEMO', width - 420, 1272);
  ctx.font = '500 16px "Inter Variable", system-ui, sans-serif';
  ctx.fillText('LOCAL SAMPLE', width - 420, 1300);

  // Horizontal subtle line under recipient name
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(480, 795);
  ctx.lineTo(width - 480, 795);
  ctx.stroke();

  // Footer disclaimer
  ctx.fillStyle = '#94a3b8';
  ctx.font = '400 18px "Inter Variable", system-ui, sans-serif';
  ctx.fillText('Fictional demonstration template generated locally by TemplateFlow. Not an official credential.', width / 2, 1525);

  const blob = await renderCanvasToPngBlob(canvas);
  return { blob, width, height };
}

async function generateDemoIdCardBackground(side: 'front' | 'back'): Promise<{ blob: Blob; width: number; height: number }> {
  const width = 1011; // ~300 DPI CR80 85.6mm
  const height = 638; // ~300 DPI CR80 53.98mm
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  if (side === 'front') {
    // Top indigo header band
    ctx.fillStyle = '#4f46e5';
    ctx.fillRect(0, 0, width, 148);
    ctx.fillStyle = '#6366f1';
    ctx.fillRect(0, 136, width, 12);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 32px "Inter Variable", system-ui, sans-serif';
    ctx.fillText('NORTHSTAR DEMO CAMPUS', 44, 68);
    ctx.fillStyle = '#e0e7ff';
    ctx.font = '500 20px "Inter Variable", system-ui, sans-serif';
    ctx.fillText('Fictional Student Club Member Pass', 44, 106);

    // Subtle footer strip
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, height - 60, width, 60);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, height - 60, width, 2);
    ctx.fillStyle = '#64748b';
    ctx.font = '600 16px "Inter Variable", system-ui, sans-serif';
    ctx.fillText('DEMO SAMPLE ONLY  •  NOT A GOVERNMENT ID', 44, height - 24);
  } else {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#312e81';
    ctx.fillRect(0, 0, width, 64);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 22px "Inter Variable", system-ui, sans-serif';
    ctx.fillText('TERMS & SAMPLE INFORMATION', 44, 40);

    ctx.fillStyle = '#475569';
    ctx.font = '400 21px "Inter Variable", system-ui, sans-serif';
    ctx.fillText('• This card is a fictional sample created inside TemplateFlow.', 44, 132);
    ctx.fillText('• Generated entirely in your browser — no cloud uploads.', 44, 174);
    ctx.fillText('• QR code encodes the sample ID text locally (no verification).', 44, 216);

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.strokeRect(44, 270, 923, 210);

    ctx.fillStyle = '#64748b';
    ctx.font = '600 18px "Inter Variable", system-ui, sans-serif';
    ctx.fillText('VALID THROUGH', 74, 326);
    ctx.fillText('DEMO DEPARTMENT', 74, 412);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '400 17px "Inter Variable", system-ui, sans-serif';
    ctx.fillText('Northstar Open Learning Lab (Fictional Example)  •  demo.invalid', 44, 578);
  }

  const blob = await renderCanvasToPngBlob(canvas);
  return { blob, width, height };
}

async function generateTemplateThumbnailBlob(
  template: TemplateDocument,
  bgBlob: Blob,
): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(bgBlob);
  try {
    const res = await renderPageToBlob(
      {
        page: template.pages[0],
        pageIndex: 0,
        physical: template.physical,
        canonical: template.canonical,
        values: {
          full_name: DEMO_RECIPIENTS[0].full_name,
          student_id: DEMO_RECIPIENTS[0].student_id,
          department: DEMO_RECIPIENTS[0].department,
          course: DEMO_RECIPIENTS[0].course,
          issue_date: DEMO_RECIPIENTS[0].issue_date,
          expiry_date: DEMO_RECIPIENTS[0].expiry_date,
        },
        mode: 'editor',
        dpi: 48,
        backgroundImage: bitmap,
        staticImages: new Map(),
        photoImage: null,
        renderQr: async (c, s, o) => renderQrToCanvas(c, s, o),
      },
      'jpg',
      0.85,
    );
    return { blob: res.blob, width: res.width, height: res.height };
  } finally {
    bitmap.close();
  }
}

export async function createDemoCertificateTemplate(): Promise<TemplateDocument> {
  const { physical, canonical } = buildDimensions(297, 210, 'mm', 300);
  const templateId = createId('tpl_demo_cert');
  const bg = await generateDemoCertificateBackground();
  const bgAsset = await saveAsset({
    templateId,
    kind: 'background_image',
    name: 'demo-certificate-bg.png',
    mimeType: 'image/png',
    blob: bg.blob,
    width: bg.width,
    height: bg.height,
  });

  const now = new Date().toISOString();
  const tpl: TemplateDocument = {
    id: templateId,
    name: 'Demo — Workshop Certificate',
    documentType: 'certificate',
    schemaVersion: TEMPLATE_SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now,
    isDemo: true,
    tags: ['demo', 'certificate'],
    dimensions: { width: 297, height: 210, unit: 'mm', dpi: 300, orientation: 'landscape' },
    physical,
    canonical,
    pages: [
      {
        id: createId('page'),
        label: 'Certificate',
        background: {
          kind: 'image',
          assetId: bgAsset.id,
          originalWidth: bg.width,
          originalHeight: bg.height,
          mimeType: 'image/png',
          color: '#ffffff',
          placement: { fit: 'fill', x: 0, y: 0, scale: 1 },
        },
        elements: [
          {
            id: createId('el'),
            name: 'Full Name',
            type: 'text',
            mode: 'dynamic',
            fieldKey: 'full_name',
            sampleValue: 'Aarav Rao',
            defaultValue: '',
            required: true,
            x: 180,
            y: 290,
            width: canonical.width - 360,
            height: 76,
            rotation: 0,
            zIndex: 1,
            visible: true,
            locked: false,
            style: {
              fontFamily: 'Merriweather',
              fontSizePt: 34,
              fontWeight: '700',
              color: '#1e1b4b',
              textAlign: 'center',
              verticalAlign: 'middle',
              lineHeight: 1.15,
              wordWrap: true,
              overflow: 'shrink',
              opacity: 1,
            },
          },
          {
            id: createId('el'),
            name: 'Course / Program',
            type: 'text',
            mode: 'dynamic',
            fieldKey: 'course',
            sampleValue: 'Robotics Foundations',
            defaultValue: 'Workshop Track',
            required: true,
            x: 200,
            y: 410,
            width: canonical.width - 400,
            height: 54,
            rotation: 0,
            zIndex: 2,
            visible: true,
            locked: false,
            style: {
              fontFamily: 'Inter Variable',
              fontSizePt: 18,
              fontWeight: '600',
              color: '#4f46e5',
              textAlign: 'center',
              verticalAlign: 'middle',
              lineHeight: 1.25,
              wordWrap: true,
              overflow: 'shrink',
              opacity: 1,
            },
          },
          {
            id: createId('el'),
            name: 'Department',
            type: 'text',
            mode: 'dynamic',
            fieldKey: 'department',
            sampleValue: 'CSE',
            defaultValue: '',
            required: false,
            x: 250,
            y: 468,
            width: canonical.width - 500,
            height: 34,
            rotation: 0,
            zIndex: 3,
            visible: true,
            locked: false,
            style: {
              fontFamily: 'Inter Variable',
              fontSizePt: 13,
              fontWeight: '500',
              color: '#475569',
              textAlign: 'center',
              verticalAlign: 'middle',
              lineHeight: 1.2,
              overflow: 'shrink',
              opacity: 1,
            },
          },
          {
            id: createId('el'),
            name: 'Issue Date',
            type: 'text',
            mode: 'dynamic',
            fieldKey: 'issue_date',
            sampleValue: '2026-12-24',
            dateFormat: 'DD MMM YYYY',
            defaultValue: '',
            required: true,
            x: 155,
            y: 598,
            width: 220,
            height: 34,
            rotation: 0,
            zIndex: 4,
            visible: true,
            locked: false,
            style: {
              fontFamily: 'Inter Variable',
              fontSizePt: 13,
              fontWeight: '600',
              color: '#0f172a',
              textAlign: 'center',
              verticalAlign: 'middle',
              overflow: 'shrink',
              opacity: 1,
            },
          },
          {
            id: createId('el'),
            name: 'Participant ID',
            type: 'text',
            mode: 'dynamic',
            fieldKey: 'student_id',
            sampleValue: '001',
            defaultValue: '',
            required: false,
            x: canonical.width - 280,
            y: 540,
            width: 160,
            height: 28,
            rotation: 0,
            zIndex: 5,
            visible: true,
            locked: false,
            style: {
              fontFamily: 'Inter Variable',
              fontSizePt: 10,
              fontWeight: '600',
              color: '#64748b',
              textAlign: 'center',
              verticalAlign: 'middle',
              overflow: 'shrink',
              opacity: 1,
            },
          },
          {
            id: createId('el'),
            name: 'QR Code',
            type: 'qrcode',
            mode: 'dynamic',
            fieldKey: 'student_id',
            qrMode: 'template',
            qrTemplate: 'SAMPLE-DEMO | ID: {{student_id}} | {{full_name}}',
            sampleValue: '001',
            required: false,
            x: canonical.width - 246,
            y: 120,
            width: 96,
            height: 96,
            rotation: 0,
            zIndex: 6,
            visible: true,
            locked: false,
            style: {
              qrForeground: '#1e1b4b',
              qrBackground: '#ffffff',
              qrMargin: 2,
              qrErrorCorrection: 'M',
              opacity: 1,
              cornerRadius: 4,
            },
          },
          {
            id: createId('el'),
            name: 'Subtitle Line',
            type: 'text',
            mode: 'static',
            staticValue: 'For successfully completing the hands-on cohort program:',
            required: false,
            x: 240,
            y: 382,
            width: canonical.width - 480,
            height: 28,
            rotation: 0,
            zIndex: 7,
            visible: true,
            locked: false,
            style: {
              fontFamily: 'Inter Variable',
              fontSizePt: 11,
              fontWeight: '400',
              color: '#64748b',
              textAlign: 'center',
              verticalAlign: 'middle',
              opacity: 1,
            },
          },
        ],
      },
    ],
  };

  const thumb = await generateTemplateThumbnailBlob(tpl, bg.blob);
  const thumbAsset = await saveAsset({
    templateId,
    kind: 'thumbnail',
    name: 'thumb.jpg',
    mimeType: 'image/jpeg',
    blob: thumb.blob,
    width: thumb.width,
    height: thumb.height,
  });
  tpl.thumbnailAssetId = thumbAsset.id;
  // Normalize font size in canonical helper reference (avoid unused warning)
  void ptToCanonical;
  return saveTemplate(tpl);
}

export async function createDemoStudentIdTemplate(): Promise<TemplateDocument> {
  const { physical, canonical } = buildDimensions(85.6, 53.98, 'mm', 300);
  const templateId = createId('tpl_demo_id');
  const frontBg = await generateDemoIdCardBackground('front');
  const backBg = await generateDemoIdCardBackground('back');

  const frontAsset = await saveAsset({
    templateId,
    kind: 'background_image',
    name: 'demo-id-front.png',
    mimeType: 'image/png',
    blob: frontBg.blob,
    width: frontBg.width,
    height: frontBg.height,
  });
  const backAsset = await saveAsset({
    templateId,
    kind: 'background_image',
    name: 'demo-id-back.png',
    mimeType: 'image/png',
    blob: backBg.blob,
    width: backBg.width,
    height: backBg.height,
  });

  const now = new Date().toISOString();
  const tpl: TemplateDocument = {
    id: templateId,
    name: 'Demo — Two-Sided Student Pass',
    documentType: 'student_id',
    schemaVersion: TEMPLATE_SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now,
    isDemo: true,
    tags: ['demo', 'id-card'],
    dimensions: { width: 85.6, height: 53.98, unit: 'mm', dpi: 300, orientation: 'landscape' },
    physical,
    canonical,
    pages: [
      {
        id: createId('page'),
        label: 'Front',
        background: {
          kind: 'image',
          assetId: frontAsset.id,
          originalWidth: frontBg.width,
          originalHeight: frontBg.height,
          mimeType: 'image/png',
          color: '#ffffff',
          placement: { fit: 'fill', x: 0, y: 0, scale: 1 },
        },
        elements: [
          {
            id: createId('el'),
            name: 'Photo',
            type: 'image',
            mode: 'dynamic',
            fieldKey: 'photo',
            required: true,
            x: 16,
            y: 62,
            width: 78,
            height: 92,
            rotation: 0,
            zIndex: 1,
            visible: true,
            locked: false,
            style: {
              imageFit: 'cover',
              cornerRadius: 6,
              stroke: '#c7d2fe',
              strokeWidth: 1.5,
              fill: '#f1f5f9',
              opacity: 1,
            },
          },
          {
            id: createId('el'),
            name: 'Full Name',
            type: 'text',
            mode: 'dynamic',
            fieldKey: 'full_name',
            sampleValue: 'Aarav Rao',
            required: true,
            x: 108,
            y: 64,
            width: 196,
            height: 28,
            rotation: 0,
            zIndex: 2,
            visible: true,
            locked: false,
            style: {
              fontFamily: 'Inter Variable',
              fontSizePt: 11,
              fontWeight: '700',
              color: '#0f172a',
              textAlign: 'left',
              verticalAlign: 'middle',
              overflow: 'shrink',
              opacity: 1,
            },
          },
          {
            id: createId('el'),
            name: 'Student ID Label',
            type: 'text',
            mode: 'static',
            staticValue: 'ID NO.',
            required: false,
            x: 108,
            y: 96,
            width: 60,
            height: 14,
            rotation: 0,
            zIndex: 3,
            visible: true,
            locked: false,
            style: {
              fontFamily: 'Inter Variable',
              fontSizePt: 6.5,
              fontWeight: '700',
              color: '#64748b',
              textAlign: 'left',
              opacity: 1,
            },
          },
          {
            id: createId('el'),
            name: 'Student ID',
            type: 'text',
            mode: 'dynamic',
            fieldKey: 'student_id',
            sampleValue: '001',
            required: true,
            x: 108,
            y: 109,
            width: 115,
            height: 18,
            rotation: 0,
            zIndex: 4,
            visible: true,
            locked: false,
            style: {
              fontFamily: 'Inter Variable',
              fontSizePt: 9.5,
              fontWeight: '700',
              color: '#4f46e5',
              textAlign: 'left',
              verticalAlign: 'middle',
              overflow: 'shrink',
              opacity: 1,
            },
          },
          {
            id: createId('el'),
            name: 'Department',
            type: 'text',
            mode: 'dynamic',
            fieldKey: 'department',
            sampleValue: 'CSE',
            required: false,
            x: 108,
            y: 132,
            width: 115,
            height: 16,
            rotation: 0,
            zIndex: 5,
            visible: true,
            locked: false,
            style: {
              fontFamily: 'Inter Variable',
              fontSizePt: 8,
              fontWeight: '500',
              color: '#334155',
              textAlign: 'left',
              verticalAlign: 'middle',
              overflow: 'shrink',
              opacity: 1,
            },
          },
          {
            id: createId('el'),
            name: 'Course',
            type: 'text',
            mode: 'dynamic',
            fieldKey: 'course',
            sampleValue: 'Robotics Foundations',
            required: false,
            x: 16,
            y: 161,
            width: 210,
            height: 16,
            rotation: 0,
            zIndex: 6,
            visible: true,
            locked: false,
            style: {
              fontFamily: 'Inter Variable',
              fontSizePt: 7.5,
              fontWeight: '600',
              color: '#475569',
              textAlign: 'left',
              verticalAlign: 'middle',
              overflow: 'shrink',
              opacity: 1,
            },
          },
          {
            id: createId('el'),
            name: 'QR Code',
            type: 'qrcode',
            mode: 'dynamic',
            fieldKey: 'student_id',
            qrMode: 'field',
            sampleValue: '001',
            required: false,
            x: 242,
            y: 106,
            width: 66,
            height: 66,
            rotation: 0,
            zIndex: 7,
            visible: true,
            locked: false,
            style: {
              qrForeground: '#0f172a',
              qrBackground: '#ffffff',
              qrMargin: 2,
              qrErrorCorrection: 'M',
              opacity: 1,
              cornerRadius: 3,
            },
          },
        ],
      },
      {
        id: createId('page'),
        label: 'Back',
        background: {
          kind: 'image',
          assetId: backAsset.id,
          originalWidth: backBg.width,
          originalHeight: backBg.height,
          mimeType: 'image/png',
          color: '#f8fafc',
          placement: { fit: 'fill', x: 0, y: 0, scale: 1 },
        },
        elements: [
          {
            id: createId('el'),
            name: 'Expiry Date',
            type: 'text',
            mode: 'dynamic',
            fieldKey: 'expiry_date',
            sampleValue: '2027-12-24',
            dateFormat: 'DD MMM YYYY',
            required: false,
            x: 24,
            y: 109,
            width: 160,
            height: 20,
            rotation: 0,
            zIndex: 1,
            visible: true,
            locked: false,
            style: {
              fontFamily: 'Inter Variable',
              fontSizePt: 9,
              fontWeight: '700',
              color: '#0f172a',
              textAlign: 'left',
              verticalAlign: 'middle',
              overflow: 'shrink',
              opacity: 1,
            },
          },
          {
            id: createId('el'),
            name: 'Department (Back)',
            type: 'text',
            mode: 'dynamic',
            fieldKey: 'department',
            sampleValue: 'CSE',
            required: false,
            x: 24,
            y: 136,
            width: 160,
            height: 18,
            rotation: 0,
            zIndex: 2,
            visible: true,
            locked: false,
            style: {
              fontFamily: 'Inter Variable',
              fontSizePt: 8.5,
              fontWeight: '600',
              color: '#4f46e5',
              textAlign: 'left',
              verticalAlign: 'middle',
              overflow: 'shrink',
              opacity: 1,
            },
          },
          {
            id: createId('el'),
            name: 'Back QR Code',
            type: 'qrcode',
            mode: 'dynamic',
            fieldKey: 'student_id',
            qrMode: 'template',
            qrTemplate: 'SAMPLE-PASS {{student_id}} | {{full_name}}',
            sampleValue: '001',
            required: false,
            x: 224,
            y: 92,
            width: 60,
            height: 60,
            rotation: 0,
            zIndex: 3,
            visible: true,
            locked: false,
            style: {
              qrForeground: '#312e81',
              qrBackground: '#ffffff',
              qrMargin: 2,
              qrErrorCorrection: 'M',
              opacity: 1,
              cornerRadius: 3,
            },
          },
        ],
      },
    ],
  };

  const thumb = await generateTemplateThumbnailBlob(tpl, frontBg.blob);
  const thumbAsset = await saveAsset({
    templateId,
    kind: 'thumbnail',
    name: 'thumb.jpg',
    mimeType: 'image/jpeg',
    blob: thumb.blob,
    width: thumb.width,
    height: thumb.height,
  });
  tpl.thumbnailAssetId = thumbAsset.id;
  return saveTemplate(tpl);
}
