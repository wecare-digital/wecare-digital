import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import stateCatalogue from '../src/content/bharatStates.json' with {type:'json'};
import directory from '../src/content/bharatSearch.json' with {type:'json'};
import * as heroModule from '../src/content/bharatSearchHeroes.ts';
import {publicControlShareUrl} from '../src/lib/publicControlRoutes.ts';
const states=stateCatalogue.states;
const read=path=>readFileSync(path,'utf8');
test('canonical brand and separate rotating line; Home remains unchanged',()=>{
 const badge=read('src/components/BrandBadge.tsx'),hero=read('src/components/RotatingHero.tsx');
 assert.equal((badge.match(/<BrandMark\s*\/>/g)||[]).length,1);
 assert.match(badge,/brand-attribution-reveal \.42s/);
 assert.match(badge,/prefers-reduced-motion:no-preference/);
 assert.match(badge,/forced-colors:none/);
 assert.match(hero,/<BrandBadge label=\{ eyebrowLabel \} publisher \/>/);
 assert.doesNotMatch(hero,/pillAfterFrame\s*[:=]|pillPrefix\s*[:=]/);
 assert.equal((hero.match(/<RotatingPill key=/g)||[]).length,2);
 assert.doesNotMatch(read('src/pages/index.tsx'),/<BrandBadge|className="rh-eyebrow"/);
 const heroes=heroModule.BHARAT_SEARCH_HEROES;
 assert.deepEqual(Object.keys(heroes),directory.pages.map(p=>p.id));
 for(const h of Object.values(heroes)){assert.equal(h.words.length,4);assert.equal(new Set(h.words.map(w=>w.word)).size,4);assert.equal(new Set(h.words.map(w=>w.tint)).size,4);}
});
test('all 27 Geography tabs and 36 historical profiles; share only public scope',()=>{
 const geo=directory.pages.find(p=>p.id==='geography');
 assert.equal(geo.tabs.length,27);assert.equal(directory.pages.reduce((n,p)=>n+p.tabs.length,0),126);
 for(const id of ['my-area','states-and-uts','panchayats','municipalities','wards','mps','mlas','mlcs','councillors','panchayat-members','government-offices','government-officers','public-facilities','jurisdictions'])assert.ok(geo.tabs.some(t=>t.id===id),id);
 assert.equal(stateCatalogue.referenceYear,2011);assert.equal(states.length,36);assert.equal(new Set(states.map(s=>s.id)).size,36);
 assert.equal(states.filter(s=>s.type==='State').length,28);
 assert.equal(states.reduce((n,s)=>n+s.population,0),1210854977);
 for(const s of states){assert.equal(new URL(s.sourceUrl).protocol,'https:');assert.ok(s.sourceName&&s.boundaryNote&&s.population>0);}
 const profile=read('src/components/public/BharatStateProfile.tsx');
 assert.match(profile,/<Select/);assert.match(profile,/<Tabs/);assert.match(profile,/state:'unpublished'/);
 assert.doesNotMatch(profile,/\bfetch\s*\(|href=\{state.sourceUrl\}/);
 const c='https://wecare.digital/bharat-search/geography/';
 const id=states[0].id;
 assert.equal(publicControlShareUrl(c,c+'?tab=municipalities&state='+id+'&query=private#private'),c+'?tab=municipalities&state='+id);
 assert.equal(publicControlShareUrl(c,c+'?state=unknown'),c);
 assert.equal(publicControlShareUrl(c,c+'?state='+id+'&state='+id),c);
});