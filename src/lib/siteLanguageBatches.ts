/** Match the public language API limits, with headroom for UTF-8 text. */
export const MAX_BATCH_ITEMS = 30;
export const MAX_BATCH_BYTES = 20000;
export const MAX_TEXT_BYTES = 8500;

const encoder = new TextEncoder();
export const utf8Bytes = ( text: string ): number => encoder.encode( text ).length;

type Part = { source: number; text: string; before: string; after: string };
export type TranslationPlan = { count: number; parts: Part[]; batches: number[][] };

/** Split at a word boundary when possible, never inside a Unicode code point. */
function splitText ( text: string ): string[] {
  const parts: string[] = [];
  let rest = text;
  while ( utf8Bytes( rest ) > MAX_TEXT_BYTES ) {
    let end = 0;
    let bytes = 0;
    let boundary = 0;
    for ( const char of rest ) {
      const size = utf8Bytes( char );
      if ( bytes + size > MAX_TEXT_BYTES ) break;
      end += char.length;
      bytes += size;
      if ( /\s/u.test( char ) ) boundary = end;
    }
    const cut = boundary > end / 2 ? boundary : end;
    parts.push( rest.slice( 0, cut ) );
    rest = rest.slice( cut );
  }
  if ( rest ) parts.push( rest );
  return parts;
}

/** Explicit part indices keep a skipped whitespace segment or split input from shifting replies. */
export function planTranslationBatches ( texts: readonly string[] ): TranslationPlan {
  const plan: TranslationPlan = { count: texts.length, parts: [], batches: [] };
  let batch: number[] = [];
  let bytes = 0;
  texts.forEach( ( sourceText, source ) => {
    for ( const raw of splitText( sourceText ) ) {
      const text = raw.trim();
      const before = raw.slice( 0, raw.length - raw.trimStart().length );
      const after = text ? raw.slice( raw.trimEnd().length ) : '';
      const index = plan.parts.push( { source, text, before, after } ) - 1;
      if ( !text ) continue;
      const size = utf8Bytes( text );
      if ( batch.length >= MAX_BATCH_ITEMS || bytes + size > MAX_BATCH_BYTES ) {
        plan.batches.push( batch );
        batch = [];
        bytes = 0;
      }
      batch.push( index );
      bytes += size;
    }
  } );
  if ( batch.length ) plan.batches.push( batch );
  return plan;
}

export function assembleTranslations ( plan: TranslationPlan, replies: ReadonlyMap<number, string> ): string[] {
  const result = Array<string>( plan.count ).fill( '' );
  plan.parts.forEach( ( part, index ) => {
    const value = part.text ? replies.get( index ) : '';
    if ( value === undefined || ( part.text && !value.trim() ) ) throw new Error( 'Missing translation part' );
    result[ part.source ] += part.before + value.trim() + part.after;
  } );
  return result;
}
