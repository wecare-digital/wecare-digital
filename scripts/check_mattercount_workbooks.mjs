import assert from 'node:assert/strict';
import {buildWorkbook,corporateWorkbook,estimateWorkbook} from '../src/lib/mattercount/workbookExport.ts';
import {emptyCorporateForm,buildCorporateReport} from '../src/lib/mattercount/corporateReport.ts';
import {blankEstimate,blankLine,buildEstimate,PREVIEW_FACTORS} from '../src/lib/mattercount/factorEstimate.ts';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const tmp=mkdtempSync(join(tmpdir(),'mc-workbook-'));
try{
 const q=blankEstimate();q.subject='=HYPERLINK("https://example.invalid","not a formula")';q.start='2026-01-01';q.end='2026-12-31';q.boundary='A < B & C';q.rightsConfirmed=true;q.lines=[{...blankLine('L1'),...PREVIEW_FACTORS[0].fields,quantity:'1000',unit:'kWh (gross CV)',geography:'GB',evidence:'Synthetic workbook fixture'}];
 const r=buildEstimate(q);
 writeFileSync(join(tmp,'estimate.xlsx'),estimateWorkbook(r));
 writeFileSync(join(tmp,'corporate.xlsx'),corporateWorkbook(buildCorporateReport(emptyCorporateForm())));
 writeFileSync(join(tmp,'escape.xlsx'),buildWorkbook([{name:'Test',rows:[['=1+1','<tag>','_x000D_','10000000000000000000000000.01']]}]));
 const py=spawnSync('python3',['-c',`import sys, zipfile, xml.etree.ElementTree as E
from pathlib import Path
ns={'s':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
for name,count in [('estimate',2),('corporate',5),('escape',1)]:
 with zipfile.ZipFile(Path(sys.argv[1])/(name+'.xlsx')) as z:
  assert z.testzip() is None
  assert len([n for n in z.namelist() if n.startswith('xl/worksheets/')])==count
  for n in z.namelist():
   x=E.fromstring(z.read(n))
   if n.startswith('xl/worksheets/'):
    assert not x.findall('.//s:f',ns)
    assert all(c.attrib.get('t')=='inlineStr' for c in x.findall('.//s:c',ns))
  data=z.read('xl/worksheets/sheet1.xml').decode()
  if name=='estimate': assert '182.31' in data and 'CALCULATION_ESTIMATE' in data and 'HYPERLINK' in data
  if name=='corporate': assert 'Limitations' in data
  if name=='escape': assert '&lt;tag&gt;' in data and '_x005F_x000D_' in data and '10000000000000000000000000.01' in data
`,tmp],{encoding:'utf8'});
 assert.equal(py.status,0,py.stderr);
 assert.throws(()=>buildWorkbook([{name:'Bad/Sheet',rows:[]}]));
 assert.throws(()=>buildWorkbook([{name:'A',rows:[]},{name:'a',rows:[]}]));
 console.log('MatterCount Excel export archive CRC, OOXML, separate sheets, safe strings and exact values passed.');
}finally{rmSync(tmp,{recursive:true,force:true});}
