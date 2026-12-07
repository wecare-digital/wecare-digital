#!/usr/bin/env node
// Actual request counts from the compiled baseline/candidate helpers, using only synthetic responses.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {resolve} from 'node:path';
const root=resolve(process.argv[2]||'.'), mode=process.argv[3]||'candidate';
const importSource=async name=>{
  const r=await build({entryPoints:[resolve(root,'src/lib/'+name+'.ts')],bundle:true,platform:'node',format:'esm',write:false,logLevel:'silent'});
  return import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].text).toString('base64'));
};
const expiry=Date.now()+3600000;
let cookieReads=0,sessionReads=0,profileReads=0,pending=[];
const hint=JSON.stringify({csrfToken:'synthetic-csrf',expiresAt:expiry,persistent:false});
const local=new Map([['wecare.customer.sessionHint',hint]]),events=new Map();
const storage={getItem:k=>local.get(k)||null,setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)};
globalThis.window={localStorage:storage,sessionStorage:{removeItem(){}},addEventListener:(k,fn)=>events.set(k,fn),setTimeout,clearTimeout};
globalThis.document={get cookie(){cookieReads++;return '';},set cookie(_){}};
globalThis.fetch=async(url,options)=>{
  const payload=JSON.parse(options.body);
  if(String(url).endsWith('/customer-session')){
    assert.equal(payload.action,'refresh');sessionReads++;
    return new Promise(resolve=>pending.push(()=>resolve(Response.json({accessToken:'synthetic-access',expiresAt:expiry}))));
  }
  assert.equal(payload.action,'profile');assert.equal(options.cache,'no-store');
  assert.match(options.headers.Authorization,/^Bearer synthetic-/);
  profileReads++;
  return new Promise(resolve=>pending.push(()=>resolve(Response.json({status:'PROFILE_READY',contactId:'synthetic-only',address:{city:'Sample'}}))));
};
const flush=()=>{const all=pending;pending=[];all.forEach(fn=>fn());};
const auth=await importSource('customerAuth'),profile=await importSource('customerProfile');
const s1=auth.restoreSession(),s2=auth.restoreSession();
assert.equal(sessionReads,1,'Concurrent same-identity restores share one request');
const cookieReadsBeforeResponse=cookieReads;
flush();assert.equal((await s1)?.accessToken,'synthetic-access');assert.equal((await s2)?.accessToken,'synthetic-access');
assert.equal((await auth.restoreSession())?.accessToken,'synthetic-access');assert.equal(sessionReads,1,'Existing memory token does not issue another request');
const p1=profile.readCustomerProfile('synthetic-access'),p2=profile.readCustomerProfile('synthetic-access');
const simultaneousProfileReads=profileReads;
if(mode==='candidate')assert.equal(simultaneousProfileReads,1,'Concurrent owned read transport is shared');
flush();const [r1,r2]=await Promise.all([p1,p2]);
assert.equal(r1.kind,'ok');assert.equal(r2.kind,'ok');
if(mode==='candidate'){r1.reply.address.city='Edited';assert.equal(r2.reply.address.city,'Sample','Independent reply objects');}
const fresh=profile.readCustomerProfile('synthetic-access');assert.equal(profileReads,simultaneousProfileReads+1,'No settled profile cache');flush();await fresh;
const a=new AbortController(),b=new AbortController(),n=profileReads;
const c1=profile.readCustomerProfile('synthetic-access',a.signal),c2=profile.readCustomerProfile('synthetic-access',b.signal);
assert.equal(profileReads,n+2,'Independent cancellation retained');flush();await Promise.all([c1,c2]);
const start=profileReads;
const x=profile.readCustomerProfile('synthetic-a'),y=profile.readCustomerProfile('synthetic-b');
assert.equal(profileReads,start+2,'Never share across tokens');flush();await Promise.all([x,y]);
console.log(JSON.stringify({mode,concurrentSessionRequests:sessionReads,cookieReadsBeforeResponse,simultaneousProfileReads,freshReadVerified:true,independentCancellationVerified:true,crossTokenIsolationVerified:true}));
