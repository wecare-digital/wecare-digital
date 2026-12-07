import assert from 'node:assert/strict';
import {editorialText,repeatedWords,americanEnglishReview} from './export_editorial_text.mjs';
const repeats=text=>[...editorialText(text).matchAll(repeatedWords)].map(match=>match[0]);
assert.deepEqual(repeats('An added &#x27;in order to&#x27; to justify itself.'),[]);
assert.deepEqual(repeats('An added &lsquo;in order to&rsquo; to justify itself.'),[]);
assert.deepEqual(repeats('The &quot;to&quot; to review is deliberate.'),[]);
assert.deepEqual(repeats('Please check the&nbsp;the address.'),['the the']);
assert.deepEqual(repeats('Please go to &#160;to checkout.'),['to  to']);
assert.deepEqual(repeats('It is is ready.'),['is is']);
console.log('Export editorial text regression passed');

const regional=text=>[...editorialText(text).matchAll(americanEnglishReview)].map(m=>m[0]);
assert.deepEqual(regional('Organization, neighborhood, organize, color, behavior, center, customize, catalog, authorized, canceled, traveling, favorite, license, program, analyze, fulfillment'),[]);
assert.deepEqual(regional('Organisation, neighbourhood, organise, colour, behaviour, centre, customise, catalogue, authorised, cancelled, travelling, favourite, licence, programme, analyse, fulfilment'),['Organisation','neighbourhood','organise','colour','behaviour','centre','customise','catalogue','authorised','cancelled','travelling','favourite','licence','programme','analyse','fulfilment']);
assert.deepEqual(regional('An organisation&#39;s neighbourhood'),['organisation','neighbourhood']);
assert.deepEqual(regional('unorganized colors centerpiece organizational'),[]);
console.log('American English editorial convention regression passed');
