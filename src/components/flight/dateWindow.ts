/** Booking-window and date-order helpers for the flight search form. Pure; dates are `YYYY-MM-DD`. */
export const BOOKING_WINDOW_MONTHS = 11;
const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const pad = ( n: number ) => String( n ).padStart( 2, '0' );
/** Last selectable day: `months` calendar months after `today`, the day clamped to the month's length. */
export function maxBookingDate( today: string, months: number = BOOKING_WINDOW_MONTHS ): string {
  const m = ISO.exec( today );
  if ( !m ) return '';
  const index = Number( m[ 1 ] ) * 12 + ( Number( m[ 2 ] ) - 1 ) + months;
  const year = Math.floor( index / 12 ); const month = index % 12;
  const lastDay = new Date( Date.UTC( year, month + 1, 0 ) ).getUTCDate();
  return `${ year }-${ pad( month + 1 ) }-${ pad( Math.min( Number( m[ 3 ] ), lastDay ) ) }`;
}
/** Lower bound for a date in a chain: the earlier of today and the previous chosen date, whichever is later. */
export const minForNext = ( today: string, previous?: string ): string => ( previous && previous > today ? previous : today );
/**
 * Keeps an ordered list of dates inside [min, max] and non-decreasing. Blank entries stay blank and
 * do not break the chain; invalid text is treated as blank.
 */
export function alignDates( dates: string[], min: string, max: string ): string[] {
  let floor = min;
  return dates.map( d => {
    if ( !ISO.test( d ) ) return '';
    let next = d < floor ? floor : d;
    if ( max && next > max ) next = max;
    floor = next;
    return next;
  } );
}
