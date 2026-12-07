// Retain punctuation in exported prose. Stripping quote entities can invent
// adjacent repeated words: "an added 'in order to' to justify itself".
export function editorialText(value){
  return value
    .replace(/&(?:apos|#0*39|#x0*27|lsquo|rsquo|#0*8216|#0*8217|#x0*2018|#x0*2019);/gi,"'")
    .replace(/&(?:quot|#0*34|#x0*22|ldquo|rdquo|#0*8220|#0*8221|#x0*201c|#x0*201d);/gi,'"')
    .replace(/&(?:nbsp|#0*160|#x0*a0);/gi,' ')
    .replace(/&(?:amp|#0*38|#x0*26);/gi,'&')
    .replace(/&[a-z0-9#]+;/gi,' ');
}
export const repeatedWords=/\b(the|and|to|of|a|an|is)\s+\1\b/gi;
