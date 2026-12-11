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
 ...['eng','hin','ben'].map(lang=>['@tesseract.js-data/'+lang+'/4.0.0_best_int/'+lang+'.traineddata.gz','lang/'+lang+'.traineddata.gz']),
];
for(const [src,out] of items){const target=join(dest,out);mkdirSync(dirname(target),{recursive:true});copyFileSync(join(modules,src),target);}
for(const lang of ['eng','hin','ben']){
 const trainingLicense=join(modules,'@tesseract.js-data',lang,'LICENSE');
 if(existsSync(trainingLicense))copyFileSync(trainingLicense,join(dest,'LANGUAGE-PACK-'+lang+'-LICENSE'));
}
writeFileSync(join(dest,'NOTICE.txt'),'Tesseract.js 7.0.0 and Tesseract.js-core 7.0.0 (Apache-2.0). See supplied licenses and bundled notices.\nEnglish, Hindi and Bengali models: @tesseract.js-data/{eng,hin,ben} 1.0.0 (packages declare MIT); upstream Tesseract traineddata, Apache-2.0; see https://github.com/tesseract-ocr/tessdata_best and https://github.com/naptha/tesseract.js-data.\nAll versions and integrity digests are locked in tools/mattercount-ocr/package-lock.json.\n');
console.log('vendor-ocr: pinned same-origin browser worker and English, Hindi and Bengali recognition assets copied.');
