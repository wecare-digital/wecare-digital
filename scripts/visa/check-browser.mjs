/** Read-only test on a production export or deployed origin. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import axe from 'axe-core';
const origin=new URL(process.env.PUBLIC_QA_BASE || 'http://127.0.0.1:8788').origin;
const url=origin+'/elsewhere/visa/';
const browser=await chromium.launch({executablePath:process.env.HOME_QA_CHROME,
  ...(process.env.HOME_QA_PROXY?{proxy:{server:process.env.HOME_QA_PROXY}}:{})});
async function page(javaScriptEnabled=true){
  const p=await browser.newPage({javaScriptEnabled,viewport:{width:390,height:844},reducedMotion:'reduce',
    serviceWorkers:'block',ignoreHTTPSErrors:process.env.PUBLIC_QA_SNAPSHOT==='1'});
  await p.route('**/*',r=>{
    const req=r.request();
    if(process.env.HOME_QA_LOGO&&req.url().endsWith('/wecaredigital-192-v1.svg'))return r.fulfill({path:process.env.HOME_QA_LOGO,contentType:'image/svg+xml'});
    return new URL(req.url()).origin===origin&&['GET','HEAD'].includes(req.method())?r.continue():r.abort();
  });
  return p;
}
const findings=[];
try{
  for(const path of ['','singapore/','south-georgia-and-the-south-sandwich-islands/']){
    const p=await page();
    await p.goto(url+path,{waitUntil:'load',timeout:70000});
    await p.waitForTimeout(700);
    await p.addScriptTag({content:axe.source});
    for(const width of [390,1280,160,200,240,280,320,360,375,430,540,720,768,820,960,1024,1440,1920,3840]){
      await p.setViewportSize({width,height:width===160?200:844});
      await p.waitForTimeout(100);
      if(process.env.PUBLIC_QA_OUTPUT&&[160,320,390,1280].includes(width))
        await p.screenshot({path:process.env.PUBLIC_QA_OUTPUT+'/'+(path.split('/')[0]||'index')+width+'.png'});
      const issues=await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('main h1,main h2,main article,main [data-public-search-field],main button,main nav, main a')].filter(el=>{
        const r=el.getBoundingClientRect();
        return r.width>0&&(r.left< -1||r.right>innerWidth+1||el.scrollWidth>el.clientWidth+2);
      }).map(el=>[el.tagName,el.className,el.clientWidth,el.scrollWidth]).slice(0,4));
      if(issues.length)findings.push([path,width,issues]);
      if(width===390||width===1280){
        if(path){
          const [kit,order,guide]=await Promise.all(['main section:first-of-type','section[aria-label="Order your guide"]','section[aria-labelledby="before-you-apply"]'].map(selector=>p.locator(selector).first().boundingBox()));
          assert.ok(kit.x<width*0.15 && [order,guide].every(box=>Math.abs(box.x-kit.x)<2),path+' left alignment at '+width);
          assert.ok(order.y>=kit.y+kit.height-1 && guide.y>=order.y+order.height-1,path+' single column at '+width);
        }
        for(const selector of ['details.wc-policy','.ps-kicker','footer.ft-footer']){
          const element=p.locator(selector);
          assert.equal(await element.count(),1,path+' '+selector);
          assert.ok(await element.isVisible(),path+' '+selector+' at '+width);
        }
        const violations=await p.evaluate(async()=> (await window.axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})).violations.map(v=>[v.id,v.nodes[0].target]));
        if(violations.length)findings.push([path,width,violations]);
      }
    }
    await p.close();
    console.log('Layout',path,JSON.stringify(findings.filter(row=>row[0]===path)));
  }
  for(const scripting of [false,true]){
    const p=await page(scripting);
    await p.goto(url,{waitUntil:'load',timeout:70000});
    const directory=p.locator('#guide-directory');
    assert.equal(await directory.locator('a').count(),250);
    await directory.locator('summary').first().click();
    await directory.locator('summary').filter({hasText:/^Z /}).click();
    const z=directory.locator('a[href$="/zimbabwe/"]');
    await z.click();await p.waitForURL(url+'zimbabwe/');
    console.log('Direct guide',scripting);
    if(!scripting){await p.close();continue;}
    await p.goBack();await p.waitForTimeout(800);
    assert.ok(await z.evaluate(el=>document.activeElement===el));
    await directory.locator('summary').first().click();
    const pager=p.getByRole('navigation',{name:'Destinations',exact:true});
    await pager.getByLabel('Next page').click();
    assert.match(await pager.innerText(),/5\s*–\s*8/);
    await pager.getByLabel('Previous page').click();
    await p.getByLabel('Sort destinations',{exact:true}).click();
    await p.getByRole('option',{name:'A-Z',exact:true}).click();
    await p.getByLabel('Filter by continent',{exact:true}).click();
    await p.getByRole('option',{name:'Asia',exact:true}).click();
    const input=p.locator('#visa-search');
    await p.getByText('Enter manually',{exact:true}).click();
    const manual=p.locator('#visa-manual');
    await manual.fill('zz-no-such-country');await p.getByText(/No destinations found/).waitFor();
    await manual.press('Escape');assert.equal(await input.inputValue(),'');
    await input.fill('EVD1F093');assert.equal(await manual.inputValue(),'EVD1F093');
    await input.press('Enter');
    assert.ok(await p.getByRole('region',{name:'Destination results'}).evaluate(el=>el===document.activeElement));
    const sg=p.getByRole('link',{name:'Open Singapore',exact:true});
    await sg.click();await p.waitForURL(url+'singapore/');
    const tourist=p.getByRole('tab',{name:/^Tourist/});
    await tourist.waitFor();
    assert.equal(await tourist.getAttribute('aria-selected'),'true');
    for(const name of ['Work','Tourist','Work']){
      const tab=p.getByRole('tab',{name:new RegExp('^'+name)});
      await tab.click();assert.equal(await tab.getAttribute('aria-selected'),'true');
      const guidance=p.locator('#visa-order [data-purpose-check]');
      assert.equal(await guidance.getAttribute('data-purpose-check'),name);
      assert.match(await guidance.innerText(),name==='Work'?/Before working in Singapore/:/For a visit to Singapore/);
    }
    for(const name of ['Which documents may be required?','What are the fees and processing times?','Where can an application be submitted?','Is filing included in the kit?','How is the guide delivered?']){
      const summary=p.locator('summary').filter({hasText:name});
      await summary.click();assert.ok(await summary.evaluate(el=>el.parentElement.open));
    }
    const sources=p.getByRole('region',{name:'Official sources'});
    for(const href of [
      'https://www.ica.gov.sg/information-and-e-services/entry-and-departure/entering-singapore/entry-requirements',
      'https://www.ica.gov.sg/enter-transit-depart/transiting-singapore',
      'https://www.mom.gov.sg/passes-and-permits',
    ])assert.ok(await sources.locator(`a[href="${href}"]`).isVisible(),href);
    await p.getByText(/Singapore work guide in Vault/).waitFor();
    await tourist.click();
    await p.getByText(/Singapore tourist guide in Vault/).waitFor();
    await p.goBack();await p.waitForTimeout(800);
    assert.equal(await input.inputValue(),'EVD1F093');assert.ok(await sg.evaluate(el=>document.activeElement===el));
    await p.getByRole('button',{name:'Reset filters'}).click();
    assert.equal(await input.inputValue(),'');assert.match(await pager.innerText(),/250/);
    await p.goto(url+'france/');
    await p.getByText(/Guide review pending/).waitFor();
    await p.getByRole('link',{name:'Check requirements before ordering'}).click();
    await p.waitForURL(url+'france/#before-you-apply');
    await p.locator('summary').filter({hasText:'Where can an application be submitted?'}).click();
    assert.ok(await sources.locator('a[href="https://www.mea.gov.in/indian-mission-abroad"]').isVisible());
    assert.ok(await sources.locator('a[href^="https://idprotocolmea.gov.in/"]').first().isVisible());
    assert.match(await p.locator('meta[name="robots"]').getAttribute('content'),/^index, follow(?:,|$)/);
    console.log('Search, sorting, continent, reset, pagination, Back focus, tabs, official source and disclosures passed');
    await p.close();
  }
  assert.deepEqual(findings,[]);
}finally{await browser.close();}
