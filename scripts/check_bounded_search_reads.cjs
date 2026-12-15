'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),esbuild=require('esbuild');
const read=p=>fs.readFileSync(p,'utf8');
function load(path,requires,fetchImpl){
  const code=esbuild.transformSync(read(path),{loader:'ts',format:'cjs'}).code,mod={exports:{}};
  new Function('require','module','exports','fetch',code)(name=>{if(Object.prototype.hasOwnProperty.call(requires,name))return requires[name];throw Error('Unexpected import '+name);},mod,mod.exports,fetchImpl);
  return mod.exports;
}
const {parseStaffRecordPage:parse,staffExactLookup,staffNextPage,STAFF_SEARCH_PAGE_BUDGET}=load('src/lib/staffRecordSearchContract.ts',{},()=>{throw Error('No network')});
const page={searchContract:'staff-record-v1',records:[{invoiceId:'synthetic',invoiceNumber:'TEST'}],count:1,coverage:'partial',nextCursor:'abc'};
assert.deepEqual(parse(page,'invoice'),page);
assert.deepEqual(staffExactLookup('InvoiceId: ABc-123'),{domain:'invoice',field:'invoiceId',query:'ABc-123'});
assert.deepEqual(staffExactLookup('submissionNumber: XyZ'),{domain:'submission',field:'submissionNumber',query:'XyZ'});
assert.equal(staffExactLookup('ordinary text: invoice'),null);
assert.deepEqual(staffNextPage(page,new Set(),1),{state:'partial',cursor:'abc'});
assert.deepEqual(staffNextPage(page,new Set(['abc']),2),{state:'unavailable',cursor:null});
assert.deepEqual(staffNextPage(page,new Set(),STAFF_SEARCH_PAGE_BUDGET),{state:'limited',cursor:null});
assert.deepEqual(staffNextPage({...page,coverage:'complete',nextCursor:null},new Set(),10),{state:'complete',cursor:null});
for(const bad of [{invoices:[]},{...page,count:2},{...page,nextCursor:null},{...page,coverage:'complete'},{...page,records:[{invoiceId:'synthetic',billingAddress:'private'}]},{...page,records:[page.records[0],page.records[0]],count:2}])assert.throws(()=>parse(bad,'invoice'));
assert.throws(()=>parse(page,'submission'));
assert.deepEqual(parse({...page,records:[],count:0},'invoice').coverage,'partial');
let calls=0,auth=0,mode='abort',authMode='ok',start;
const reqs={'../config/constants':{API_BASE:'https://fixture.invalid/api',RETRY_CONFIG:{maxRetries:2,baseDelayMs:1,maxDelayMs:2}},'../lib/amplifyConfig':{},'aws-amplify/auth':{fetchAuthSession:async()=>{auth++;if(authMode==='stall')return new Promise(()=>{});return {tokens:{accessToken:{toString:()=> 'fixture'}}};}}};
const api=load('src/api/core.ts',reqs,async(url,init)=>{
  calls++;
  if(mode==='ok')return new Response(JSON.stringify({items:[]}),{status:200});
  if(mode==='write-fail'||mode==='read-fail')throw new TypeError('synthetic network');
  if(mode==='body-stall')return {ok:true,json:()=>new Promise(()=>{})};
  if(mode==='refusal-stall')return {ok:false,status:503,json:()=>new Promise(()=>{})};
  start?.();
  return new Promise((resolve,reject)=>{if(init.signal.aborted)reject(new DOMException('Aborted','AbortError'));else init.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true});});
});
(async()=>{
  const before=new AbortController();before.abort();
  let r=await api.apiCallResult('https://fixture.invalid/api/contacts',{signal:before.signal});
  assert.equal(r.failure.kind,'cancelled');assert.equal(calls,0);assert.equal(auth,0);assert.equal(api.getConnectionStatus().status,'unknown');
  const controller=new AbortController();
  const began=new Promise(resolve=>{start=resolve;});
  const pending=api.apiCallResult('https://fixture.invalid/api/contacts',{signal:controller.signal});
  await began;controller.abort();r=await pending;
  assert.equal(r.failure.kind,'cancelled');assert.equal(r.failure.retryable,false);assert.equal(calls,1);assert.equal(api.getLastApiFailure(),null);
  mode='ok';r=await api.apiCallResult('https://fixture.invalid/api/contacts');assert.equal(r.ok,true);assert.equal(api.getConnectionStatus().status,'connected');
  mode='abort';r=await api.apiCallResult('https://fixture.invalid/api/contacts',undefined,0,5,false);assert.equal(r.failure.kind,'timeout');
  const priorCalls=calls;authMode='stall';
  r=await api.apiCallResult('https://fixture.invalid/api/contacts',undefined,0,10,false);
  assert.equal(r.failure.kind,'timeout');assert.equal(calls,priorCalls,'Expired auth must not dispatch a request');authMode='ok';
  for(const stalled of ['body-stall','refusal-stall']){
    mode=stalled;r=await api.apiCallResult('https://fixture.invalid/api/contacts',undefined,0,10,false);
    assert.equal(r.failure.kind,'timeout','Deadline includes body parsing: '+stalled);
  }
  mode='body-stall';const bodyAbort=new AbortController();const body=api.apiCallResult('https://fixture.invalid/api/contacts',{signal:bodyAbort.signal},0,1000,false);
  await new Promise(resolve=>setTimeout(resolve,5));bodyAbort.abort();assert.equal((await body).failure.kind,'cancelled');
  reqs['../config/constants'].RETRY_CONFIG.baseDelayMs=1000;reqs['../config/constants'].RETRY_CONFIG.maxDelayMs=1000;
  mode='read-fail';const backoff=new AbortController(),beforeRetry=calls;
  const delayed=api.apiCallResult('https://fixture.invalid/api/contacts',{signal:backoff.signal},0,1000,true);
  await new Promise(resolve=>setTimeout(resolve,10));backoff.abort();
  r=await Promise.race([delayed,new Promise((_,reject)=>{const t=setTimeout(()=>reject(Error('Abort did not stop retry delay')),250);t.unref();})]);
  assert.equal(r.failure.kind,'cancelled');assert.equal(calls,beforeRetry+1);
  mode='write-fail';const count=calls;r=await api.apiCallResult('https://fixture.invalid/api/orders',{method:'POST',signal:before.signal,body:'{}'});
  assert.equal(calls,count+1,'Write must not be silently cancelled or retried');assert.equal(r.failure.outcomeUnknown,true);assert.equal(r.failure.retryable,false);
  const src=read('src/components/workspace/messaging/Search.tsx');
  assert.ok(!src.includes('api.listMessages(')&&!src.includes('api.listContacts('),'No bulk client snapshots');
  assert.ok(src.includes('listInboxMessagePage({channel:\'ALL\',limit:100')&&src.includes('api.searchContactsResult(query,30,run.controller.signal)'));
  assert.ok(src.includes('History coverage is incomplete.')&&src.includes('run.controller.abort()'));
  console.log('Bounded search parser, safe read cancellation, timeout and uncertain write fixtures passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
