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

// American English is the editorial default. Flag possible regional variants;
// names, quotations, legal text and legitimate regional terminology need review.
export const americanEnglishReview=/\b(?:organis(?:ation|ations|ational|e|es|ed|ing|er|ers)|neighbour(?:s|hood|hoods|ing|ly)?|colour(?:s|ed|ing|ful|less)?|behaviour(?:s|al)?|centre(?:s|d)?|centred|customis(?:e|es|ed|ing|ation)|catalogue(?:s|d)?|authoris(?:e|es|ed|ing|ation|ations)|recognis(?:e|es|ed|ing)|optimis(?:e|es|ed|ing|ation)|localis(?:e|es|ed|ing|ation)|prioritis(?:e|es|ed|ing|ation)|standardis(?:e|es|ed|ing|ation)|licence(?:s)?|defence|offence|cancelled|cancelling|traveller(?:s)?|travelling|favourite(?:s)?|labour|honour(?:s|ed|ing)?|programme(?:s)?|analys(?:e|es|ed|ing)|fulfil(?:led|ling|ment|s)?|grey)\b/gi;
