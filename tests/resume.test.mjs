import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { extractResumeText, MAX_RESUME_BYTES } from '../lib/extractResumeText.js';

const line = 'Synthetic resume evidence about building reliable software.';

function syntheticDocx(text, size) {
  const entry = Buffer.from('word/document.xml');
  const xml = Buffer.from(`<w:document><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:document>`);
  const compressed = deflateRawSync(xml);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(compressed.length, 18);
  local.writeUInt32LE(xml.length, 22);
  local.writeUInt16LE(entry.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(compressed.length, 20);
  central.writeUInt32LE(size ?? xml.length, 24);
  central.writeUInt16LE(entry.length, 28);
  const trailer = Buffer.alloc(22);
  trailer.writeUInt32LE(0x06054b50);
  trailer.writeUInt16LE(1, 8);
  trailer.writeUInt16LE(1, 10);
  trailer.writeUInt32LE(central.length + entry.length, 12);
  trailer.writeUInt32LE(local.length + entry.length + compressed.length, 16);
  return Buffer.concat([local, entry, compressed, central, entry, trailer]);
}

function syntheticPdf(text) {
  const stream = `BT /F1 12 Tf 40 650 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let document = '%PDF-1.4\n';
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(document.length);
    document += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = document.length;
  document += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) document += `${String(offset).padStart(10, '0')} 00000 n \n`;
  return Buffer.from(document + `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}

test('extracts text from synthetic PDF, DOCX, TXT and Markdown files', async () => {
  assert.equal(await extractResumeText(syntheticPdf(line), 'resume.pdf'), line);
  assert.equal(await extractResumeText(syntheticDocx(line), 'resume.docx'), line);
  assert.equal(await extractResumeText(Buffer.from(line), 'resume.txt'), line);
  assert.equal(await extractResumeText(Buffer.from('# ' + line), 'resume.md'), '# ' + line);
});

test('malformed, empty, oversized and over-budget synthetic documents fail', async () => {
  await assert.rejects(extractResumeText(Buffer.from('invalid'), 'resume.docx'));
  await assert.rejects(extractResumeText(Buffer.from('invalid'), 'resume.pdf'));
  await assert.rejects(extractResumeText(Buffer.from(line), 'resume.doc'));
  await assert.rejects(extractResumeText(Buffer.alloc(0), 'resume.txt'));
  await assert.rejects(extractResumeText(Buffer.alloc(MAX_RESUME_BYTES + 1), 'resume.pdf'));
  await assert.rejects(extractResumeText(syntheticDocx(line, 3_000_000), 'resume.docx'));
  await assert.rejects(extractResumeText(Buffer.from('x'.repeat(12_001)), 'resume.txt'));
});
