import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as rotation from '../src/lib/publicHeroRotation.ts';
import { nanoClimateHeroWords } from '../src/lib/nanoClimateHeroWords.ts';
import { shopHeroWords } from '../src/content/shopHeroWords.ts';

const paint = [
  { tint:'#fef3c7', dot:'#f0a818' },
  { tint:'#ede9fe', dot:'#9849e8' },
  { tint:'#e0f7c8', dot:'#3da35a' },
  { tint:'#e5e7eb', dot:'#374151' },
];
const colours = words => words.map(({ tint, dot }) => ({ tint, dot }));
const old = ['one','two','three','four'].map(word=>({word,tint:'#dbeafe',dot:'#2563eb'}));
test('Home words keep their exact colours and order', () => {
  assert.equal(typeof rotation.homeHeroWords, 'function');
  const words=rotation.homeHeroWords(['consumers','enterprises','climate tech','frontier tech']);
  assert.deepEqual(words.map(w=>w.word),['consumers','enterprises','climate tech','frontier tech']);
  assert.deepEqual(colours(words),paint);
});
test('the render selector overrides legacy caller colours without changing words',()=>{
  assert.equal(typeof rotation.heroWordAt,'function');
  const actual=old.map((_,i)=>rotation.heroWordAt(old,i));
  assert.deepEqual(actual.map(w=>w.word),['one','two','three','four']);
  assert.deepEqual(colours(actual),paint);
  assert.equal(old[0].tint,'#dbeafe');
});
test('static word retains its existing paint; an empty list stays empty',()=>{
  assert.equal(typeof rotation.heroWordAt,'function');
  assert.deepEqual(rotation.heroWordAt(old.slice(0,1),0),old[0]);
  assert.equal(rotation.heroWordAt([],0),undefined);
});
for(const [mode,first] of [['air','Air'],['weather','Weather']]) test(`${mode}: four actual capability words and the Home colour sequence`,()=>{
  const words=nanoClimateHeroWords(mode);
  assert.deepEqual(words.map(w=>w.word),[first,'Forecast','History','Daylight']);
  assert.deepEqual(colours(words),paint);
});
const shop={
  'grahak-os':['Channels','Workflow','Consultation','Automation'],
  'sehat':['Appointments','Booking','Coordination','Care'],
  'elsewhere-visa':['Preparation','Documents','Tracking','Requirements'],
  'elsewhere-trip':['Planning','Itinerary','Travel','Stays'],
  'expo-week':['Destinations','Discovery','Expo access','Experiences'],
  'dastavez-drafting':['Drafts','Documents','Preparation','Review'],
  'dastavez-registration':['Paperwork','Filing','Requirements','Status'],
  'dastavez-legal-reference':['Research','References','Context','Sources'],
  'guided-resolution':['Preparation','Guidance','Coordination','Support'],
  'file-assist':['Case materials','Organisation','Submission','Requirements'],
  'paperwork':['Documents','Preparation','Format','Delivery'],
  'anew':['Reflection','Perspective','Reading','Clarity'],
  'hunar-kaushal':['Skills','Learning','Practice','Progress'],
  'hunar-prastuti':['CV','Profile','Pitch deck','Experience'],
  'merchandise':['Merchandise','Fit','Delivery','Variants'],
  'kiosk':['Kiosk','Specifications','Delivery','Hardware'],
  'contribute':['Contribution','Review','Receipt','Editorial work'],
};
for(const [slug,expected] of Object.entries(shop)) test(`${slug}: four existing product cues`,()=>{
  const words=shopHeroWords(slug);
  assert.deepEqual(words.map(w=>w.word),expected);
  assert.deepEqual(colours(words),paint);
});
test('unmapped catalogue product uses truthful existing purchase-stage cues',()=>{
  const words=shopHeroWords('unknown');
  assert.deepEqual(words.map(w=>w.word),['Details','Price','Checkout','Review']);
  assert.deepEqual(colours(words),paint);
});
