#!/usr/bin/env node
// Read-only targeted navigation style and scroll regression on exact export or approved preview.
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
assert.ok(process.env.PUBLIC_QA_BASE,'Set PUBLIC_QA_BASE');
const origin=new URL(process.env.PUBLIC_QA_BASE);
const output=process.env.PUBLIC_QA_OUTPUT;
if(output)mkdirSync(output,{recursive:true});
const {chromium}=await import('playwright');
const browser=await chromium.launch();
const waitForBackground=(page,selector,color)=>page.waitForFunction(({selector,color})=>{
  const element=document.querySelector(selector);
  return element && getComputedStyle(element).backgroundColor===color;
},{selector,color},{timeout:3000});
let cueChecks=0;

/* Local synthetic cart quantities only. No checkout or external write. */
async function writeSyntheticCart(page,quantity){
  await page.evaluate(n=>{
    const key='wecare.cart.v1';
    // Known catalogue variant from the synthetic checkout fixture; geometry only.
    const productId='24fa0f39-330b-5365-b7eb-9caf27ad37f1',variantId='CNT5Q2M8';
    if(n===0)localStorage.removeItem(key);
    else localStorage.setItem(key,JSON.stringify([{productId,variantId,ref:productId+':'+variantId,slug:'contribute',name:'Synthetic count',formattedPrice:'',quantity:n}]));
    window.dispatchEvent(new CustomEvent('wecare:cart-changed'));
  },quantity);
}

async function verifyCartCount(page,cart){
  const digit=cart.locator('.hdr-cart-n');
  await page.waitForFunction(()=>document.querySelector('.hdr-cart')?.getAttribute('aria-label')==='Shopping Bag, empty');
  await digit.waitFor({state:'detached'});
  const start=await cart.boundingBox();
  assert.ok(start&&start.width>=44&&start.height>=44,'Cart preserves its interaction target');
  const assertCount=async(quantity,label)=>{
    await digit.waitFor({state:'visible'});
    await page.waitForFunction(expected=>document.querySelector('.hdr-cart .hdr-cart-n')?.textContent===expected,label);
    await page.evaluate(()=>document.fonts.ready);
    assert.equal(await cart.getAttribute('aria-label'),'Shopping Bag, '+quantity+(quantity===1?' item':' items'));
    for(const dir of ['ltr','rtl']){
      await page.evaluate(dir=>document.documentElement.dir=dir,dir);
      const geometry=await digit.evaluate(el=>{
        const hit=el.closest('.hdr-cart'),svg=hit.querySelector('svg');
        const b=el.getBoundingClientRect(),a=hit.getBoundingClientRect(),g=svg.getBoundingClientRect();
        const s=getComputedStyle(el),ctx=document.createElement('canvas').getContext('2d');
        ctx.font=s.fontWeight+' '+s.fontSize+' '+s.fontFamily;
        const m=ctx.measureText(el.textContent||'');
        // The bottom of the shared bag's internal handle is SVG y=-400.
        const vb=svg.viewBox.baseVal,handleBottom=g.top+(-400-vb.y)*g.height/vb.height;
        const target=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);
        return {
          fits:b.left>=a.left-.5&&b.right<=a.right+.5&&b.top>=a.top-.5&&b.bottom<=a.bottom+.5,
          handleClear:b.top>=handleBottom-.5,
          inViewport:b.left>=0&&b.right<=innerWidth&&b.top>=0&&b.bottom<=innerHeight,
          textFits:m.width<=b.width-2&&m.actualBoundingBoxAscent+m.actualBoundingBoxDescent<=b.height-2,
          clickable:target!==null&&hit.contains(target),
          fontSize:s.fontSize,color:s.color,background:s.backgroundColor,direction:s.direction,
          height:b.height,hidden:el.getAttribute('aria-hidden'),noTranslate:el.getAttribute('data-wc-no-translate')
        };
      });
      assert.ok(geometry.fits&&geometry.handleClear&&geometry.inViewport&&geometry.textFits&&geometry.clickable,
        'Readable badge inside hit target and viewport, clear of handle: '+JSON.stringify({label,dir,geometry}));
      assert.equal(geometry.fontSize,'12px');
      assert.equal(geometry.color,'rgb(26, 26, 26)');
      assert.equal(geometry.background,'rgb(209, 244, 112)');
      assert.equal(geometry.direction,'ltr');
      assert.equal(geometry.height,18);
      assert.equal(geometry.hidden,'true');
      assert.equal(geometry.noTranslate,'true');
      const hit=await cart.boundingBox();
      assert.equal(hit.width,start.width,'Count must not enlarge the hit target');
      assert.equal(hit.height,start.height,'Count must not change header height');
    }
    await page.evaluate(()=>document.documentElement.dir='ltr');
  };
  // Add, increase through digit boundaries, cross the visual cap, then decrease.
  for(const [quantity,label] of [[1,'1'],[9,'9'],[10,'10'],[99,'99'],[100,'99+'],[1,'1']]){
    await writeSyntheticCart(page,quantity);
    await assertCount(quantity,label);
    if(output&&quantity===100)await page.screenshot({path:join(output,'cart-count-'+await page.evaluate(()=>innerWidth)+(new URL(page.url()).pathname==='/'?'-home':'-shop')+'.png')});
  }
  // A real storage event from a second tab must update the first without reload.
  if(await page.evaluate(()=>innerWidth)===1440&&new URL(page.url()).pathname==='/'){
    const peer=await page.context().newPage();
    try{
      await peer.goto(new URL('/',origin).href,{waitUntil:'domcontentloaded'});
      await writeSyntheticCart(peer,10);
      await assertCount(10,'10');
      await writeSyntheticCart(peer,0);
      await digit.waitFor({state:'detached'});
      assert.equal(await cart.getAttribute('aria-label'),'Shopping Bag, empty');
    }finally{await peer.close();}
  }
  await writeSyntheticCart(page,0);
  await digit.waitFor({state:'detached'});
  assert.equal(await cart.getAttribute('aria-label'),'Shopping Bag, empty');
  console.log('Cart count PASS',await page.evaluate(()=>innerWidth),new URL(page.url()).pathname);
}

try{
  for(const width of [1440,900,844,768,720,430,390,360,344,320,280,160]){
    const context=await browser.newContext({viewport:{width,height:900},hasTouch:width<=1024,reducedMotion:'reduce',ignoreHTTPSErrors:process.env.PUBLIC_QA_SNAPSHOT==='1',serviceWorkers:'block'});
    await context.route('**/*',route=>{
      const req=route.request(), url=new URL(req.url());
      if(!['GET','HEAD'].includes(req.method())||url.origin!==origin.origin)return route.abort();
      return route.continue();
    });
    try{
      const page=await context.newPage();
      for(const route of ['/','/shop/']){
        await page.goto(new URL(route,origin).href,{waitUntil:'domcontentloaded'});
        await page.mouse.move(0,0);
        const brand=page.locator('header .brand-lockup.public-header');
        const mark=brand.locator('img');
        assert.equal(await mark.getAttribute('width'),'192');
        assert.equal(await mark.getAttribute('height'),'192');
        assert.equal(await mark.evaluate(el=>getComputedStyle(el).height),width<=169?'44px':width<=340?'54px':width<=767?'58px':'64px');
        const wordmark=brand.locator('.brand-copy');
        if(width<=274)await wordmark.waitFor({state:'hidden'});
        else assert.equal(await wordmark.locator(':scope > span').first().evaluate(el=>getComputedStyle(el).fontSize),width<=340?'21px':width<=767?'22px':'24px');
        if(origin.origin==='https://wecare.digital'){
          await page.waitForFunction(()=>{const el=document.querySelector('header .brand-lockup.public-header img');return el?.complete&&el.naturalWidth===192&&el.naturalHeight===192;});
          assert.equal(await mark.getAttribute('src'),'https://wecare.digital/get/o/stream/media/m/wecaredigital-192-v1.svg');
        }
        const trigger=page.locator('.nav-trigger');
        const nav=page.getByRole('navigation',{name:'Public navigation'});
        assert.equal(await trigger.evaluate(el=>getComputedStyle(el).borderRadius),'10px');
        const cart=page.locator('.hdr-cart');
        // 160px is an extreme zoom stress case for navigation, not a supported device width.
        if(width>=280)await verifyCartCount(page,cart);
        const readHeader=el=>{const s=getComputedStyle(el);return {background:s.backgroundColor,radius:s.borderRadius,color:s.color,border:s.borderTopWidth};};
        assert.deepEqual(await cart.evaluate(readHeader),{background:'rgba(0, 0, 0, 0)',radius:'10px',color:'rgb(26, 26, 26)',border:'0px'},'Cart idle: no fill or border');
        if(width===1440){
          await trigger.hover();
          await waitForBackground(page,'.nav-trigger','rgb(209, 244, 112)');
          const menuHover=await trigger.evaluate(readHeader);
          assert.equal(menuHover.radius,'13px','original trigger hover radius');
          assert.equal(menuHover.background,'rgb(209, 244, 112)','strong brand lime menu hover');
          await cart.hover();
          await waitForBackground(page,'.hdr-cart',menuHover.background);
          const cartHover=await cart.evaluate(readHeader);
          assert.equal(cartHover.background,menuHover.background,'Cart and menu hover surfaces match');
          assert.equal(cartHover.radius,menuHover.radius,'Cart and menu hover radii match');
          assert.equal(cartHover.color,'rgb(26, 26, 26)');
          await page.mouse.move(0,0);
          await waitForBackground(page,'.hdr-cart','rgba(0, 0, 0, 0)');
          assert.equal(await cart.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)','Cart returns to transparent');
        }
        await trigger.click();
        await nav.waitFor({state:'visible'});
        const readIcon=svg=>({viewBox:svg.getAttribute('viewBox'),d:svg.querySelector('path').getAttribute('d')});
        const shopIcon=nav.locator('a[href="/shop/"] .nav-row-icon').first();
        const cartIcon=cart.locator('.hdr-cart-glyph svg');
        assert.deepEqual(await cartIcon.evaluate(readIcon),await shopIcon.evaluate(readIcon),'Cart uses the exact menu Shop artwork');
        assert.equal(await cartIcon.evaluate(el=>getComputedStyle(el).width),'36px','header icon retains its size');

        await page.waitForFunction(()=>document.querySelector('.nav-dropdown')?.hasAttribute('data-nav-tight'));
        const tight=await page.locator('.nav-dropdown').getAttribute('data-nav-tight')==='true';
        assert.equal(await nav.evaluate(el=>getComputedStyle(el).borderRadius),tight?'14px':'24px','original panel radius');
        assert.equal(await nav.locator('.nav-item:visible').first().evaluate(el=>getComputedStyle(el).borderRadius),'13px','original row radius');
        const search=nav.getByRole('searchbox',{name:'Search navigation'});
        assert.equal(await search.evaluate(el=>getComputedStyle(el).borderRadius),'999px','search-only radius');
        const group=nav.locator('.nav-group-link:visible').first();
        if(await group.count()){
          await page.mouse.move(0,0);
          assert.equal(await group.evaluate(el=>getComputedStyle(el).borderRadius),'8px','original group heading radius');
        }
        const scroll=nav.locator('.nav-products-scroll');
        const overflows=await scroll.evaluate(el=>el.scrollHeight>el.clientHeight+1);
        if(overflows){
          const cue=nav.locator('.nav-products-more');
          await cue.waitFor({state:'visible',timeout:5000});
          // Scrolling the outer panel to reveal the cue must not move the inner list.
          await cue.scrollIntoViewIfNeeded();
          await page.mouse.move(0,0);
          const style=await cue.evaluate(el=>{
            const s=getComputedStyle(el),svg=el.querySelector('svg'),v=getComputedStyle(svg),r=el.getBoundingClientRect(),m=new DOMMatrix(v.transform);
            return {radius:s.borderRadius,background:s.backgroundColor,width:r.width,height:r.height,fill:v.fill,iconWidth:v.width,d:svg.querySelector('path').getAttribute('d'),viewBox:svg.getAttribute('viewBox'),rotation:[m.a,m.b,m.c,m.d]};
          });
          const row=await nav.locator('.nav-row-chevron').first().evaluate(svg=>({d:svg.querySelector('path').getAttribute('d'),viewBox:svg.getAttribute('viewBox'),fill:getComputedStyle(svg).fill}));
          assert.equal(style.radius,'50%');
          assert.equal(style.background,'rgb(209, 244, 112)');
          assert.ok(style.width>=44&&style.height>=44);
          assert.equal(style.iconWidth,'24px');
          assert.equal(style.fill,row.fill);
          assert.equal(style.d,row.d,'common double-chevron path');
          assert.equal(style.viewBox,row.viewBox);
          assert.deepEqual(style.rotation.map(n=>Math.round(n)),[0,1,-1,0],'double chevron points down');
          if(output)await page.screenshot({path:join(output,'menu-'+width+(route==='/'?'-home':'-shop')+'.png')});
          const before=await scroll.evaluate(el=>el.scrollTop);
          await cue.click();
          await page.waitForFunction(previous=>document.querySelector('.nav-products-scroll').scrollTop>previous,before);
          cueChecks++;
          if(width<=1024){
            await scroll.evaluate(el=>{el.scrollTop=el.scrollHeight;});
            const hidden=nav.locator('.nav-products-cue-row.is-hidden');
            await hidden.waitFor({state:'attached',timeout:5000});
            assert.equal(await hidden.evaluate(el=>el.getBoundingClientRect().height),0,'Hidden cue must not reserve a blank row on any public route');
            assert.equal(await nav.locator('.nav-cols').evaluate(el=>getComputedStyle(el).rowGap),'4px');
            await scroll.evaluate(el=>{el.scrollTop=0;});
            await cue.waitFor({state:'visible',timeout:5000});
          }
        }
        // Compare the entire shared menu scale on both routes, not just the
        // first link. Preserve the 160px reflow and desktop controls.
        const menuType=await nav.evaluate(el=>{
          const visible=selector=>[...el.querySelectorAll(selector)].filter(n=>n.getClientRects().length);
          const sizes=selector=>[...new Set(visible(selector).map(n=>getComputedStyle(n).fontSize))];
          const fonts=visible('.nav-item').map(n=>getComputedStyle(n).fontFamily);
          return {rows:sizes('.nav-item'),groups:sizes('.nav-group-label'),
            search:sizes('.nav-search'),fonts};
        });
        const normalMobile=width>=280&&width<=1024;
        const expected=normalMobile?(width<=340?'20px':'22px'):(width<=340?'18px':'19px');
        assert.deepEqual(menuType.rows,[expected],'All visible navigation rows use the shared scale: '+route);
        assert.deepEqual(menuType.groups,[normalMobile?'17px':'15px'],'Navigation group scale: '+route);
        assert.deepEqual(menuType.search,[normalMobile?'18px':'16px'],'Navigation search scale: '+route);
        assert.ok(menuType.fonts.every(font=>font.includes('Inter')),'Navigation retains Inter');
        if(output)await page.screenshot({path:join(output,'unified-menu-'+width+(route==='/'?'-home':'-shop')+'.png')});
        // Contact is a section toggle, just like Legal Stuff.
        const contact=nav.getByRole('button',{name:'Contact',exact:true});
        const contactId=await contact.getAttribute('aria-controls');
        assert.ok(contactId,'Contact toggle controls its submenu');
        const contactPanel=nav.locator('[id="'+contactId+'"]');
        const contactLink=contactPanel.getByRole('link',{name:'Contact us',exact:true});
        assert.equal(await contact.getAttribute('aria-expanded'),'false');
        await contactPanel.waitFor({state:'hidden'});
        await contact.click();
        assert.equal(await contact.getAttribute('aria-expanded'),'true');
        await contactLink.waitFor({state:'visible'});
        assert.equal(await contactLink.getAttribute('href'),'/contact/');
        assert.equal(await contactLink.evaluate(el=>getComputedStyle(el).fontSize),expected,'Nested link uses the same scale as every menu row');
        await contact.press('Space');
        assert.equal(await contact.getAttribute('aria-expanded'),'false');
        await contactPanel.waitFor({state:'hidden'});
        await search.focus();
        await search.press('Escape');
        await nav.waitFor({state:'hidden'});
        assert.equal(await trigger.getAttribute('aria-expanded'),'false');
        console.log('Navigation PASS',width,route);
      }
    }finally{await context.close();}
  }
  assert.ok(cueChecks>0,'At least one overflowing Products rail must exercise the common arrow');
}finally{await browser.close();}
