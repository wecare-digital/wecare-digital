/**
 * Actual connected Nano Climate reference layout (not the retired equal-column
 * dashboard). The immutable export has no provider key: assert its real
 * no-data surface. Live observation injects only local reading fixtures.
 * The existing release geometry check independently exercises forecast CSS
 * at all seven widths and RTL; here use the actual React-rendered controls.
 */
import { classifyClimateMapObservation } from './public_acceptance_contracts.mjs';
import { inspectMapProviderPresentation, inspectClimateSourceRemarks } from './public_provider_presentation_audit.mjs';

export async function auditNanoClimate({page,profile,climateFixture,result}) {
  const region=page.getByRole('region',{name:'Nano Climate conditions',exact:true});
  const exemption=(await region.getAttribute('data-google-attribution-exemption'))==='true';
  const current=region.locator('#vl-live-current-readings');
  const map=region.getByRole('complementary',{name:'Location map',exact:true});
  const tabs=region.getByRole('tablist',{name:'Air or weather details',exact:true});
  const air=tabs.getByRole('tab',{name:'Air',exact:true});
  const weather=tabs.getByRole('tab',{name:'Weather',exact:true});
  const fail=message=>result.failures.push(message);
  const check=(condition,message)=>{if(!condition)fail(message);};
  const evidence={readingMode:climateFixture?'isolated-browser-fixture':'provider-free-export',modes:[],map:'not-exercised'};
  result.climateReference=evidence;
  if(await region.locator('[data-nc-map-overlay="true"]').count()){
    const overlay=region.locator('[data-nc-map-overlay="true"]');
    await overlay.waitFor({state:'visible',timeout:15000});
    const wxCard=overlay.getByRole('article',{name:'Weather',exact:true});
    await wxCard.waitFor({state:'visible',timeout:10000});
    const tapCheck=await overlay.evaluate(root=>{
      const undersized=[...root.querySelectorAll('button')].filter(b=>{
        const s=getComputedStyle(b);
        if(s.display==='none'||s.visibility==='hidden')return false;
        const r=b.getBoundingClientRect();
        return r.width>0&&r.height>0&&(r.width<43.5||r.height<43.5);
      });
      return undersized.map(b=>`${b.textContent?.trim()||b.getAttribute('aria-label')}:${Math.round(b.getBoundingClientRect().width)}x${Math.round(b.getBoundingClientRect().height)}`);
    });
    check(!tapCheck.length,'Undersized overlay tap targets: '+tapCheck.join(', '));
    const credits=await overlay.evaluate(inspectClimateSourceRemarks);
    evidence.providerRemarks=[credits];
    if(exemption)check((await overlay.locator('.vl-live-place-credit,.ui-location-credit,.vl-credit-maps').count())===0,'Unexpected Google credit in exempt Climate overlay');
    evidence.modes.push('overlay');
    evidence.map='overlay-verified';
    return;
  }
  await current.waitFor({state:'visible',timeout:15000});
  const verifyForecast=async(mode)=>{
    const forecast=region.locator('#vl-live-'+mode+'-forecast-title').locator('..');
    await forecast.scrollIntoViewIfNeeded();
    if(mode==='weather'){
      const period=forecast.getByRole('group',{name:'Weather forecast period'});
      await period.getByRole('button',{name:'24h',exact:true}).click();
    }
    const grid=forecast.locator('.nc-v13-forecast-layout');
    await grid.waitFor({state:'visible',timeout:25000});
    const issues=await grid.evaluate(el=>{
      const selected=el.querySelector('.nc-v13-selected-forecast'),rail=el.querySelector('.nc-v13-forecast-rail-card'),cards=rail?.querySelector('.nc-v10-forecast-cards');
      if(!selected||!rail||!cards)return ['Forecast reference cards missing'];
      const a=selected.getBoundingClientRect(),b=rail.getBoundingClientRect(),g=el.getBoundingClientRect();
      const mobile=matchMedia('(max-width:640px)').matches;
      const errors=[];
      if(getComputedStyle(el).display!=='grid'||a.left<g.left-2||b.right>g.right+2||!a.width||!b.width)errors.push('Forecast grid escapes its content');
      if(mobile?a.bottom>b.top+2:a.right>b.left+2)errors.push('Forecast columns overlap');
      const buttons=[...cards.querySelectorAll('button')];
      if(buttons.length<2||buttons.filter(x=>x.getAttribute('aria-pressed')==='true').length!==1)errors.push('Forecast selection missing');
      if(buttons.some(x=>x.scrollWidth>x.clientWidth+2||x.scrollHeight>x.clientHeight+2))errors.push('Forecast card content is clipped');
      return errors;
    });
    result.failures.push(...issues);
    const cards=grid.locator('.nc-v10-forecast-cards button');
    await cards.nth(1).click();
    check(await cards.nth(1).getAttribute('aria-pressed')==='true','Forecast card did not select');
    evidence[mode+'Forecast']='synthetic-rendered';
  };
  if(await region.locator('[data-nc-combined=true]').count()){
    const names=['now','forecast','history','details'];
    const tab=id=>region.locator('#nc-tab-'+id);
    const panel=id=>region.locator('#nc-panel-'+id);
    const verifyPanel=async id=>{
      await panel(id).waitFor({state:'visible',timeout:5000});
      for(const key of names){
        const selected=key===id;
        check(await tab(key).getAttribute('aria-selected')===String(selected) &&
          await tab(key).getAttribute('tabindex')===(selected?'0':'-1') &&
          await tab(key).getAttribute('aria-controls')==='nc-panel-'+key &&
          await panel(key).getAttribute('aria-labelledby')==='nc-tab-'+key &&
          await panel(key).isVisible()===selected,'Climate selection mismatch: '+key);
      }
      check(await panel(id).locator('.nc-source-label').isVisible(),'Missing climate source: '+id);
      const issues=await panel(id).evaluate(root=>{
        const cards=[...root.querySelectorAll('.nc-current-air,.nc-current-weather,.nc-current-daylight,.vl-live-side-map,.nc-v13-health,.nc-v13-context')];
        const bounds=root.getBoundingClientRect();
        return cards.flatMap((card,i)=>{
          const r=card.getBoundingClientRect();
          const overlap=cards.slice(0,i).some(other=>{
            const b=other.getBoundingClientRect();
            return Math.min(b.right,r.right)-Math.max(b.left,r.left)>2 && Math.min(b.bottom,r.bottom)-Math.max(b.top,r.top)>2;
          });
          return overlap||!r.height||!r.width||r.left<bounds.left-2||r.right>bounds.right+2||card.scrollWidth>card.clientWidth+2?[card.className]:[];
        });
      });
      check(!issues.length,'Climate card overlap or clipping: '+issues.join(', '));
      evidence.modes.push(id);
    };
    await verifyPanel('now');
    const currentAir=current.locator('.nc-current-air'), currentWeather=current.locator('.nc-current-weather');
    check(await current.locator('.nc-current-daylight').isVisible(),'Missing daylight card');
    check(await current.locator('h2').innerText()==='Air & weather now','Missing combined heading');
    const credits=await region.evaluate(inspectClimateSourceRemarks);
    evidence.providerRemarks=[credits];
    if(climateFixture){
      await currentAir.locator('.nc-v13-scale svg').waitFor({state:'visible'});
      check(['321','24'].includes((await currentAir.locator('.nc-v13-reading-number').innerText()).trim()),'Unexpected synthetic AQI');
      check((await currentAir.innerText()).includes('Dominant pollutant:')&&(await currentAir.innerText()).includes('PM2.5 concentration'),'Missing pollutant information');
      const temp=currentWeather.locator('.nc-v13-reading-number');
      await currentWeather.locator('.vl-v10-range').waitFor({state:'visible'});
      check(/23\s*°C/.test(await temp.innerText()),'Synthetic Celsius temperature missing');
      const units=currentWeather.getByRole('group',{name:'Weather measurement units'});
      await units.getByRole('button',{name:/Imperial units/}).click();
      check(/73\.4\s*°F/.test(await temp.innerText()),'Imperial conversion failed');
      await units.getByRole('button',{name:/Metric units/}).click();
      for(const card of [currentAir,currentWeather])check(await card.locator('.vl-credit-maps').count()===(exemption?0:1),'Reading provider attribution mismatch');
    }else{
      for(const card of [currentAir,currentWeather]){
        check((await card.locator('.nc-v13-reading-number').innerText()).trim()==='—','Unexpected provider-free reading');
        check(/unavailable/i.test(await card.innerText()),'Missing unavailable state');
      }
    }
    await tab('now').press('ArrowRight');
    await verifyPanel('forecast');
    if(climateFixture){await verifyForecast('air');await verifyForecast('weather');}
    await tab('history').click();
    await verifyPanel('history');
    await tab('history').press('Home');
    await verifyPanel('now');
    await tab('now').press('End');
    await verifyPanel('details');
    await map.waitFor({state:'visible',timeout:5000});
    if(climateFixture)check(await region.locator('.nc-v13-dominant').isVisible(),'Missing dominant pollutant card');
  }else{
    await map.waitFor({state:'visible',timeout:15000});
    const layout=await region.evaluate(root=>{
      const grid=root.querySelector('.vl-live-connected-workspace');
      const frame=grid?.querySelector(':scope > .nc-v15-hero-frame');
      const hero=frame?.querySelector('.nc-v13-hero-copy .rh-shell');
      const clock=frame?.querySelector('.nc-v13-hero-clock .vl-clock-group');
      const search=frame?.querySelector('.vl-live-map-search'), location=frame?.querySelector('.vl-live-workspace-location');
      const reading=grid?.querySelector(':scope > .nc-v13-current'), map=grid?.querySelector(':scope > .vl-live-side-map');
      const context=grid?.querySelector(':scope > .nc-v13-context'), guidance=grid?.querySelector(':scope > .nc-v13-health');
      const content=grid?.querySelector(':scope > .vl-live-shell');
      const readout=clock?.querySelector('.vl-clock-readout'), arch=clock?.querySelector('.vl-clock-arch');
      const issues=[];
      if(!grid||!frame||!hero||!clock||!search||!location||!reading||!map||!context||!guidance||!content||!readout||!arch)return ['Missing approved reference layout'];
      const r=el=>el.getBoundingClientRect();
      const within=(a,b)=>a.left>=b.left-2&&a.right<=b.right+2;
      const adjacent=(a,b)=>a.right<=b.left+2||b.right<=a.left+2;
      if(getComputedStyle(grid).display!=='grid'||getComputedStyle(frame).display!=='grid')issues.push('Reference layout is not a grid');
      if(!within(r(hero),r(frame))||!within(r(clock),r(frame))||!within(r(search),r(frame))||r(hero).bottom>r(search).top+2||r(frame).bottom>r(reading).top+2)issues.push('Hero, search, clock or current card overlap');
      if(r(readout).bottom>r(arch).top+2||readout.scrollWidth>readout.clientWidth+2||arch.querySelector('text'))issues.push('Climate Clock readout overlaps solar artwork');
      const b=arch.getBBox(),v=arch.viewBox.baseVal;
      if(b.x<v.x-1||b.y<v.y-1||b.x+b.width>v.x+v.width+1||b.y+b.height>v.y+v.height+1)issues.push('Solar artwork exceeds viewBox');
      const mobile=matchMedia('(max-width:640px)').matches||matchMedia('(horizontal-viewport-segments:2)').matches;
      const cards=[reading,map,guidance,context];
      for(const el of cards){const box=r(el);if(!box.width||!box.height||!within(box,r(grid))||el.scrollWidth>el.clientWidth+2)issues.push('Reference card clipped: '+el.className.split(' ')[0]);}
      if(mobile){for(let i=1;i<cards.length;i++)if(r(cards[i-1]).bottom>r(cards[i]).top+2)issues.push('Mobile reference cards overlap or are out of order');}
      else if(!adjacent(r(reading),r(map))||Math.abs(r(reading).top-r(map).top)>2)issues.push('Desktop reading/map row overlaps or is misaligned');
      if(r(content).top<Math.max(...cards.map(el=>r(el).bottom))-2)issues.push('Details or utilities overlap reference cards');
      const amount=root.querySelector('.nc-v10-amount-line'), input=amount?.querySelector('input'), code=amount?.querySelector('small');
      if(!amount||!input||!code||!within(r(input),r(amount))||!within(r(code),r(amount))||r(input).right>r(code).left+1||getComputedStyle(code).whiteSpace!=='nowrap')issues.push('Currency amount/code clipped or overlapped');
      return issues;
    });
    result.failures.push(...layout);
    const verifyMode=async(mode)=>{
      const selected=mode==='air'?air:weather,inactive=mode==='air'?weather:air;
      await page.waitForFunction(m=>document.querySelector('.vl-live-connected-workspace')?.getAttribute('data-v13-mode')===m,mode);
      check(await selected.getAttribute('aria-selected')==='true'&&await inactive.getAttribute('aria-selected')==='false','Air/Weather selection is not synchronized');
      check(await selected.getAttribute('tabindex')==='0'&&await inactive.getAttribute('tabindex')==='-1','Air/Weather roving focus is incorrect');
      const controls=(await selected.getAttribute('aria-controls')||'').split(/\s+/).filter(Boolean);
      check(controls.includes('vl-live-current-readings'),'Active tab does not control the current readings');
      for(const id of controls)check(await region.locator('[id="'+id+'"]').count()===1,'Invalid active tab panel reference: '+id);
      check(await current.isVisible(),'Current mode panel missing');
      check((await current.locator('h2').innerText()).includes(mode==='air'?'Current air quality':'Current weather'),'Current heading not synchronized');
      const expectedWords=[mode==='air'?'Air':'Weather','Forecast','History','Daylight'];
      const heroWords=(await region.locator('.rh-head .rp-cyc-word').allTextContents()).map(word=>word.trim());
      check(JSON.stringify(heroWords)===JSON.stringify(expectedWords),'Missing mode-aware hero rotation words: '+mode);
      const toggle=region.locator('.rh-head .rp-toggle');
      check(await toggle.count()===1,'Missing headline pause/resume control: '+mode);
      const geometry=await tabs.evaluate(el=>{
        const b=el.getBoundingClientRect(),buttons=[...el.querySelectorAll('[role=tab]')];
        return buttons.length===2&&buttons.every(x=>{const r=x.getBoundingClientRect();return r.width>=44&&r.height>=44&&x.textContent.trim()===x.getAttribute('aria-label')&&!!x.querySelector('svg')&&!!x.title&&r.left>=b.left-1&&r.right<=b.right+1&&x.scrollWidth<=x.clientWidth+1&&x.scrollHeight<=x.clientHeight+1;});
      });
      check(geometry,'Air/Weather toggle overflows or has undersized targets');
      const credits=await region.evaluate(inspectClimateSourceRemarks);
      (evidence.providerRemarks ||= []).push({mode,...credits});
      // Data may not have settled during mode selection; assert presentation after readings below.
      if(exemption)check((await region.locator('.vl-live-place-credit,.ui-location-credit,.vl-credit-maps').count())===0,'Unexpected Google credit in exempt Climate presentation');
      evidence.modes.push(mode);
    };
    const share=region.getByRole('button',{name:'Copy location link',exact:true});
    check(await share.count()===1&&!(await share.textContent())?.trim(),'Expected one icon-only location link control');
    check(!(await region.getByRole('button',{name:'Save location',exact:true}).count())&&!(await region.locator('.nc-location-actions details').count()),'Retired location history controls returned');
    check(!(await map.getByRole('heading',{name:'Map view',exact:true}).count())&&!(await map.getByRole('button',{name:'Load map',exact:true}).count()),'Retired map heading or activation gate returned');
    await verifyMode('air');
    // Make the real lazy map/readings region approach the viewport, not a
    // synthetic DOM copy of legacy gauges.
    await map.scrollIntoViewIfNeeded();
    if(climateFixture){
      const number=current.locator('.nc-v13-reading-number');
      await number.waitFor({state:'visible',timeout:20000});
      if(exemption)check((await current.locator('.vl-credit-maps').count())===0,'Exempt Air reading shows Google source credit');
      else check(await current.locator('.vl-credit-maps').isVisible(),'Visible Air Quality source attribution missing');
      check((await number.innerText()).trim()==='321'||(await number.innerText()).trim()==='24','Synthetic air reading not displayed');
      check((await current.innerText()).includes('Dominant pollutant:')&&(await current.innerText()).includes('PM2.5 concentration'),'Dominant pollutant or concentration missing');
      check(await current.locator('.nc-v13-scale svg').count()===1,'AQI scale missing');
      check(!/Universal AQI|India AQI|Local AQI|NAQI|UAQI/.test(await current.innerText()),'Removed current index name returned');
      const pollutant=region.locator('.nc-v13-pollutant-layout');
      await pollutant.waitFor({state:'visible',timeout:15000});
      check(await pollutant.locator('.nc-v13-dominant').isVisible(),'Dominant pollutant card missing');
    }else{
      check((await current.getByRole('status').innerText()).includes('unavailable'),'Provider-free export lacks an honest air unavailable state');
      check(await current.locator('.nc-v13-reading-number').count()===0,'Provider-free export shows an invented reading');
    }
    if(climateFixture)await verifyForecast('air');
    await weather.click();
    await verifyMode('weather');
    // The generic hero audit exercises the initial Air sequence. Also observe
    // a real next word after the mode remount, rather than just its word list.
    if(profile.reducedMotion!=='reduce'){
      try{
        await page.waitForFunction(()=>document.querySelector('.vl-page .rh-head .rp-cyc-word.on')?.textContent?.trim()==='Forecast',undefined,{timeout:8000});
      }catch{fail('Weather headline did not advance after mode change');}
    }
    if(climateFixture){
      const temperature=current.locator('.nc-v13-reading-number');
      await temperature.waitFor({state:'visible',timeout:20000});
      if(exemption)check((await current.locator('.vl-credit-maps').count())===0,'Exempt Weather reading shows Google source credit');
      else check(await current.locator('.vl-credit-maps').isVisible(),'Visible Weather source attribution missing');
      check((await temperature.innerText()).includes('23')&&(await temperature.innerText()).includes('°C'),'Synthetic Celsius temperature missing');
      const imperial=region.getByRole('button',{name:'°F — Imperial units (Fahrenheit)',exact:true});
      await imperial.click();
      check(await imperial.getAttribute('aria-pressed')==='true'&&(await temperature.innerText()).includes('73.4')&&(await temperature.innerText()).includes('°F'),'Imperial temperature conversion failed');
      await region.getByRole('button',{name:'°C — Metric units (Celsius)',exact:true}).click();
      check(await current.locator('.vl-v10-range').isVisible(),'Reported temperature range missing');
      await verifyForecast('weather');
    }else{
      check((await current.getByRole('status').innerText()).includes('unavailable'),'Provider-free export lacks an honest weather unavailable state');
      check(await current.locator('.nc-v13-reading-number').count()===0,'Provider-free export shows invented temperature');
    }
    // The reviewed switch replaces the obsolete Map/PM2.5 button strip.
    // India does not offer precipitation overlays; never activate a paid layer.
    check(!(await map.getByRole('switch',{name:'Heatmap',exact:true}).count()),'Air heatmap control leaked into weather mode');
    check(!(await map.getByLabel('Heatmap opacity',{exact:true}).count()),'Opacity visible without an active overlay');
    await air.click();await verifyMode('air');
    await air.focus();await air.press('End');await verifyMode('weather');
    await weather.press('Home');await verifyMode('air');
  }
  const layers=map.getByRole('group',{name:'Map layers',exact:true});
  await map.scrollIntoViewIfNeeded();
  // Poll the actual terminal state, not Playwright's isVisible() on an
  // opacity:0 canvas (which is considered visible), nor progressive paint.
  // The 12-second app watchdog must get a chance to expose its retry UI.
  // A failed first attempt can recover; certify that only with real tiles.
  let observed, mapState='pending';
  const observeTerminal = async (duration, waitThroughFailure=false) => {
    const deadline=Date.now()+duration;
    do {
    observed=await map.evaluate(el=>{
      const visible=node=>{
        if(!node)return false;
        const r=node.getBoundingClientRect(),s=getComputedStyle(node);
        return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'&&Number(s.opacity)>0;
      };
      const fallback=el.querySelector('.vl-live-side-map-placeholder');
      const toolbar=el.querySelector('.vl-live-map-toolbar');
      return {phase:el.getAttribute('data-map-phase'),canvasVisible:visible(el.querySelector('.vl-live-side-map-canvas')),toolbarVisible:visible(toolbar),fallbackText:visible(fallback)?fallback.querySelector('p')?.textContent?.trim()||'': '',retryVisible:visible(fallback?.querySelector('button'))};
    });
    mapState=classifyClimateMapObservation(observed);
      if(mapState==='ready'||mapState==='unavailable'||(mapState==='failed'&&!waitThroughFailure))break;
      await page.waitForTimeout(150);
    }while(Date.now()<deadline);
  };
  await observeTerminal(18000);
  if(climateFixture && mapState==='failed'){
    evidence.mapFirstAttempt=observed;
    check(await map.locator('.vl-live-side-map-placeholder[role=status]').isVisible(),'First failed map attempt lacks an honest fallback');
    check(!(await layers.count()),'First failed map attempt exposes provider controls');
    // Give a late tile event a bounded chance to recover before a single
    // explicit, read-only retry. A second failure remains a failed gate.
    await observeTerminal(4000,true);
    if(mapState==='failed'){
      const retry=map.getByRole('button',{name:'Try again',exact:true});
      try {
        await retry.click({timeout:3000});
        evidence.mapRetried=true;
      } catch(error) {
        await observeTerminal(1000);
        if(mapState!=='ready')throw error;
      }
      await observeTerminal(25000,true);
    }
  }
  evidence.mapObservation=observed;
  if(mapState==='pending')throw new Error('Map lifecycle did not settle: '+JSON.stringify(observed));
  if(mapState==='ready'){
    await layers.waitFor({state:'visible',timeout:10000});
    const toggle=layers.getByRole('switch',{name:'Heatmap',exact:true});
    check(await toggle.getAttribute('aria-checked')==='false','Heatmap activated without user action');
    const picker=layers.getByRole('combobox',{name:'Heatmap layer',exact:true});
    check(/PM2\.5/i.test(await picker.innerText()),'Expected PM2.5 as the default heatmap layer');
    await picker.click();
    // The shared Select renders its popup in a portal outside the map.
    const choices=page.getByRole('listbox',{name:'Heatmap layer',exact:true});
    await choices.waitFor({state:'visible'});
    check(await choices.getByRole('option',{name:/^PM2\.5/}).count()===1,'PM2.5 selection missing');
    await page.getByRole('combobox',{name:'Search heatmap layer',exact:true}).press('Escape');
    await choices.waitFor({state:'hidden'});
    check(await picker.getAttribute('aria-expanded')==='false','Heatmap layer picker remained open');
    evidence.map='ready-default-off-picker-verified';
    evidence.providerPresentation=await map.evaluate(inspectMapProviderPresentation);
    check(evidence.providerPresentation.exemption===exemption,'Map and reading presentation decisions differ');
    if(exemption){
      check(evidence.providerPresentation.logoRecognized>0&&!evidence.providerPresentation.logoVisible,'Exempt Nano Climate logo presentation not verified after tile readiness');
      check(!evidence.providerPresentation.legalVisible,'Exempt Nano Climate map still shows Google copyright/legal strip');
    }else check(evidence.providerPresentation.visible>0,'Tile-ready Nano Climate map lacks recognized visible SDK attribution');
    if(!evidence.providerPresentation.recognized)result.notes.push('Nano Climate SDK attribution markup not recognized; visual/provider presentation review remains required.');
  }else{
    const fallback=map.locator('.vl-live-side-map-placeholder[role=status]');
    check(await fallback.isVisible(),'Missing map fallback state');
    check(!(await layers.count()),'Unavailable map exposes provider controls');
    evidence.map=mapState+'-fallback-only';
    result.notes.push('Provider map availability and tile rendering not certified; verified the terminal '+mapState+' fallback and no exposed overlay controls. The audit allows only the bounded Maps viewport metadata read; other non-read provider traffic is blocked.');
    if(climateFixture) result.failures.push('Live provider tile readiness remains unverified (terminal '+mapState+' fallback); retain a separate provider-ready acceptance gate.');
  }
  check(!(await map.getByLabel('Heatmap opacity',{exact:true}).count()),'Opacity shown without an active overlay');
  // Coordinate lookup is local, deterministic and bypasses paid Places search.
  const comparison=region.locator('.nc-compare');
  const search=comparison.getByRole('combobox',{name:/^(Search second location|Second location)$/});
  await search.fill('51.5074, -0.1278');
  const option=comparison.getByRole('option',{name:/51\.5074, -0\.1278/});
  await option.waitFor({state:'visible',timeout:15000});
  if(climateFixture){
    await option.click();
    const second=comparison.getByRole('group',{name:/51\.5074, -0\.1278 comparison readings/});
    await second.waitFor({state:'visible',timeout:20000});
    check((await second.innerText()).includes('Universal AQI'),'Comparison lacks common-scale AQI');
    evidence.comparison='isolated-coordinate-reading';
  }else{
    await search.press('Escape');
    check(!(await option.isVisible()),'Comparison popup did not close with Escape');
    evidence.comparison='local-search-keyboard-only';
  }
  evidence.comparisonProviderRemarks=await comparison.evaluate(inspectClimateSourceRemarks);
  if(climateFixture){
    if(exemption)check((await comparison.locator('.vl-credit-maps,.nc-compare-credit>span').count())===0,'Exempt comparison shows Google provider credit');
    else check(await comparison.locator('.nc-compare-attribution .vl-credit-maps').first().isVisible(),'Comparison reading lacks visible provider attribution');
  }
  if(await region.locator('#nc-tab-now').count())await region.locator('#nc-tab-now').click();
  await page.evaluate(()=>window.scrollTo(0,0));
}
