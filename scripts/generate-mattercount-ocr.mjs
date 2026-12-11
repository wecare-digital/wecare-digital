// Reproducible local OCR assets. No remote OCR or CDN is used in the browser.
import { spawnSync } from 'node:child_process';
import { mkdirSync, copyFileSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const prefix=join(root,'tools','mattercount-ocr');
const install=spawnSync(process.platform==='win32'?'npm.cmd':'npm',['ci','--prefix',prefix,'--ignore-scripts','--no-audit','--no-fund'],{stdio:'inherit',shell:process.platform==='win32'});
if(install.status!==0)throw Error('Pinned local OCR dependency installation failed.');
const dest=join(root,'public','vendor','mattercount-ocr','7.0.0');
rmSync(dest,{recursive:true,force:true});mkdirSync(dest,{recursive:true});
const modules=join(prefix,'node_modules');
const items=[
 ['tesseract.js/dist/tesseract.min.js','tesseract.min.js'],
 ['tesseract.js/dist/worker.min.js','worker.min.js'],
 ['tesseract.js/dist/tesseract.min.js.LICENSE.txt','tesseract.min.js.LICENSE.txt'],
 ['tesseract.js/dist/worker.min.js.LICENSE.txt','worker.min.js.LICENSE.txt'],
 ['tesseract.js/LICENSE.md','TESSERACT-JS-LICENSE.md'],
 ['tesseract.js-core/LICENSE','TESSERACT-CORE-LICENSE'],
 ['tesseract.js-core/tesseract-core-lstm.wasm.js','core/tesseract-core-lstm.wasm.js'],
 ['tesseract.js-core/tesseract-core-lstm.wasm','core/tesseract-core-lstm.wasm'],
 ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz','lang/eng.traineddata.gz'],
];
for(const [src,out] of items){const target=join(dest,out);mkdirSync(dirname(target),{recursive:true});copyFileSync(join(modules,src),target);}
const trainingLicense=join(modules,'@tesseract.js-data','eng','LICENSE');
if(existsSync(trainingLicense))copyFileSync(trainingLicense,join(dest,'LANGUAGE-PACK-LICENSE'));
writeFileSync(join(dest,'NOTICE.txt'),'Tesseract.js 7.0.0 and Tesseract.js-core 7.0.0 (Apache-2.0). See supplied licenses and bundled notices.\nEnglish model: @tesseract.js-data/eng 1.0.0 (package declares MIT); upstream Tesseract traineddata, Apache-2.0; see https://github.com/tesseract-ocr/tessdata_best and https://github.com/naptha/tesseract.js-data.\nAll versions and integrity digests are locked in tools/mattercount-ocr/package-lock.json.\n');
console.log('vendor-ocr: pinned same-origin browser worker and English recognition assets copied.');
