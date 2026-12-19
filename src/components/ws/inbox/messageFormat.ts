export const formats = [
  { name: 'Bold', mark: '*', label: 'B', tag: 'strong' },
  { name: 'Italic', mark: '_', label: 'I', tag: 'em' },
  { name: 'Strikethrough', mark: '~', label: 'S', tag: 's' },
  { name: 'Monospace', mark: '```', label: 'Mono', tag: 'code' },
] as const;

export function formatSelection ( text: string, start: number, end: number, mark: string ) {
  const before = text.slice( 0, start );
  const after = text.slice( end );
  const part = text.slice( start, end );
  const undo = before.endsWith( mark ) && after.startsWith( mark );
  const shift = undo ? -mark.length : mark.length;
  return {
    text: undo ? before.slice( 0, -mark.length ) + part + after.slice( mark.length ) : before + mark + part + mark + after,
    start: start + shift,
    end: end + shift,
  };
}

// Approximate WhatsApp formatting with plain text segments. Never render draft HTML.
export function previewParts ( text: string ) {
  return text.split( /(```[\s\S]+?```|\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/g ).map( ( part, i ) => {
    const format = i % 2 ? formats.find( f => part.startsWith( f.mark ) ) : undefined;
    return format ? { tag: format.tag, text: part.slice( format.mark.length, -format.mark.length ) }
      : { tag: 'span' as const, text: part };
  } );
}
