'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),esbuild=require('esbuild');
const read=p=>fs.readFileSync(p,'utf8');
function load(path,requires,fetchImpl){
  const code=esbuild.transformSync(read(path),{loader:'ts',format:'cjs'}).code,mod={exports:{}};
  new Function('require','module','exports','fetch',code)(name=>{if(Object.prototype.hasOwnProperty.call(requires,name))return requires[name];throw Error('Unexpected import '+name);},mod,mod.exports,fetchImpl);
  return mod.exports;
}
const parse=load('src/lib/staffRecordSearchContract.ts',{},()=>{throw Error('No network')}).parseStaffRecordPage;
const page={searchContract:'staff-record-v1',records:[{invoiceId:'synthetic',invoiceNumber:'TEST'}],count:1,coverage:'partial',nextCursor:'abc'};
assert.deepEqual(parse(page,'invoice'),page);
for(const bad of [{invoices:[]},{...page,count:2},{...page,nextCursor:null},{...page,coverage:'complete'},{...page,records:[{invoiceId:'synthetic',billingAddress:'private'}]},{...page,records:[page.records[0],page.records[0]],count:2}])assert.throws(()=>parse(bad,'invoice'));
assert.throws(()=>parse(page,'submission'));
assert.throws(()=>parse(page,'contact'));
assert.throws(()=>parse({...page,records:[{id:'contact',shippingAddress:'private'}]},'contact'));
assert.deepEqual(parse({...page,records:[{id:'contact',name:'Synthetic'}]},'contact').records,[{id:'contact',name:'Synthetic'}]);
assert.deepEqual(parse({...page,records:[],count:0},'invoice').coverage,'partial');
let calls=0,auth=0,mode='abort',start;
const reqs={'../config/constants':{API_BASE:'https://fixture.invalid/api',RETRY_CONFIG:{maxRetries:2,baseDelayMs:1,maxDelayMs:2}},'../lib/amplifyConfig':{},'../lib/scopedReadCache':load('src/lib/scopedReadCache.ts',{},()=>{}),'aws-amplify/auth':{fetchAuthSession:async()=>{auth++;return {tokens:{accessToken:{toString:()=> 'fixture'}}};}}};
const api=load('src/api/core.ts',reqs,async(url,init)=>{
  calls++;
  if(mode==='ok')return new Response(JSON.stringify({items:[]}),{status:200});
  if(mode==='write-fail')throw new TypeError('synthetic network');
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
  mode='write-fail';const count=calls;r=await api.apiCallResult('https://fixture.invalid/api/orders',{method:'POST',signal:before.signal,body:'{}'});
  assert.equal(calls,count+1,'Write must not be silently cancelled or retried');assert.equal(r.failure.outcomeUnknown,true);assert.equal(r.failure.retryable,false);
  // Every staff-record search surface must fail closed rather than accepting a stalled cursor.
  let nextCursor='abc',requested;
  const commerce=load('src/api/domains/commerce.ts',{
    '../../config/constants':{API_BASE:'https://fixture.invalid/api'},
    '../../lib/amplifyConfig':{},
    '../../lib/staffRecordSearchContract':{parseStaffRecordPage:parse},
    '../../lib/staffQuickSearch':{EXACT_FIELDS:{invoice:['invoiceId'],submission:['submissionId'],contact:['email'],order:['orderId'],link:['shortCode']}},
    '../core':{WA_BIZ_BASE:'https://fixture.invalid/api/whatsapp',apiCallResult:async url=>{
      requested=new URL(url).searchParams;
      return {ok:true,data:{...page,records:[],count:0,nextCursor,coverage:nextCursor?'partial':'complete'}};
    }},
  },()=>{throw Error('No network')});
  for(const [domain,exact] of [['invoice','invoiceId'],['submission','submissionId'],['contact','email'],['order','orderId'],['link','shortCode']]){
    for(const options of [{cursor:'abc'},{cursor:'abc',exact}]){
      nextCursor='abc';
      const repeated=await commerce.searchStaffRecordPage(domain,'synthetic',options);
      assert.equal(requested.get('cursor'),'abc');
      assert.equal(repeated.ok,false,domain+' repeated cursor must be unavailable');
      assert.equal(repeated.failure.kind,'server');assert.equal(repeated.failure.retryable,false);
      nextCursor='def';
      const advanced=await commerce.searchStaffRecordPage(domain,'synthetic',options);
      assert.equal(advanced.ok,true);assert.equal(advanced.data.nextCursor,'def');
      nextCursor=null;
      const finished=await commerce.searchStaffRecordPage(domain,'synthetic',options);
      assert.equal(finished.ok,true);assert.equal(finished.data.coverage,'complete');
    }
  }
  nextCursor='abc';
  assert.equal((await commerce.searchStaffRecordPage('contact','synthetic')).ok,true,'first page may establish a cursor');
  const src=read('src/components/workspace/messaging/Search.tsx');
  assert.ok(!src.includes('api.listMessages(')&&!src.includes('api.listContacts('),'No bulk client snapshots');
  assert.ok(src.includes("listInboxMessagePage({channel:'ALL',limit:100")&&src.includes("api.searchStaffRecordPage('contact',query"));
  assert.ok(src.includes('History coverage is incomplete.')&&src.includes('coordinator.cancel()'));
  console.log('Bounded search parser, safe read cancellation, timeout and uncertain write fixtures passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
