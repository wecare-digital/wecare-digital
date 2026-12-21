// Keep website exports and offline jobs on the same source. Run without a browser in CI.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const web = 'src/components/documents/DocumentPrint.tsx';
const cli = 'scripts/render-document.cjs';
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
assert.match(read(web), /from ['"]\.\/renderDocument['"]/);
assert.match(read(web), /await renderDocument\(doc,\s*props\)/);
assert.match(read(cli), /src\/components\/documents\/renderDocument\.ts/);
assert.match(read(cli), /WecarePrint\.renderDocument\(/);
assert.match(read('document_layout.py'), /render-document\.cjs/);
assert.match(read('scripts/visa/fulfil.py'), /return document_layout\.render\(document\)/);

// Catch common bypasses in application code. PDF readers and original file downloads are allowed.
const violations = [];
function scan(dir) {
  for (const item of fs.readdirSync(path.join(root, dir), {withFileTypes:true})) {
    const file = dir + '/' + item.name;
    if (file === 'amplify/functions/payments/invoice-engine') continue;
    if (item.isDirectory()) {
      if (!['node_modules', '__pycache__', '.venv'].includes(item.name)) scan(file);
      continue;
    }
    if (!item.isFile() || !/\.(?:[cm]?[jt]sx?|py)$/.test(file)) continue;
    if ([web, cli, 'scripts/check_document_source.cjs'].includes(file)) continue;
    const code = read(file);
    if (/\.(?:print|pdf|printToPDF)\s*\(|\bPDFDocument\.create\s*\(|\b(?:from|import)\s+['"]?(?:reportlab|fpdf|weasyprint|jspdf|pdfkit|pdfmake)\b|render-document\.cjs/.test(code)) {
      violations.push(file);
    }
  }
}
for (const dir of ['src', 'amplify/functions', 'scripts']) scan(dir);
assert.deepEqual(violations, [], 'Route PDF exports through DocumentPrint or document_layout.render: '+violations.join(', '));
console.log('Shared document source verified for browser and Python exports.');
