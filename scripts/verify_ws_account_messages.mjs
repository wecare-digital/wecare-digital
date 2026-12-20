/** Offline component regression. Uses the same Playwright environment as verify_ws_signed_out. */
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const bundle = await build({
  bundle:true, write:false, define:{'process.env.NODE_ENV':'"production"'},
  stdin:{resolveDir:process.cwd(), loader:'jsx', contents:`
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import Account from './src/components/workspace/whatsapp/my-account';
    createRoot(document.getElementById('root')).render(<Account embedded />);
  `},
  plugins:[{name:'offline-account', setup(builder) {
    builder.onResolve({filter:/^\.\.\//}, args => {
      if (args.importer.endsWith('/whatsapp/my-account.tsx')) return {path:args.path, namespace:'fixture'};
    });
    builder.onLoad({filter:/.*/, namespace:'fixture'}, args => ({contents:`
      export default ${args.path.endsWith('/Button') ? "'button'" : '() => null'};
      export const API_BASE = 'https://fixture.invalid';
      export const authFetch = async url => {
        const wabaId = 'one';
        const path = new URL(url).pathname;
        if (path === '/partners/messages') {
          const [status, body] = window.replies.shift();
          if (status === 503) await new Promise(resolve => { window.resumeMessages = resolve; });
          return {ok:status===200,status,json:async()=>body};
        }
        return {ok:true,status:200,json:async()=>path === '/partners/me'
          ? {linked:true, readOnly:true, tenant:{wabaId}} : {wabaId}};
      };
      export const useInlineNotice = () => ({toast:null, feedback:null});
      export const openExternal = () => { throw Error('Unexpected external action'); };
    `}));
  }}],
});
const browser = await chromium.launch({executablePath:process.env.PUBLIC_QA_CHROMIUM_EXECUTABLE || undefined});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
  const wabaId = 'one';
  const messages = [{id:'local', content:'Local message', timestamp:0, direction:null, status:null}];
  const malformed = [{wabaId}, {wabaId, messages:[null]}, {wabaId, messages:[{}]}, {wabaId, messages:[{content:{}}]},
    {wabaId, messages:[{id:'example',status:{}}]}, {wabaId, messages:[{id:'example',timestamp:{}}]}];
  const replies = [[503, {}], ...malformed.map(body => [200, body]), [200, {wabaId, messages:[]}],
    [200, {wabaId, messages}], [403, {}]];
  await page.route('**/*', route => route.abort());
  await page.evaluate(values => { window.replies = values; }, replies);
  await page.setContent('<div id="root"></div>');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const refresh = page.getByRole('button', {name:'Refresh', exact:true});
  const empty = page.getByText('No messages yet.');
  const unavailable = page.getByText('Messages are unavailable.', {exact:false});
  await page.getByText('Loading messages…').waitFor();
  assert.ok(await refresh.isDisabled());
  assert.equal(await empty.count(), 0);
  await page.evaluate(() => window.resumeMessages());
  await unavailable.waitFor();
  assert.equal(await empty.count(), 0);
  for (let i = 0; i < malformed.length; i++) {
    await refresh.click();
    await unavailable.waitFor();
    assert.equal(await empty.count(), 0);
    assert.deepEqual(errors, []);
  }
  await refresh.click();
  await empty.waitFor();
  await refresh.click();
  const local = page.getByText('Local message');
  await local.waitFor();
  await refresh.click();
  await page.getByText('Account access could not be verified.', {exact:false}).waitFor();
  assert.equal(await local.count(), 0);
  assert.equal(await refresh.count(), 0);
  assert.equal(await page.evaluate(() => window.replies.length), 0);
  assert.deepEqual(errors, []);
  console.log('Account messages passed loading, outage, malformed response, empty, recovery and revocation.');
} finally {
  await browser.close();
}
