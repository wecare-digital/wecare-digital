/** Distinguish immutable PR exports from a deliberately live observation. */
export const canonicalOrigin = new URL('https://wecare.digital/');
export const snapshotOrigin = new URL('https://127.0.0.1:4173/');
export function qaOrigin() {
  const snapshot = process.env.PUBLIC_QA_SNAPSHOT === '1';
  const origin = new URL(process.env.PUBLIC_QA_BASE || canonicalOrigin.href);
  if (origin.href !== (snapshot ? snapshotOrigin.href : canonicalOrigin.href)) {
    throw new Error('Use only the approved public origin or the fixed loopback snapshot.');
  }
  return {origin, snapshot};
}
export const pathOf = path => path === '/' ? '/' : path.replace(/\/+$/, '') + '/';
export function authGateMatches(url, origin, returnPath) {
  const u = new URL(url);
  const value = u.searchParams.get('return');
  return u.origin === origin.origin && pathOf(u.pathname) === '/auth/' &&
    typeof value === 'string' && pathOf(value) === returnPath &&
    !value.includes('?') && !value.includes('#') && !value.includes('//');
}
export async function verifyAuthGate(page, origin, returnPath) {
  await page.waitForURL(url => authGateMatches(url.href, origin, returnPath), {waitUntil:'domcontentloaded',timeout:15000});
  if (!authGateMatches(page.url(), origin, returnPath)) throw new Error('Unexpected sign-in destination');
}

/** Exact revision guard shared by live/immutable QA. Never bypass TLS for a live site.
 * Keep legacy individual commands usable without a pin; the release suite requires it.
 */
export async function verifyQaRevision(origin, expected = process.env.PUBLIC_QA_REVISION) {
  if (!expected) return null;
  if (!/^[a-f0-9]{40}$/.test(expected)) throw new Error('PUBLIC_QA_REVISION must be a full Git commit SHA');
  const url = new URL('/revision.txt', origin);
  const { get } = await import('node:https');
  const actual = await new Promise((resolve, reject) => {
    const request = get(url, { rejectUnauthorized: origin.href !== snapshotOrigin.href, headers: { 'Cache-Control': 'no-cache' }, timeout: 15000 }, response => {
      if (response.statusCode !== 200) { response.resume(); reject(new Error('Revision endpoint HTTP ' + response.statusCode)); return; }
      let value = '';
      response.setEncoding('utf8');
      response.on('data', chunk => {
        value += chunk;
        if (value.length > 128) { reject(new Error('Unexpected revision response')); response.destroy(); }
      });
      response.on('error', reject);
      response.on('end', () => resolve(value.trim()));
    });
    request.on('timeout', () => request.destroy(new Error('Revision endpoint timed out')));
    request.on('error', reject);
  });
  if (actual !== expected) throw new Error('QA revision mismatch: expected ' + expected + ', observed ' + actual);
  return actual;
}

/** An intentional QA redirect must land on the exact same-origin destination,
 * including its query and fragment. Never confuse payment recovery with a new review. */
export function exactQaRedirectMatches(url, origin, destination) {
  const expected = new URL(destination, origin);
  return expected.origin === origin.origin && new URL(url).href === expected.href;
}
