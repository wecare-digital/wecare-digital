/** Offline browser regression for the shared customer picker. No real customer calls. */
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const bundle = await build({
  bundle:true, write:false, define:{'process.env.NODE_ENV':'"production"'},
  stdin:{resolveDir:process.cwd(), loader:'jsx', contents:`
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import Picker from './src/components/workspace/pay/PaymentCustomerPicker';
    const root = createRoot(document.getElementById('root'));
    window.show = (route, query) => {
      window.router = {pathname:'/ws/operations/'+route, query};
      root.render(<Picker key={route} customer={null} onSelect={row => window.selected = row.id}/>);
    };
  `},
  plugins:[{name:'offline-picker', setup(builder) {
    builder.onResolve({filter:/(next\/router|api\/client|PaymentCustomerEditor|ui\/Button|WorkspaceSearchField)$/},
      args => ({path:args.path, namespace:'fixture'}));
    builder.onLoad({filter:/.*/, namespace:'fixture'}, () => ({contents:`
      export default 'button';
      export const useRouter = () => window.router;
      export const getContactResult = id => new Promise(resolve => {
        window.reads.push(id);
        window.pending[id] = row => resolve({ok:true, data:row});
      });
      export const listContactsResult = async () => { window.reads.push('LIST'); return {ok:true,data:[]}; };
      export const searchContactsResult = listContactsResult;
    `}));
  }}],
});
const browser = await chromium.launch({executablePath:process.env.PUBLIC_QA_CHROMIUM_EXECUTABLE || undefined});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.route('**/*', route => route.abort());
  await page.setContent('<div id="root"></div>');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  for (const route of ['vault','collect','payments']) {
    await page.evaluate(name => {
      window.reads = [];
      window.pending = {};
      window.selected = null;
      window.show(name, {customer:'a', contactId:'b'});
    }, route);
    await page.getByText('Invalid customer link.', {exact:false}).waitFor();
    const lookup = async id => {
      await page.evaluate(([name,value]) => window.show(name, {contactId:value}), [route,id]);
      await page.waitForFunction(key => !!window.pending[key], id);
    };
    await lookup('archived');
    await page.evaluate(() => window.pending.archived({id:'archived',phone:'100',archivedAt:'2026-01-01'}));
    await page.getByText('Linked customer unavailable.', {exact:false}).waitFor();
    await lookup('old');
    await lookup('a+b');
    await page.evaluate(() => window.pending['a+b']({id:'a+b',phone:'101',name:'Current',locked:true}));
    const current = page.getByRole('button',{name:/Current/});
    await current.waitFor();
    await page.evaluate(() => window.pending.old({id:'old',phone:'102',name:'Stale'}));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.getByText('Stale').count(), 0);
    assert.deepEqual(await page.evaluate(() => window.reads), ['archived','old','a+b']);
    assert.equal(await page.evaluate(() => window.selected), null);
    await current.click();
    assert.equal(await page.evaluate(() => window.selected), 'a+b');
    console.log(route, 'PASS conflicting IDs, archived record, stale response and explicit selection');
  }
} finally {
  await browser.close();
}
