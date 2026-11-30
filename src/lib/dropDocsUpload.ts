/** Pure, fail-closed native F003 browser protocol. No provider or persistent browser data. */
export const F003_CONTRACT = 'F003-website-v1';
export const MAX_DOCS = 50;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 250 * 1024 * 1024;
export const HEX32 = /^[a-f0-9]{32}$/;
const TYPES: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
export type DocumentMetadata = { name: string; fileName: string; contentType: string; size: number; sha256: string };
export type UploadStatus = { orderNumber: string; expiresAt: number; documents: { documentId: string; verified: boolean }[]; readyForPayment: boolean };
export function acceptedFile ( file: File ): string | null {
  const ext = file.name.toLowerCase().split( '.' ).pop() || '';
  const type = Object.prototype.hasOwnProperty.call( TYPES, ext ) ? TYPES[ ext ] : undefined;
  return file.name.includes( '.' ) && file.name.length <= 180 && !/[\\/\x00-\x1f\x7f]/.test( file.name )
    && type && ( !file.type || file.type === type ) && file.size > 0 && file.size <= MAX_FILE_BYTES ? type : null;
}
export async function metadata ( file: File, name: string ): Promise<DocumentMetadata> {
  const contentType = acceptedFile( file );
  const cleaned = name.normalize( 'NFC' ).trim();
  if ( !contentType || !cleaned || cleaned.length > 180 || /[\x00-\x1f\x7f]/.test( cleaned ) ) throw new Error( 'INVALID_FILE_METADATA' );
  const digest = await crypto.subtle.digest( 'SHA-256', await file.arrayBuffer() );
  return { name: cleaned, fileName: file.name, contentType, size: file.size,
    sha256: Array.from( new Uint8Array( digest ), b => b.toString( 16 ).padStart( 2, '0' ) ).join( '' ) };
}
export function parseUploadStatus ( raw: unknown, number: string, count: number, expected?: string[] ): UploadStatus {
  if ( !raw || typeof raw !== 'object' ) throw new Error( 'INVALID_UPLOAD_RESPONSE' );
  const r = raw as Partial<UploadStatus> & { contract?: unknown };
  if ( r.contract !== F003_CONTRACT || r.orderNumber !== number || ( typeof r.expiresAt !== 'number' || !Number.isSafeInteger( r.expiresAt ) || r.expiresAt <= 0 )
    || !Array.isArray( r.documents ) || r.documents.length !== count || typeof r.readyForPayment !== 'boolean'
    || !r.documents.every( d => d && typeof d.documentId === 'string' && HEX32.test( d.documentId ) && typeof d.verified === 'boolean' )
    || new Set( r.documents.map( d => d.documentId ) ).size !== count
    || ( expected && r.documents.some( ( d, i ) => d.documentId !== expected[i] ) )
    || ( r.readyForPayment && !r.documents.every( d => d.verified ) ) ) throw new Error( 'INVALID_UPLOAD_RESPONSE' );
  return r as UploadStatus;
}
export function uploadTarget ( raw: unknown, documentId: string, orderNumber: string, meta: DocumentMetadata ): { url: string; headers: Record<string, string> } {
  if ( !raw || typeof raw !== 'object' ) throw new Error( 'INVALID_UPLOAD_TARGET' );
  const r = raw as { contract?: unknown; documentId?: unknown; url?: unknown; headers?: unknown };
  if ( r.contract !== F003_CONTRACT || r.documentId !== documentId || typeof r.url !== 'string' || !r.headers || typeof r.headers !== 'object' ) throw new Error( 'INVALID_UPLOAD_TARGET' );
  const url = new URL( r.url );
  const path = decodeURIComponent( url.pathname );
  const prefix = '/secure/u/service-requests/drop-docs/' + orderNumber + '/';
  const ext = meta.fileName.toLowerCase().split( '.' ).pop();
  if ( !ext || !Object.prototype.hasOwnProperty.call( TYPES, ext ) || !HEX32.test( documentId ) || !/^[a-f0-9]{64}$/.test( meta.sha256 ) ) throw new Error( 'INVALID_UPLOAD_TARGET' );
  const hosts = [ 'wecare-digital-get.s3.amazonaws.com', 'wecare-digital-get.s3.us-east-1.amazonaws.com', 'wecare-digital-get.s3-us-east-1.amazonaws.com' ];
  if ( url.protocol !== 'https:' || url.username || url.password || url.port || url.hash
    || !hosts.includes( url.hostname ) || !path.startsWith( prefix )
    || !new RegExp( '^\\d{4}-\\d{2}-\\d{2}/\\d{2}-\\d{2}-\\d{2}Z/' + documentId + '\\.' + ext + '$' ).test( path.slice( prefix.length ) )
    || url.searchParams.get( 'X-Amz-Algorithm' ) !== 'AWS4-HMAC-SHA256' ) throw new Error( 'INVALID_UPLOAD_TARGET' );
  const headers = r.headers as Record<string, unknown>;
  const checksum = btoa( String.fromCharCode( ...Array.from( { length: 32 }, ( _, i ) => parseInt( meta.sha256.slice( i * 2, i * 2 + 2 ), 16 ) ) ) );
  if ( Object.keys( headers ).length !== 4 || headers['Content-Type'] !== meta.contentType || headers['If-None-Match'] !== '*'
    || headers['x-amz-checksum-sha256'] !== checksum || headers['x-amz-server-side-encryption'] !== 'AES256' ) throw new Error( 'INVALID_UPLOAD_TARGET' );
  const signed = new Set( ( url.searchParams.get( 'X-Amz-SignedHeaders' ) || '' ).split( ';' ) );
  if ( ![ 'host', 'content-length', 'content-type', 'if-none-match', 'x-amz-checksum-sha256', 'x-amz-server-side-encryption' ].every( v => signed.has( v ) ) ) throw new Error( 'INVALID_UPLOAD_TARGET' );
  return { url: r.url, headers: headers as Record<string, string> };
}
