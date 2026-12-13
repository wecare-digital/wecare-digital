const FILE_ID = /^[A-Za-z0-9_-]{1,120}$/;
export type FileRow = { fileId: string; displayName: string; accessState?: string; accessWindowEndsAt?: number; linkedOrderNumber?: string; contentType?: string; sizeBytes?: number; paidEntitlementId?: string };

export function parseFiles ( value: unknown ): FileRow[] {
  if ( !value || typeof value !== 'object' ) throw new Error( 'Invalid response' );
  const data = value as { files?: unknown; count?: unknown };
  if ( !Array.isArray( data.files ) || data.files.length > 100 || data.count !== data.files.length ) throw new Error( 'Invalid response' );
  const seen = new Set<string>();
  return data.files.map( ( raw: unknown ) => {
    if ( !raw || typeof raw !== 'object' ) throw new Error( 'Invalid file' );
    const row = raw as Record<string, unknown>;
    if ( typeof row.fileId !== 'string' || !FILE_ID.test( row.fileId ) || row.status !== 'active' || seen.has( row.fileId ) ) throw new Error( 'Invalid file' );
    seen.add( row.fileId );
    return {
      fileId: row.fileId,
      displayName: typeof row.displayName === 'string' && row.displayName.trim() ? row.displayName : 'Private document',
      accessState: typeof row.accessState === 'string' ? row.accessState : undefined,
      accessWindowEndsAt: typeof row.accessWindowEndsAt === 'number' ? row.accessWindowEndsAt : undefined,
      linkedOrderNumber: typeof row.linkedOrderNumber === 'string' && /^[A-Z0-9-]{8,20}$/.test( row.linkedOrderNumber ) ? row.linkedOrderNumber : undefined,
      contentType: typeof row.contentType === 'string' ? row.contentType : undefined,
      sizeBytes: typeof row.sizeBytes === 'number' && Number.isSafeInteger( row.sizeBytes ) && row.sizeBytes >= 0 ? row.sizeBytes : undefined,
      paidEntitlementId: typeof ( row.paidEntitlementId || row.paidGrantId ) === 'string'
        ? String( row.paidEntitlementId || row.paidGrantId ) : undefined,
    };
  } );
}

export function accessLabel ( row: FileRow, now = Date.now() ): string {
  switch ( row.accessState ) {
    case 'OPEN': case 'READY':
      return row.accessWindowEndsAt && row.accessWindowEndsAt * 1000 <= now ? 'Access expired' : 'Payment verified';
    case 'PAID_UNVERIFIED': return 'Confirming paid access';
    case 'UNPAID': return 'Payment required';
    case 'EXPIRED': return 'Access expired';
    default: return 'Check access';
  }
}

/** Display grouping is not an access grant. Existing exact-file APIs verify
 * ownership and paid entitlement independently. Never treat the separate Vault
 * payment order as the original order, or override conflicting original linkage. */
export function fileMatchesOrder ( row: FileRow, order?: string, attached: readonly string[] = [] ): boolean {
  return !order || ( row.linkedOrderNumber ? row.linkedOrderNumber === order : attached.includes( row.fileId ) );
}
