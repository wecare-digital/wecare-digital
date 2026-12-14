/** Current public routes and indexability. No retired URL registry. */
export const ORIGIN = 'https://wecare.digital';
const DYNAMIC = /^\/(?:post\/[a-z0-9][a-z0-9-]*|blog\/page\/(?:[2-9]|[1-9]\d+)|blog\/topic\/[a-z0-9][a-z0-9-]*(?:\/page\/(?:[2-9]|[1-9]\d+))?|shop\/(?:[a-z0-9][a-z0-9-]*|page\/(?:[2-9]|[1-9]\d+)))$/;
const PROTECTED = /^\/(?:workspace|ws|api|auth|checkout|vault|get|r|404)(?:\/|$)|^\/orders\/request(?:\/|$)/;
export function isPublicRoute(route, registered) {
  return !PROTECTED.test(route) && (registered.has(route) || DYNAMIC.test(route));
}
function attr(tag, name) {
  const m = new RegExp('(?:^|\\s)' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : '';
}
export function isIndexableHtml(html, route) {
  const head = /<head\b[^>]*>([\s\S]*?)<\/head>/i.exec(html)?.[1];
  if (!head) return false;
  const markup = head.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  const canonical = (markup.match(/<link\b[^>]*>/gi) || []).filter(tag => attr(tag, 'rel').toLowerCase().split(/\s+/).includes('canonical'));
  const expected = ORIGIN + (route === '/' ? '/' : route + '/');
  if (canonical.length !== 1 || attr(canonical[0], 'href') !== expected) return false;
  for (const tag of markup.match(/<meta\b[^>]*>/gi) || []) {
    if (attr(tag, 'http-equiv').toLowerCase() === 'refresh') return false;
    if (/^(robots|googlebot|bingbot)$/i.test(attr(tag, 'name')) && /(^|[\s,])(noindex|none)([\s,]|$)/i.test(attr(tag, 'content'))) return false;
  }
  return true;
}
