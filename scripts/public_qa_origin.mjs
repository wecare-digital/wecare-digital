/** Distinguish immutable PR exports from a deliberately live observation. */
export const canonicalOrigin = new URL('https://wecare.digital/');
export const snapshotOrigin = new URL('https://127.0.0.1:4173/');
/** A pre-cut-over front-door hostname, e.g. https://<label>.wecare.digital/ (docs/runbooks/gen3-cutover.md).
 * Opt-in through PUBLIC_QA_FRONT_DOOR_ORIGIN, exact https://<label>.wecare.digital/ only, never with a snapshot. */
const frontDoorOrigin = /^https:\/\/[a-z0-9-]+\.wecare\.digital\/$/.test(process.env.PUBLIC_QA_FRONT_DOOR_ORIGIN || '')
  ? new URL(process.env.PUBLIC_QA_FRONT_DOOR_ORIGIN) : null;
export function qaOrigin() {
  const snapshot = process.env.PUBLIC_QA_SNAPSHOT === '1';
  const origin = new URL(process.env.PUBLIC_QA_BASE || canonicalOrigin.href);
  const approved = snapshot ? [snapshotOrigin.href] : [canonicalOrigin.href, ...(frontDoorOrigin ? [frontDoorOrigin.href] : [])];
  if (!approved.includes(origin.href)) {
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

/** Verify a pinned source commit using private evidence and existing Home HTML.
 * Unpinned observations are not source-revision evidence.
 */
export async function verifyQaRevision(origin, expected = process.env.PUBLIC_QA_REVISION, evidenceFile = process.env.PUBLIC_QA_EVIDENCE_FILE) {
  if (!expected) return null;
  if (!/^[a-f0-9]{40}$/.test(expected)) throw new Error('PUBLIC_QA_REVISION must be a full Git commit SHA');
  if (!evidenceFile) throw new Error('PUBLIC_QA_EVIDENCE_FILE must identify private build evidence');
  if (![canonicalOrigin.href, snapshotOrigin.href].includes(origin.href)) throw new Error('Unapproved QA origin');
  const { readFile } = await import('node:fs/promises');
  const raw = await readFile(evidenceFile, 'utf8');
  const evidence = JSON.parse(raw);
  if (evidence.revision !== expected) throw new Error('QA revision mismatch');
  if (typeof evidence.buildId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(evidence.buildId)) throw new Error('Invalid private build identifier');
  const { get } = await import('node:https');
  const html = await new Promise((resolve, reject) => {
    const request = get(new URL('/', origin), { rejectUnauthorized: origin.href !== snapshotOrigin.href, headers: { 'Cache-Control': 'no-cache' }, timeout: 15000 }, response => {
      if (response.statusCode !== 200) { response.resume(); reject(new Error('Home HTTP ' + response.statusCode)); return; }
      let value = '';
      response.setEncoding('utf8');
      response.on('data', chunk => {
        value += chunk;
        if (value.length > 5000000) { reject(new Error('Unexpected Home response')); response.destroy(); }
      });
      response.on('error', reject);
      response.on('end', () => resolve(value));
    });
    request.on('timeout', () => request.destroy(new Error('Home request timed out')));
    request.on('error', reject);
  });
  const data = [...html.matchAll(/<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script\s*>/gi)];
  if (data.length !== 1 || JSON.parse(data[0][1]).buildId !== evidence.buildId) throw new Error('QA build identifier mismatch');
  if (await readFile(evidenceFile, 'utf8') !== raw) throw new Error('Private build evidence changed during verification');
  return evidence.revision;
}
