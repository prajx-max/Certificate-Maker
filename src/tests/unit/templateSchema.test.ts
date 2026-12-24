import { describe, expect, it } from 'vitest';
import { createBlankTemplate, createElement } from '../../lib/templates/defaults';
import { getTemplateDynamicFields, migrateTemplate, sanitizeFieldKey } from '../../lib/templates/schema';
import { isUnsafeZipPath } from '../../lib/validation/files';

describe('Template schema, serialization, and migration', () => {
  it('round-trips a valid template with elements via JSON', () => {
    const tpl = createBlankTemplate({
      name: 'Robotics Cert',
      documentType: 'certificate',
      width: 297,
      height: 210,
      unit: 'mm',
      dpi: 300,
    });
    const el = createElement('text', 'dynamic', tpl.canonical.width, tpl.canonical.height, 1, {
      fieldKey: 'full_name',
      name: 'Full Name',
    });
    tpl.pages[0].elements.push(el);

    const serialized = JSON.parse(JSON.stringify(tpl));
    const migrated = migrateTemplate(serialized);
    expect(migrated.name).toBe('Robotics Cert');
    expect(migrated.pages[0].elements).toHaveLength(1);
    expect(migrated.pages[0].elements[0].fieldKey).toBe('full_name');
  });

  it('rejects unsupported future schema versions and malformed templates', () => {
    expect(() => migrateTemplate({ schemaVersion: 99 })).toThrow(/newer than this app supports/i);
    expect(() => migrateTemplate({ name: 'Broken' })).toThrow(/Invalid template structure/i);
    expect(() => migrateTemplate('not-an-object')).toThrow(/JSON object/i);
  });

  it('extracts unique dynamic fields including QR template placeholders', () => {
    const tpl = createBlankTemplate({
      name: 'ID Card',
      documentType: 'student_id',
      width: 85.6,
      height: 53.98,
      unit: 'mm',
      doubleSided: true,
    });
    tpl.pages[0].elements.push(
      createElement('text', 'dynamic', tpl.canonical.width, tpl.canonical.height, 1, {
        fieldKey: 'full_name',
        name: 'Name',
      }),
    );
    const qr = createElement('qrcode', 'dynamic', tpl.canonical.width, tpl.canonical.height, 2);
    qr.qrMode = 'template';
    qr.qrTemplate = 'ID:{{student_id}}|{{full_name}}';
    tpl.pages[1].elements.push(qr);

    const fields = getTemplateDynamicFields(tpl);
    expect(fields.map((f) => f.fieldKey)).toEqual(['full_name', 'student_id']);
  });

  it('sanitizes field keys and rejects unsafe ZIP paths', () => {
    expect(sanitizeFieldKey(' Full Name (2026)! ')).toBe('full_name_2026');
    expect(isUnsafeZipPath('../evil.png')).toBe(true);
    expect(isUnsafeZipPath('folder/../../secret.txt')).toBe(true);
    expect(isUnsafeZipPath('/etc/passwd')).toBe(true);
    expect(isUnsafeZipPath('C:\\Windows\\system32\\x.dll')).toBe(true);
    expect(isUnsafeZipPath('assets/001.jpg')).toBe(false);
  });
});
