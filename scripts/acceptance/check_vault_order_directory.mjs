import assert from 'node:assert/strict';
import { parseFiles, accessLabel, fileMatchesOrder } from '../../src/lib/vaultOrderDirectory.ts';

const row = { fileId: 'synthetic_file-1', displayName: 'Synthetic PDF', status: 'active', accessState: 'READY', accessWindowEndsAt: 1000 };
assert.deepEqual( parseFiles( { files: [], count: 0 } ), [] );
const parsed = parseFiles( { files: [ row ], count: 1 } );
assert.equal( parsed[0].fileId, row.fileId );
assert.equal( parsed[0].displayName, row.displayName );
assert.equal( accessLabel( parsed[0], 999999 ), 'Payment verified' );
assert.equal( accessLabel( parsed[0], 1000000 ), 'Access expired' );
assert.equal( accessLabel( { ...parsed[0], accessState: 'UNPAID' }, 0 ), 'Payment required' );
assert.equal( accessLabel( { ...parsed[0], accessState: 'PAID_UNVERIFIED' }, 0 ), 'Confirming paid access' );
assert.equal( accessLabel( { ...parsed[0], accessState: undefined }, 0 ), 'Check access' );
for ( const value of [
  null, { files: [], count: 1 }, { files: 'invalid', count: 0 },
  { files: [ { ...row, fileId: '../private' } ], count: 1 },
  { files: [ { ...row, status: 'revoked' } ], count: 1 },
  { files: [ row, row ], count: 2 }, { files: Array( 101 ).fill( row ), count: 101 },
] ) assert.throws( () => parseFiles( value ) );
assert.equal( parseFiles( { files: [ { ...row, displayName: '' } ], count: 1 } )[0].displayName, 'Private document' );
console.log( 'Vault directory synthetic response and access-label checks passed' );

const linked = parseFiles({files:[{...row,linkedOrderNumber:'WD-ORD-TEST2345',vaultOrderNumber:'WD-ORD-OTHER2345',paidEntitlementId:'fixture-grant'}],count:1})[0];
assert.equal(fileMatchesOrder(linked,'WD-ORD-TEST2345'),true);
assert.equal(fileMatchesOrder(linked,'WD-ORD-OTHER2345'),false);
assert.equal(fileMatchesOrder(linked,'WD-ORD-OTHER2345',[linked.fileId]),false);
assert.equal(fileMatchesOrder({...linked,linkedOrderNumber:undefined},'WD-ORD-OTHER2345',[linked.fileId]),true);
assert.equal(fileMatchesOrder(linked,undefined),true);
