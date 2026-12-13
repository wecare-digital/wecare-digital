import { fetchInvoiceUrl } from './customerInvoice';
import type { LinkedReceipt } from './customerLinkedReceipts';

const MAX_BYTES = 64 * 1024 * 1024;
const MAX_FILES = 100;
const PNG_SIGNATURE = [137,80,78,71,13,10,26,10];
type Entry = { name: string; data: Uint8Array };
type ArchiveResult = { kind: 'ok'; blob: Blob; filename: string } | { kind: 'expired' | 'none' | 'failed' | 'too-large' };

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** A bounded ZIP32 archive of already-compressed PNGs; no network or payment side effects. */
function buildBoundedZip(entries: Entry[], permitted: (entry: Entry) => boolean): Blob {
  if (!entries.length || entries.length > MAX_FILES) throw new Error('Invalid archive size');
  const parts: ArrayBuffer[] = [], directory: ArrayBuffer[] = [];
  const names = new Set<string>();
  let offset = 0, centralSize = 0, total = 0;
  for (const { name, data } of entries) {
    if (names.has(name) || !permitted({name, data})) throw new Error('Invalid archive entry');
    names.add(name);
    total += data.length;
    if (total > MAX_BYTES) throw new Error('Archive too large');
    const filename = new TextEncoder().encode(name);
    const checksum = crc32(data);
    const local = new ArrayBuffer(30 + filename.length);
    const a = new DataView(local);
    a.setUint32(0, 0x04034b50, true);
    a.setUint16(4, 20, true);
    a.setUint16(12, 33, true); // DOS date: 1980-01-01.
    a.setUint32(14, checksum, true);
    a.setUint32(18, data.length, true);
    a.setUint32(22, data.length, true);
    a.setUint16(26, filename.length, true);
    new Uint8Array(local, 30).set(filename);
    const central = new ArrayBuffer(46 + filename.length);
    const b = new DataView(central);
    b.setUint32(0, 0x02014b50, true);
    b.setUint16(4, 20, true);
    b.setUint16(6, 20, true);
    b.setUint16(14, 33, true);
    b.setUint32(16, checksum, true);
    b.setUint32(20, data.length, true);
    b.setUint32(24, data.length, true);
    b.setUint16(28, filename.length, true);
    b.setUint32(42, offset, true);
    new Uint8Array(central, 46).set(filename);
    parts.push(local, data.slice().buffer as ArrayBuffer);
    directory.push(central);
    offset += local.byteLength + data.length;
    centralSize += central.byteLength;
  }
  const end = new ArrayBuffer(22);
  const d = new DataView(end);
  d.setUint32(0, 0x06054b50, true);
  d.setUint16(8, entries.length, true);
  d.setUint16(10, entries.length, true);
  d.setUint32(12, centralSize, true);
  d.setUint32(16, offset, true);
  return new Blob([...parts, ...directory, end], { type: 'application/zip' });
}

export function buildInvoiceZip(entries: Entry[]): Blob {
  return buildBoundedZip(entries, ({name, data}) => /^[A-Za-z0-9_-]+\.png$/.test(name)
    && PNG_SIGNATURE.every((byte, i) => data[i] === byte));
}

/** Private file names are generated from validated file IDs; no path separators,
 * executable entries, zip recursion, or original untrusted filenames. */
export function buildVaultZip(entries: Entry[]): Blob {
  return buildBoundedZip(entries, ({name, data}) =>
    /^[A-Za-z0-9_-]{1,120}\.(pdf|png|jpg|webp|bin)$/.test(name) && data.length > 0);
}

export async function readBoundedBytes(response: Response, remaining: number): Promise<Uint8Array | null> {
  if (!response.ok || !response.body) throw new Error('Invoice unavailable');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        size += value.byteLength;
        if (size > remaining) { await reader.cancel(); return null; }
        chunks.push(value);
      }
    }
  } finally { reader.releaseLock(); }
  const data = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.byteLength; }
  return data;
}

async function readBoundedPng(response: Response, remaining: number): Promise<Uint8Array | null> {
  const data = await readBoundedBytes(response, remaining);
  if (data && !PNG_SIGNATURE.every((byte, i) => data[i] === byte)) throw new Error('Invalid invoice');
  return data;
}

/** Each member uses the unchanged owner-scoped signed grant. No partial ZIP is reported
 * as complete, no credentials are sent to the media bucket, and no invoice is regenerated. */
export async function collectOrderInvoiceArchive(
  token: string, orderNumber: string, originalRef: string, originalDate: number,
  refs: string[], signal: AbortSignal, linked: readonly LinkedReceipt[] = [],
): Promise<ArchiveResult> {
  if (!refs.length) return { kind: 'none' };
  if (refs.length > MAX_FILES) return { kind: 'too-large' };
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(orderNumber) ||
      new Set(refs).size !== refs.length ||
      refs.some(ref => ref !== '' && !/^WD-PAY-[A-Z0-9]{6,28}$/.test(ref))) return { kind: 'failed' };
  const entries: Entry[] = [];
  const childByRef = new Map(linked.map(row=>[row.referenceId,row]));
  if (childByRef.size!==linked.length || linked.some(row=>!/^WD-PAY-[A-Z0-9]{6,28}$/.test(row.referenceId)
    || !/^[A-Z0-9-]{8,20}$/.test(row.orderNumber) || row.orderNumber===orderNumber
    || !Number.isSafeInteger(row.createdAt) || row.createdAt<=0)) return {kind:'failed'};
  let remaining = MAX_BYTES;
  try {
    for (const ref of refs) {
      // The grant endpoint admits five requests per second. Pace this separate
      // user-initiated action; no automated retries or rate-limit bypass.
      await new Promise<void>(resolve => setTimeout(resolve, 275));
      if (signal.aborted) return { kind: 'failed' };
      const child = childByRef.get(ref);
      const grant = child ? await fetchInvoiceUrl(token, child.referenceId, child.createdAt, undefined, signal)
        : await fetchInvoiceUrl(token, originalRef, originalDate, ref || undefined, signal);
      if (grant.kind === 'expired') return { kind: 'expired' };
      if (grant.kind === 'none') return { kind: 'none' };
      if (grant.kind !== 'ok' || signal.aborted) return { kind: 'failed' };
      const response = await fetch(grant.url, {
        method: 'GET', credentials: 'omit', cache: 'no-store', redirect: 'error',
        referrerPolicy: 'no-referrer', signal,
      });
      const data = await readBoundedPng(response, remaining);
      if (data === null) return { kind: 'too-large' };
      remaining -= data.length;
      entries.push({ name: child ? 'invoice-' + child.orderNumber + '-' + child.referenceId + '.png'
        : 'invoice-' + orderNumber + (ref ? '-' + ref : '') + '.png', data });
    }
    if (signal.aborted) return { kind: 'failed' };
    return { kind: 'ok', blob: buildInvoiceZip(entries), filename: 'invoices-' + orderNumber + '.zip' };
  } catch { return { kind: 'failed' }; }
}

export function downloadInvoiceArchive(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  try { anchor.click(); } finally {
    anchor.remove();
    // Allow native download handoff before releasing the local blob.
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}
