// Run with node from the candidate repo root after npm ci. All imports are stubbed.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { transformSync } = require('esbuild');
const source = readFileSync('src/hooks/useUserRole.ts','utf8');
const {code} = transformSync(source,{loader:'ts', format:'cjs'});
let count = 0;
async function check(groups,expected,fail=false,options={}) {
  const {subject='user-a', idToken, noAccess=false, wabaId=null} = options;
  let state;
  const fixtures = {
    react: {useState: s => [s, value=>{state=value;}],useEffect: fn=>fn()},
    '../lib/amplifyConfig': {}, '../lib/wsStaffAccess': {PARTNER_WS_HOME:'/ws/account/'},
    'aws-amplify/auth': {fetchAuthSession:async()=>{
      if(fail) throw Error('fixture');
      return {tokens:{
        accessToken:noAccess ? undefined : {payload:{sub:subject, 'cognito:groups':groups}},
        idToken:idToken && {payload:idToken},
      }};
    }}
  };
  const mod={exports:{}};
  Function('module','require',code)(mod,id=>{
    assert.ok(Object.hasOwn(fixtures,id),id);
    return fixtures[id];
  });
  assert.equal(mod.exports.useUserRole().loading,true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(state.loading,false);
  assert.equal(state.role,expected);
  assert.equal(state.wabaId,wabaId);
  if (expected==='unknown') {
    assert.equal(state.isAdmin,false);
    assert.equal(state.isPartner,false);
    assert.ok(!state.groups.includes("Admin") && !state.groups.includes("Partner"));
  }
  count++;
}
(async()=>{
  for (const role of ['Admin','Operator','Viewer','Partner']) await check([role],role);
  for (const groups of ['Admin','NotAdmin',['Admin',null],['Guest'],{},undefined,[]]) await check(groups,'unknown');
  await check(['Viewer','Partner'],'Partner');
  await check(['Admin'],'unknown',true);
  const idToken={sub:'user-a','cognito:groups':['Admin'],'custom:partner_waba_id':'tenant-a'};
  await check(undefined,'unknown',false,{idToken,noAccess:true});
  await check(undefined,'unknown',false,{idToken});
  await check(['Admin'],'unknown',false,{subject:'user-b',idToken});
  await check(['Partner'],'unknown',false,{subject:'user-b',idToken});
  await check(['Viewer'],'unknown',false,{subject:''});
  await check(['Admin'],'unknown',false,{idToken:{...idToken,sub:undefined}});
  await check(['Viewer'],'Viewer',false,{idToken});
  await check(['Partner'],'Partner',false,{idToken:{...idToken,'cognito:groups':['Partner']},wabaId:'tenant-a'});
  await check(['Partner'],'Partner',false,{idToken:{sub:'user-a','custom:partner_waba_id':[]}});
  console.log(count,'mocked Cognito hook cases passed');
})().catch(err=>{console.error(err);process.exitCode=1;});
