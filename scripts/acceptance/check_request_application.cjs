// Offline browser smoke test. No session, provider, network or live customer data.
const { chromium } = require('playwright');
const { buildSync } = require('esbuild');
const assert = require('node:assert/strict');
(async () => {
  const bundle = buildSync({
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      import Application from './src/components/orders/RequestApplication';
      const form = {title:'Fixture', version:'fixture', fields:[
        {type:'text',label:'Name',required:true},
        {type:'document',label:'Supporting document',required:true},
        {type:'consent',label:'Confirm',required:true}]};
      createRoot(document.body).render(<Application form={form} token="fixture" order="order"
        reference="ref" response="reply"/>);`,
    },
    bundle: true,
    write: false,
    define: { 'process.env.NEXT_PUBLIC_API_BASE': '"https://fixture.invalid"' },
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(4000);
    page.on('pageerror', (e) => console.error(e));
    const calls = [];
    await page.route('**/*', async (route) => {
      const body = route.request().postDataJSON();
      calls.push(body);
      await route.fulfill({
        json: {
          state: body.op === 'pay' ? 'pending' : body.op === 'status' ? 'received' : undefined,
          amountPaise: 29099,
          options:
            body.op === 'pay'
              ? { keyId: 'rzp_test_fixture', orderId: 'order_fixture', currency: 'INR', amountPaise: 29099 }
              : undefined,
          revision: calls.length - 1,
          documents: { one: 'demo.pdf' },
          quote:
            body.op === 'quote'
              ? { lines: [{ label: 'Application', paise: 19900 }], tax: 'exclusive', totalPaise: 29099 }
              : null,
        },
        headers: { 'Access-Control-Allow-Origin': '*' },
      });
    });
    await page.setContent('<body></body>');
    await page.evaluate(() => {
      window.Razorpay = class {
        constructor(options) {
          this.options = options;
        }
        on() {}
        open() {
          window.fixturePayment = this.options;
        }
      };
    });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.getByText(/Submit Application/).click();
    await page.getByRole('textbox').fill('Test');
    await page.getByRole('combobox').selectOption('one');
    await page.getByText('Save draft').click();
    await page.getByText('Draft saved.').waitFor();
    await page.getByText('Review charges').click();
    assert.equal(calls.length, 2);
    await page.getByRole('checkbox').check();
    await page.getByText('Review charges').click();
    await page.getByText(/Total ₹290.99/).waitFor();
    assert.deepEqual(
      calls.map((c) => c.op),
      ['load', 'save', 'quote'],
    );
    assert.deepEqual(calls[2].answers, ['Test', 'one', true]);
    assert.equal(calls[2].response, 'reply');
    assert.ok(!('totalPaise' in calls[2]));
    await page.getByText(/Pay ₹290.99 and submit/).click();
    await page.waitForFunction(() => window.fixturePayment);
    assert.equal(await page.getByText(/Application submitted/).count(), 0);
    await page.evaluate(() =>
      window.fixturePayment.handler({
        razorpay_order_id: 'order_fixture',
        razorpay_signature: 'mock',
        razorpay_payment_id: 'mock',
      }),
    );
    await page.getByText(/Application submitted/).waitFor();
    assert.deepEqual(
      calls.slice(3).map((c) => c.op || c.action),
      ['pay', 'verify', 'status'],
    );
    console.log('Offline application browser smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
