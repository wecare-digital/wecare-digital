import assert from 'node:assert/strict';

/** Provider-free regression of the actual exported legal/auth pages.
 * No real voice recognition, login, OTP, request or payment is initiated. */
export async function verifyAuthLegalControls (contextFor, origin) {
  const profiles = [160, 240, 280, 390, 768, 1440].map(width => ({
    width, height: 800, touch: width < 1024,
  }));
  for (const device of profiles) {
    const context = await contextFor(device, 'reduce');
    try {
      // Render the real accessory even on browser builds without a speech
      // implementation. The fixture must never start voice capture.
      await context.addInitScript(() => {
        Object.defineProperty(window, 'SpeechRecognition', {
          configurable: true,
          value: class {
            start () { throw new Error('Voice capture forbidden in QA'); }
            stop () {}
            abort () {}
          },
        });
      });
      for (const [path, query] of [['/terms/', 'refund'], ['/privacy/', 'personal data']]) {
        const page = await context.newPage();
        try {
          const response = await page.goto(origin + path, {waitUntil: 'load'});
          assert.ok(response?.ok(), path + ' exported response');
          await page.evaluate(() => document.fonts.ready);
          const input = page.locator('.lgd-search-field > input[type="search"]');
          const mic = page.locator('.lgd-search-field > button.voice-search-mic');
          const clear = page.locator('.lgd-search-field > button.public-search-clear');
          await mic.waitFor({state:'visible'});
          const geometry = async label => {
            const g = await input.evaluate(el => {
              const frame = el.parentElement.getBoundingClientRect();
              const r = el.getBoundingClientRect();
              const actions = [...el.parentElement.querySelectorAll('button.public-search-clear, button.voice-search-mic')]
                .filter(b => b.getClientRects().length).map(b => b.getBoundingClientRect());
              return {
                inputWidth:r.width, actions:actions.length,
                row:actions.every(b => Math.abs((b.top+b.bottom-r.top-r.bottom)/2)<=2),
                fits:[r,...actions].every(b=>b.left>=frame.left-1&&b.right<=frame.right+1&&b.top>=frame.top-1&&b.bottom<=frame.bottom+1),
                targets:actions.every(b=>b.width>=44&&b.height>=44),
                shellFits:frame.left>=-1&&frame.right<=innerWidth+1,
              };
            });
            assert.ok(g.inputWidth>0&&g.row&&g.fits&&g.targets&&g.shellFits, label+' '+JSON.stringify(g));
            return g;
          };
          const idle=await geometry(path+' idle '+device.width);
          assert.equal(idle.actions,1);
          await input.fill(query);
          await clear.waitFor({state:'visible'});
          const filled=await geometry(path+' populated '+device.width);
          assert.equal(filled.actions,2);
          await clear.click();
          assert.equal(await input.inputValue(),'');
          assert.ok(await input.evaluate(el=>el===document.activeElement), 'Clear restores input focus');
          await clear.waitFor({state:'hidden'});
          await geometry(path+' cleared '+device.width);
          // Repeat populated geometry in RTL, without making a translation request.
          await page.evaluate(()=>document.documentElement.dir='rtl');
          await input.fill(query);
          await clear.waitFor({state:'visible'});
          await geometry(path+' RTL '+device.width);
          await page.evaluate(()=>document.documentElement.dir='ltr');
          const numbers=await page.locator('.lgd-h2,.lgd-h3').evaluateAll(nodes=>nodes.map(el=>{
            const n=el.querySelector('.lgd-num'), t=el.querySelector('.lgd-heading-text');
            const nr=n.getBoundingClientRect(), tr=t.getBoundingClientRect();
            return {number:n.textContent, fits:n.scrollWidth<=n.clientWidth+1, gap:tr.left-nr.right};
          }));
          assert.equal(numbers.length,path==='/terms/'?66:40);
          assert.ok(numbers.every(n=>n.fits&&n.gap>=7),path+' legal numbering '+JSON.stringify(numbers.filter(n=>!n.fits||n.gap<7)));
          console.log('LEGAL_CONTROL_PASS '+JSON.stringify({path,width:device.width,inputWidth:filled.inputWidth,headings:numbers.length}));
        } finally { await page.close(); }
      }

      if ([280,390,1440].includes(device.width)) {
        const page=await context.newPage();
        try {
          await page.goto(origin+'/',{waitUntil:'load'});
          await page.locator('.nav-trigger').click();
          const input=page.getByRole('searchbox',{name:'Search navigation'});
          await input.waitFor({state:'visible'});
          const frame=page.locator('.nav-search-field');
          assert.equal(await frame.locator('[data-public-field-label]').innerText(),'Search products and services');
          assert.equal(await frame.evaluate(el=>getComputedStyle(el).borderTopColor),'rgba(0, 0, 0, 0)');
          await input.fill('visa');
          const result=page.locator('.nav-results a').first();
          await result.waitFor({state:'visible'});
          assert.match(await result.getAttribute('href'),/elsewhere\/visa/);
          await input.fill('elsewhere');
          const rows=page.locator('.nav-results a');
          await rows.first().waitFor({state:'visible'});
          const geometry=await rows.evaluateAll(nodes=>nodes.map(el=>{
            const r=el.getBoundingClientRect(),title=el.querySelector('.nav-result-title').getBoundingClientRect(),family=el.querySelector('.nav-result-family').getBoundingClientRect(),arrow=el.querySelector('.nav-result-arrow'),a=arrow.getBoundingClientRect();
            return {height:r.height,contained:[title,family,a].every(b=>b.left>=r.left-1&&b.right<=r.right+1&&b.top>=r.top-1&&b.bottom<=r.bottom+1),arrowWidth:a.width,arrowHeight:a.height,radius:getComputedStyle(arrow).borderRadius,top:r.top,bottom:r.bottom};
          }));
          assert.ok(geometry.length>0&&geometry.every((r,i)=>r.height>=48&&r.contained&&r.arrowWidth===44&&r.arrowHeight===44&&r.radius==='12px'&&(!i||r.top>=geometry[i-1].bottom-1)),JSON.stringify(geometry));
          await frame.getByRole('button',{name:'Clear search'}).click();
          assert.equal(await input.inputValue(),'');
          assert.ok(await input.evaluate(el=>el===document.activeElement));
          console.log('V4_V5_NAVIGATION_PASS '+JSON.stringify({width:device.width,rows:geometry.length}));
        } finally {await page.close();}
      }
      // The auth bootstrap is synthetic; there is no real phone number or OTP.
      if ([390,768,1440].includes(device.width)) {
        const page = await context.newPage();
        try {
          await page.route(origin+'/auth/state**', route=>route.request().method()==='GET'
            ? route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({phase:'phone',csrf:'fixture-only'})})
            : route.abort());
          const response = await page.goto(origin+'/auth/',{waitUntil:'load'});
          assert.ok(response?.ok());
          const phone=page.locator('#auth-phone');
          await phone.waitFor({state:'visible'});
          await page.locator('.country-trigger').focus();
          await page.keyboard.press('Tab');
          assert.ok(await phone.evaluate(el=>el===document.activeElement),'Phone reached with keyboard');
          const style=await phone.evaluate(el=>{
            const s=getComputedStyle(el), p=getComputedStyle(el.parentElement);
            return {image:s.backgroundImage,size:s.backgroundSize,outline:s.outlineWidth,shadow:s.boxShadow,wrapperShadow:p.boxShadow};
          });
          assert.match(style.image,/linear-gradient/,'Internal auth focus image survives component CSS');
          assert.equal(style.size,'24px 2px');
          assert.equal(style.outline,'0px');
          assert.equal(style.shadow,'none');
          assert.equal(style.wrapperShadow,'none');
          console.log('AUTH_FOCUS_PASS '+JSON.stringify({width:device.width,style}));
        } finally { await page.close(); }
      }
    } finally { await context.close(); }
  }
}
