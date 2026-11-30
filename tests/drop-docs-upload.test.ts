import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptedFile, metadata, parseUploadStatus, uploadTarget, F003_CONTRACT, MAX_FILE_BYTES } from '../src/lib/dropDocsUpload.ts';

const order = 'WD-ORD-7ZTSG8X7';
const id = 'a'.repeat( 32 );
const another = 'b'.repeat( 32 );

test( 'native upload accepts only bounded PDF/JPEG/PNG, hashes actual file bytes', async () => {
  const file = new File( [ 'abc' ], 'synthetic.pdf', { type: 'application/pdf' } );
  assert.equal( acceptedFile( file ), 'application/pdf' );
  const m = await metadata( file, ' Document ' );
  assert.equal( m.sha256, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' );
  assert.equal( m.name, 'Document' );
  assert.equal( acceptedFile( new File( [ 'x' ], 'archive.zip', { type: 'application/zip' } ) ), null );
  assert.equal( acceptedFile( new File( [ 'x' ], 'spoof.pdf', { type: 'image/png' } ) ), null );
  assert.equal( acceptedFile( new File( [], 'empty.jpg', { type: 'image/jpeg' } ) ), null );
  assert.equal( acceptedFile( new File( [ new Uint8Array( MAX_FILE_BYTES + 1 ) ], 'big.png', { type: 'image/png' } ) ), null );
} );

test( 'status cannot change order, file identity, file count, or claim unverified readiness', () => {
  const raw = { contract: F003_CONTRACT, orderNumber: order, expiresAt: 2000000000,
    documents: [ { documentId: id, verified: false }, { documentId: another, verified: true } ], readyForPayment: false };
  assert.equal( parseUploadStatus( raw, order, 2, [ id, another ] ).documents.length, 2 );
  assert.throws( () => parseUploadStatus( raw, 'WD-ORD-2AAAAAAA', 2 ) );
  assert.throws( () => parseUploadStatus( raw, order, 1 ) );
  assert.throws( () => parseUploadStatus( raw, order, 2, [ another, id ] ) );
  assert.throws( () => parseUploadStatus( { ...raw, readyForPayment: true }, order, 2 ) );
  assert.throws( () => parseUploadStatus( { ...raw, documents: [ raw.documents[0], raw.documents[0] ] }, order, 2 ) );
} );

test( 'only the exact signed private AWS object and required headers are accepted', async () => {
  const m = await metadata( new File( [ 'abc' ], 'synthetic.pdf', { type: 'application/pdf' } ), 'Document' );
  const q = new URLSearchParams( { 'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-SignedHeaders': 'content-length;content-type;host;if-none-match;x-amz-checksum-sha256;x-amz-server-side-encryption' } );
  const url = 'https://wecare-digital-get.s3.us-east-1.amazonaws.com/secure/u/service-requests/drop-docs/' + order + '/2026-11-30/00-00-00Z/' + id + '.pdf?' + q;
  const headers = { 'Content-Type': 'application/pdf', 'If-None-Match': '*',
    'x-amz-checksum-sha256': Buffer.from( m.sha256, 'hex' ).toString( 'base64' ), 'x-amz-server-side-encryption': 'AES256' };
  const raw = { contract: F003_CONTRACT, documentId: id, url, headers };
  assert.equal( uploadTarget( raw, id, order, m ).url, url );
  assert.throws( () => uploadTarget( { ...raw, url: url.replace( 'wecare-digital-get.s3.us-east-1.amazonaws.com', 'example.com' ) }, id, order, m ) );
  assert.throws( () => uploadTarget( { ...raw, url: url.replace( id, another ) }, id, order, m ) );
  assert.throws( () => uploadTarget( { ...raw, headers: { ...headers, Authorization: 'not-allowed' } }, id, order, m ) );
  assert.throws( () => uploadTarget( { ...raw, headers: { ...headers, 'If-None-Match': 'unsafe' } }, id, order, m ) );
} );
