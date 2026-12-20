/**
 * Exact WS contact links only. No phone/name guessing and no query-array coercion.
 * Reject path-control characters before a contact ID can become an API path segment.
 */
export function parseWsContactId(value: unknown): string | null {
  if (typeof value !== 'string' || !value || value.length > 256 || /[\s\\/%?#]/.test(value) || Array.from(value).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) || value === '.' || value === '..') return null;
  try { encodeURIComponent(value); } catch { return null; }
  return value;
}

export function matchesWsContactId(contact: { contactId?: string; id?: string } | null | undefined, id: string): boolean {
  return !!contact && (contact.contactId === id || contact.id === id);
}

export function wsCustomerRecordPath(value: unknown): string | null {
  const id = parseWsContactId(value);
  return id ? '/ws/customers?contact=' + encodeURIComponent(id) : null;
}

export function wsInboxContactPath(value: unknown): string | null {
  const id = parseWsContactId(value);
  return id ? '/ws/inbox?contactId=' + encodeURIComponent(id) : null;
}

/** Legacy message endpoints may return a broader sample. Never display a row
 * from another contact in an exact-contact thread, even if its phone matches. */
export function exactWsContactRows<T extends { contactId?: string }>(rows: readonly T[], id: string): T[] {
  return rows.filter(row => row.contactId === id);
}

/** One active lookup per directory instance; older responses cannot commit. */
export function createWsContactLookupFence() {
  let latest = 0;
  return {
    begin: () => ++latest,
    isCurrent: (generation: number) => generation === latest,
    cancel: (generation?: number) => { if (generation === undefined || generation === latest) latest += 1; },
  };
}
type Value = string | string[] | undefined;

/** Undefined means ordinary search. Null is an ambiguous or invalid bookmark.
 * Never substitute a name, phone, or the first search result for a linked ID. */
export function paymentCustomerId(query: {customer?: Value; contactId?: Value}) {
  const {customer, contactId} = query;
  if (customer === undefined && contactId === undefined) return undefined;
  if (customer !== undefined && contactId !== undefined && customer !== contactId) return null;
  return parseWsContactId(customer ?? contactId);
}
