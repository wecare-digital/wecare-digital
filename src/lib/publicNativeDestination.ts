import inventory from '../../config/public-pages.json';
const paths = new Set(inventory.pages.map(({path}) => path === '/' ? '/' : path.replace(/\/+$/, '') + '/'));
for (const path of ['/auth/', '/checkout/', '/checkout/status/', '/checkout/success/', '/orders/request/', '/vault/']) paths.add(path);

/** Preserve route hints, never grant access. Existing customer Auth, ownership,
 * order and payment parsers still validate every query and fragment value. */
export function publicNativeDestination(raw: string): string | null {
  if (typeof raw !== 'string' || raw.length > 8192 || /[\s\\\x00-\x1f\x7f]/.test(raw) || /%0[0-9a-f]|%1[0-9a-f]|%7f/i.test(raw)) return null;
  let local: string;
  if (/^https:\/\/wecare\.digital(?:[/?#]|$)/.test(raw)) local = raw.slice('https://wecare.digital'.length);
  else if (raw.startsWith('wecare://')) local = '/' + raw.slice('wecare://'.length).replace(/^\//, '');
  else return null;
  if (!local || /^[?#]/.test(local)) local = '/' + local;
  const split = local.search(/[?#]/);
  const pathname = split < 0 ? local : local.slice(0, split);
  const suffix = split < 0 ? '' : local.slice(split);
  if (!/^\/[A-Za-z0-9/_-]*$/.test(pathname) || pathname.includes('//')) return null;
  const path = pathname === '/' ? '/' : pathname.replace(/\/+$/, '') + '/';
  if (!paths.has(path) && !/^\/(?:post\/[a-z0-9-]+|blog\/page\/[1-9][0-9]*)\/$/.test(path)) return null;
  return path + suffix;
}

/** Close existing public menu/share controls, never payment or order dialogs. */
export function closePublicNativeOverlay(doc: Document): boolean {
  const trigger = doc.querySelector<HTMLButtonElement>('button.nav-trigger[aria-expanded="true"],button.ps-action[aria-expanded="true"]');
  if (!trigger || trigger.disabled) return false;
  trigger.click();
  trigger.focus({ preventScroll: true });
  return true;
}
