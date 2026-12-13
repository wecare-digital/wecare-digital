import { accessLabel, fileMatchesOrder, parseFiles, type FileRow } from './vaultOrderDirectory';
import { buildVaultZip, readBoundedBytes } from './orderInvoiceArchive';
const API = (process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api') + '/secure-files';
const LIMIT = 64 * 1024 * 1024;
const ID = /^[A-Za-z0-9_-]{1,120}$/;
export const MAX_VAULT_ARCHIVE_FILES = 25;
const HOSTS = new Set(['wecare-digital-get.s3.us-east-1.amazonaws.com','wecare-digital-get.s3.amazonaws.com']);
export class VaultReadError extends Error {
  constructor(public status: number) { super('Vault file unavailable'); }
}
async function readJson(token: string, path: string, signal: AbortSignal) {
  const response = await fetch(API + path, {method:'GET', cache:'no-store', signal,
    headers:{Accept:'application/json', Authorization:'Bearer '+token}});
  if (!response.ok) throw new VaultReadError(response.status);
  return response.json();
}
export async function readExactVaultFile(token: string, id: string, signal: AbortSignal): Promise<FileRow> {
  if (!ID.test(id)) throw new VaultReadError(400);
  const rows = parseFiles(await readJson(token, '/mine?file='+encodeURIComponent(id), signal));
  if (rows.length !== 1 || rows[0].fileId !== id) throw new VaultReadError(404);
  return rows[0];
}
function safeExtension(contentType: string | undefined) {
  return contentType === 'application/pdf' ? 'pdf' : contentType === 'image/png' ? 'png'
    : contentType === 'image/jpeg' ? 'jpg' : contentType === 'image/webp' ? 'webp' : 'bin';
}
function pace() { return new Promise<void>(resolve => setTimeout(resolve, 275)); }
/** All exact-file preflight reads precede the first redemption. Each redemption
 * uses the unchanged paid entitlement endpoint, which rechecks access and owner.
 * A failed member never produces a partial archive or initiates payment. */
export async function collectVaultFiles(token: string, ids: string[], order: string | undefined,
  attached: readonly string[], signal: AbortSignal): Promise<{blob: Blob; filename: string}> {
  if (!ids.length || ids.length > MAX_VAULT_ARCHIVE_FILES || new Set(ids).size !== ids.length || ids.some(id=>!ID.test(id))) throw new VaultReadError(400);
  const rows: FileRow[] = [];
  let declared = 0;
  for (const id of ids) {
    if (signal.aborted) throw new VaultReadError(400);
    const row = await readExactVaultFile(token,id,signal);
    if (!fileMatchesOrder(row,order,attached) || accessLabel(row) !== 'Payment verified' || !row.paidEntitlementId) throw new VaultReadError(403);
    declared += row.sizeBytes || 0;
    if (declared > LIMIT) throw new VaultReadError(413);
    rows.push(row);
    await pace();
  }
  const entries: {name:string;data:Uint8Array}[] = [];
  let remaining = LIMIT;
  for (const row of rows) {
    if (signal.aborted || accessLabel(row) !== 'Payment verified') throw new VaultReadError(403);
    const grant = await readJson(token, '/'+encodeURIComponent(row.fileId)+'/download?grant='+encodeURIComponent(row.paidEntitlementId!), signal);
    if (typeof grant?.downloadUrl !== 'string') throw new VaultReadError(403);
    const url = new URL(grant.downloadUrl);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !HOSTS.has(url.hostname)) throw new VaultReadError(403);
    const response = await fetch(url.href,{method:'GET',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});
    const data = await readBoundedBytes(response,remaining);
    if (!data || !data.length) throw new VaultReadError(413);
    remaining -= data.length;
    entries.push({name:row.fileId+'.'+safeExtension(row.contentType),data});
    await pace();
  }
  if (signal.aborted) throw new VaultReadError(400);
  if (entries.length === 1) return {blob:new Blob([entries[0].data.slice().buffer as ArrayBuffer],{type:'application/octet-stream'}), filename:entries[0].name};
  return {blob:buildVaultZip(entries),filename:'vault-'+(order || 'files')+'.zip'};
}
