// Same offline renderer as the website. JSON on stdin, PDF on stdout.
// Never interpolate document content into executable code or log the payload.
const {buildSync} = require('esbuild');
const {chromium} = require('playwright');
const path = require('node:path');
const fs = require('node:fs');

async function createPdf(input) {
  const root=path.resolve(__dirname,'..');
  const bundle=buildSync({
    entryPoints:[path.join(root,'src/components/documents/renderDocument.ts')],
    format:'iife',globalName:'WecarePrint',bundle:true,write:false,platform:'browser'
  }).outputFiles[0].text;
  const browser=await chromium.launch();
  try {
    const page=await browser.newPage({serviceWorkers:'block'});
    await page.route('**/*',route=>route.request().url()==='https://print.invalid/fonts/InterVariable-4.1.woff2'
      ?route.fulfill({path:path.join(root,'public/fonts/InterVariable-4.1.woff2'),contentType:'font/woff2',headers:{'Access-Control-Allow-Origin':'*'}})
      :route.abort());
    await page.setContent('<!doctype html><html><head><base href="https://print.invalid/"></head><body></body></html>');
    await page.addScriptTag({content:bundle});
    await page.evaluate(input=>window.WecarePrint.renderDocument(document,input),input);
    return await page.pdf({preferCSSPageSize:true,printBackground:true});
  } finally {await browser.close();}
}
module.exports={createPdf};
if(require.main===module){
  createPdf(JSON.parse(fs.readFileSync(0,'utf8'))).then(pdf=>process.stdout.write(pdf))
    .catch(error=>{console.error('Document rendering failed:',error.name);process.exitCode=1;});
}
