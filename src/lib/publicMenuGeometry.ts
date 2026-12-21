interface PublicMenuViewport { left: number; top: number; width: number; height: number }
interface PublicMenuAnchor { left: number; right: number; top?: number; bottom: number }
interface PublicMenuGeometryInput {
  viewport: PublicMenuViewport;
  anchor: PublicMenuAnchor;
  headerBottom: number;
  direction: string;
  safeLeft: number;
  safeRight: number;
  safeBottom: number;
  verticalSegments?: readonly { top: number; height: number }[];
  horizontalSegments?: readonly { left: number; width: number }[];
}

/** Intersect the visual viewport with the fold pane containing the trigger. */
export function menuViewportWithinPane( viewport: PublicMenuViewport, anchor: Pick<PublicMenuAnchor, 'left' | 'right'>, horizontalSegments?: PublicMenuGeometryInput['horizontalSegments'] ): PublicMenuViewport {
  const center = ( anchor.left + anchor.right ) / 2;
  const panes = ( horizontalSegments || [] ).filter( pane => Number.isFinite( pane.left ) && Number.isFinite( pane.width ) && pane.width > 0 )
    .map( pane => ( { left: Math.max( pane.left, viewport.left ), right: Math.min( pane.left + pane.width, viewport.left + viewport.width ) } ) )
    .filter( pane => pane.right > pane.left );
  const pane = panes.find( pane => center >= pane.left && center <= pane.right )
    || panes.sort( ( a, b ) => ( b.right - b.left ) - ( a.right - a.left ) )[0];
  return pane ? { ...viewport, left: pane.left, width: pane.right - pane.left } : viewport;
}

/** Layout-viewport coordinates, constrained to the current visible viewport. */
export function publicMenuGeometry( { viewport, anchor, headerBottom, direction, safeLeft, safeRight, safeBottom, horizontalSegments, verticalSegments }: PublicMenuGeometryInput ) {
  let v = menuViewportWithinPane( viewport, anchor, horizontalSegments );
  // Reuse the intersection calculation on the vertical axis for tabletop posture.
  if ( verticalSegments?.length ) {
    const vertical = menuViewportWithinPane(
      { ...v, left: v.top, width: v.height },
      { left: anchor.top ?? anchor.bottom, right: anchor.bottom },
      verticalSegments.map( pane => ( { left: pane.top, width: pane.height } ) ),
    );
    v = { ...v, top: vertical.left, height: vertical.width };
  }
  const compact = v.width < 768;
  const gutter = compact ? 16 : 24;
  const leftEdge = v.left + Math.min( Math.max( gutter, safeLeft ), v.width / 3 );
  const rightEdge = v.left + v.width - Math.min( Math.max( gutter, safeRight ), v.width / 3 );
  const usableWidth = Math.max( 1, rightEdge - leftEdge );
  const rtl = direction === 'rtl';
  const anchoredRoom = rtl ? anchor.right - leftEdge : rightEdge - anchor.left;
  const fullWidth = compact || v.width <= 1024;
  const width = Math.floor( fullWidth ? Math.min( 760, usableWidth ) : Math.min( 760, usableWidth, Math.max( 500, anchoredRoom ) ) );
  const idealLeft = fullWidth ? leftEdge : rtl ? anchor.right - width : anchor.left;
  const left = Math.min( Math.max( idealLeft, leftEdge ), rightEdge - width );
  const topEdge = v.top + Math.min( 8, v.height / 4 );
  const bottom = v.top + v.height - Math.min( Math.max( 16, safeBottom + 8 ), v.height / 4 );
  const minimumHeight = Math.min( 160, Math.max( 0, bottom - topEdge ) );
  const preferredTop = Math.max( topEdge, compact ? headerBottom + 4 : anchor.bottom + 8 );
  const top = Math.min( preferredTop, bottom - minimumHeight );
  const maxHeight = Math.max( 0, Math.floor( bottom - top ) );
  const columns = compact || width < 460 ? 1 : width < 680 ? 2 : 3;
  return { left, top, width, maxHeight, columns, tight: width < 240 };
}
