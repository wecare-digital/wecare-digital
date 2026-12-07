import React from 'react';
import { searchHighlightParts } from '../lib/navigationSearch';

/** Only literal source words are emphasized; React escapes text and preserves normal browsing. */
export default function SearchMatchText( { text, query }: { text: string; query: string } ) {
  if ( !query.trim() ) return <>{ text }</>;
  return <>{ searchHighlightParts( text, query ).map( ( part, index ) => part.match
    ? <mark key={ index } className="public-search-match">{ part.text }</mark>
    : <React.Fragment key={ index }>{ part.text }</React.Fragment> ) }</>;
}
