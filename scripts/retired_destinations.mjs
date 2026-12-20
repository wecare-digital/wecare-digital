// QA only. Never ship a public directory of retired destinations.
import {readFileSync} from 'node:fs';

const workspace = JSON.parse(readFileSync(new URL('../config/retired-workspace.json', import.meta.url)));
export const retiredDestinations = new Set([
  ...Object.keys(workspace), '/workspace/missing/nested', '/elsewhere/air', '/relay-os',
  '/sutra', '/niji-setu', '/bharat-search/intellect', '/growth',
  ...['bharat-rx', 'submit-request', 'request-amendment', 'drop-docs', 'vault',
      'shipments-track', 'request-pickup', 'leave-review', 'subscribe', 'get',
      'request-services', 'niji-setu', 'file-assist'].map(slug => '/shop/' + slug),
]);

export function isRetiredDestination(value, base = 'https://wecare.digital/') {
  let url;
  try { url = new URL(value, base); } catch { return false; }
  if (!['wecare.digital','www.wecare.digital'].includes(url.hostname)) return false;
  // Match static export URLs and encoded links using the same route identity.
  let pathname = url.pathname;
  try { pathname = decodeURIComponent(pathname); } catch { /* Keep malformed paths literal. */ }
  const path = pathname.replace(/\/+$/, '').replace(/(?:\/index)?\.html$/, '');
  return retiredDestinations.has(path) || path.startsWith('/workspace/');
}
