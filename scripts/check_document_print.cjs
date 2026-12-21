// Offline regression check. Run from the repository root with Playwright Chromium.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { buildSync } = require('esbuild');

async function check() {
  const bundle = buildSync({
    entryPoints: ['src/components/documents/DocumentPrint.tsx'],
    bundle: true, format: 'iife', globalName: 'PrintUI', write: false,
  }).outputFiles[0].text;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/') return route.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'});
      if (url.pathname === '/fonts/InterVariable-4.1.woff2') return route.fulfill({path:'public'+url.pathname});
      return route.abort();
    });
    await page.goto('https://print.invalid/');
    await page.addScriptTag({content:bundle});
    await page.evaluate(() => {
      document.body.innerHTML = '<article class="gl-report"><h2>Energy review</h2><p>SYNTHETIC</p><h3>Meter readings</h3><table><thead><tr><th>Meter</th><th>Reading</th></tr></thead><tbody></tbody></table><p>End of record</p><div class="gl-no-print">PRIVATE<input value="PRIVATE"><button>Print</button></div></article>';
      for (let i=0; i<90; i++) {
        const row=document.querySelector('tbody').insertRow();
        row.insertCell().textContent='Meter '+i;
        row.insertCell().textContent=i+' kWh';
      }
      const append=document.body.appendChild.bind(document.body);
      document.body.appendChild = el => {
        append(el);
        if (el.tagName==='IFRAME') el.contentWindow.print=()=>{window.printed=true;};
        return el;
      };
      document.querySelector('button').addEventListener('click',window.PrintUI.printReport);
      document.querySelector('button').click();
    });
    await page.waitForFunction(()=>window.printed,null,{timeout:10000});
    const frame=page.frames()[1];
    const rows=await frame.locator('tbody tr td:first-child').allTextContents();
    assert.deepEqual(rows,Array.from({length:90},(_,i)=>'Meter '+i));
    const body=await frame.locator('body').innerText();
    assert(!body.includes('PRIVATE') && body.includes('SYNTHETIC') && body.includes('End of record'));
    const pages=await frame.locator('main').count();
    assert(pages>1);
    assert.equal(await frame.locator('footer img').count(),pages);
    assert.equal(await frame.locator('thead').count(),await frame.locator('table').count());
    assert(await frame.evaluate(()=>Array.from(document.querySelectorAll('main')).every(main=>
      main.querySelector('article').lastElementChild.getBoundingClientRect().bottom <
      main.querySelector('footer').getBoundingClientRect().top)));
    console.log('Report passed. All 90 rows preserved across',pages,'pages.');
  } finally { await browser.close(); }
}
check().catch(error=>{console.error(error);process.exitCode=1;});
