const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const esbuild=require('esbuild');
const vm=require('node:vm');
const code=esbuild.transformSync(fs.readFileSync(path.join(__dirname,'../src/lib/staffPersistentSession.ts'),'utf8'),{loader:'ts',format:'cjs'}).code;
const prefix='CognitoIdentityServiceProvider.1j8kbi48m4v2rped3n224rlevb.';
const marker='wecare.staff.session-state.v1';
const persistent=new Map();
const storage=map=>({get length(){return map.size;},key:i=>[...map.keys()][i]??null,getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)});
const issuer='https://cognito-idp.us-east-1.amazonaws.com/us-east-1_cSx0RHCIR';
const exp=Math.floor(Date.now()/1000)+3600;
const a={iss:issuer,client_id:'1j8kbi48m4v2rped3n224rlevb',token_use:'access',sub:'synthetic',exp,'cognito:groups':['Admin']};
const i={iss:issuer,aud:'1j8kbi48m4v2rped3n224rlevb',token_use:'id',sub:'synthetic',exp};
const encoded={accessToken:JSON.stringify(a),idToken:JSON.stringify(i),expiresAt:exp*1000};
const decodeJWT=raw=>({payload:JSON.parse(raw),toString:()=>raw});
let serverActive=false,logoutCount=0,exchangeCount=0;
let releaseExchange=null;
function boot(tab=new Map(),delay=false){
  const local=storage(persistent),session=storage(tab);
  const listeners={};let reloads=0;
  const fakeWindow={location:{origin:'https://wecare.digital',pathname:'/workspace/request',reload:()=>reloads++},localStorage:local,sessionStorage:session,addEventListener:(event,fn)=>listeners[event]=fn};
  const calls=[];
  const req=async(url,init)=>{
    const body=JSON.parse(init.body);calls.push(body.action);
    assert.equal(url,'/api/auth/validate');
    assert.equal(init.credentials,'same-origin');
    assert.equal(init.cache,'no-store');
    assert.equal(init.headers['X-Wecare-Staff-Session'],'v1');
    if(body.action==='staff-session-exchange'){
      assert.equal(body.refreshToken,'fixture-only-refresh');
      assert.match(init.headers.Authorization,/^Bearer /);
      if(delay)await new Promise(r=>{releaseExchange=r;});
      serverActive=true;exchangeCount++;
      return {ok:true,status:200,json:async()=>encoded};
    }
    if(body.action==='staff-session-logout'){
      assert.deepEqual(Object.keys(body),['action']);serverActive=false;logoutCount++;
      return {ok:true,status:200,json:async()=>({signedOut:true})};
    }
    assert.equal(body.action,'staff-session-refresh');
    assert.deepEqual(Object.keys(body),['action']);
    return serverActive?{ok:true,status:200,json:async()=>encoded}:{ok:false,status:401};
  };
  const sdk={getTokens:async()=>tab.has(prefix+'staff.refreshToken')?{accessToken:decodeJWT(encoded.accessToken),idToken:decodeJWT(encoded.idToken)}:null};
  const mods={'aws-amplify/auth':{decodeJWT,signOut:async()=>{tab.clear();}},'aws-amplify/auth/cognito':{cognitoUserPoolsTokenProvider:sdk},'aws-amplify/utils':{sessionStorage:session}};
  const sandboxModule={exports:{}};
  vm.runInNewContext(code,{module:sandboxModule,exports:sandboxModule.exports,require:name=>mods[name],window:fakeWindow,fetch:req,AbortController,setTimeout,clearTimeout,crypto:require('node:crypto').webcrypto,Date,console});
  sandboxModule.exports.activateStaffPersistence();
  return {api:sandboxModule.exports,tab,calls,listeners,reloads:()=>reloads};
}
function fresh(tab){tab.set(prefix+'LastAuthUser','staff');tab.set(prefix+'staff.refreshToken','fixture-only-refresh');}
(async()=>{
  const tab=new Map(),first=boot(tab);fresh(tab);
  assert.ok(await first.api.getStaffTokens());
  assert.equal(exchangeCount,1);
  assert.equal(tab.has(prefix+'staff.refreshToken'),false);
  assert.equal([...persistent.keys()].join(','),marker);
  assert.ok(!JSON.stringify([...persistent]).includes('fixture-only-refresh'));
  const restart=boot();assert.ok(await restart.api.getStaffTokens());
  assert.deepEqual(restart.calls,['staff-session-refresh']);
  assert.ok(await restart.api.logoutStaffSession());
  assert.equal(logoutCount,1);assert.equal(serverActive,false);
  assert.equal(await boot().api.getStaffTokens(),null);
  // Revocation waits for an in-flight exchange response instead of letting
  // a later Set-Cookie resurrect a session after sign-out.
  const second=boot(new Map(),true);fresh(second.tab);
  const exchanging=second.api.getStaffTokens();
  while(!releaseExchange) await new Promise(r=>setImmediate(r));
  const signingOut=second.api.logoutStaffSession();
  assert.equal(await second.api.getStaffTokens(),null);
  releaseExchange();assert.equal(await exchanging,null);
  assert.ok(await signingOut);assert.equal(serverActive,false);
  assert.deepEqual(second.calls,['staff-session-exchange','staff-session-logout']);
  assert.equal(second.tab.size,0);
  assert.equal(await boot().api.getStaffTokens(),null);
  console.log('Staff browser-session adapter: restart, no persistent token, logout and exchange race passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
