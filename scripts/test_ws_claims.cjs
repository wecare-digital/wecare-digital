// Run with node from the candidate repo root after npm ci. All imports are stubbed.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { transformSync } = require('esbuild');
const source = readFileSync('src/hooks/useUserRole.ts','utf8');
const {code} = transformSync(source,{loader:'ts', format:'cjs'});
async function check(groups,expected,fail=false) {
  let state;
  const fixtures = {
    react: {useState: s => [s, value=>{state=value;}],useEffect: fn=>fn()},
    '../lib/amplifyConfig': {}, '../lib/wsStaffAccess': {PARTNER_WS_HOME:'/ws/account/'},
    'aws-amplify/auth': {fetchAuthSession:async()=>{
      if(fail) throw Error('fixture');
      return {tokens:{accessToken:{payload:{'cognito:groups':groups}}}};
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
}
(async()=>{
  for (const role of ['Admin','Operator','Viewer','Partner']) await check([role],role);
  for (const groups of ['Admin','NotAdmin',['Admin',null],['Guest'],{},undefined,[]]) await check(groups,'unknown');
  await check(['Viewer','Partner'],'Partner');
  await check(['Admin'],'unknown',true);
  console.log('13 mocked Cognito hook cases passed');
})().catch(err=>{console.error(err);process.exitCode=1;});
