import assert from 'node:assert/strict';
import {homeHandoffMatches} from './public_acceptance_contracts.mjs';

/** Read-only checks against the real deployed hosting rule; never pretend a
 * local static server proves Amplify's HTTP 404 behavior. The caller installs
 * a browser request guard and pins the production revision.
 */
export async function verifyMissingHome({page, context, origin, path}) {
  const target = new URL(path, origin).href;
  assert.equal(new URL(target).origin, origin.origin);
  const raw = await context.request.get(target, {maxRedirects:0, timeout:15000});
  try {
    assert.equal(raw.status(), 404, path + ': preserve HTTP 404');
    assert.ok(!raw.headers().location, path + ': unexpected HTTP redirect location');
    const html = await raw.text();
    const tags = html.match(/<meta\b[^>]*>/gi) || [];
    assert.ok(tags.some(tag => /\bname=["']robots["']/i.test(tag) &&
      /\bcontent=["']noindex,\s*follow["']/i.test(tag)), path + ': 404 noindex missing');
  } finally { await raw.dispose(); }
  const head = await context.request.head(target, {maxRedirects:0, timeout:15000});
  try {
    assert.equal(head.status(),404,path + ': preserve HEAD 404');
    assert.ok(!head.headers().location,path + ': no HEAD redirect');
  } finally { await head.dispose(); }
  await Promise.all([
    page.waitForURL(url => homeHandoffMatches(url, origin), {waitUntil:'domcontentloaded', timeout:30000}),
    page.goto(target, {waitUntil:'commit', timeout:30000}).catch(error => {
      if (!/ERR_ABORTED|NS_BINDING_ABORTED|interrupted by another navigation|frame was detached|cancelled/i.test(String(error.message))) throw error;
    })
  ]);
  await page.locator('header.hdr').waitFor({state:'visible',timeout:10000});
  await page.locator('h1').first().waitFor({state:'visible',timeout:10000});
  assert.ok(homeHandoffMatches(page.url(), origin), path + ': exact Home, without old query or fragment');
  return {http:404, noindex:true, final:page.url()};
}
