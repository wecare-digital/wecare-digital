import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as catalogue from '../src/lib/publicCatalogueOrder.ts';
const row=(slug,name,href,extra={})=>({slug,name,href,blurb:name,source:'catalogue',...extra});
const menu=[{sections:[
  {heading:'',links:[{label:'Home',href:'/'}]},
  {heading:'Products',links:[{label:'New service',href:'/new/'},{label:'Atmos',children:[{label:'Nano Climate',href:'/climate/'},{label:'MatterCount',href:'/matter/',shopChildren:[{label:'Free calculator',href:'/matter/calculator/'}]}]},{label:'Paid',href:'/paid/'}]},
  {heading:'Request',links:[{label:'Track',href:'/orders/'},{label:'Subscribe',href:'/orders/'}]},
  {heading:'Refer & Earn',links:[{label:'Partner',children:[{label:'Referral',href:'/orders/'},{label:'Merchandise',href:'/merch/'}]}]},
  {heading:'Extras',links:[{label:'External',href:'https://example.com/',external:true}]}
]}];
const resolve=(label,href)=>href==='/orders/'?'/orders/#service='+label.toLowerCase():href;
const paid=[row('paid','Paid','/paid/',{sku:'PAIDSKU1',formattedPrice:'₹100.00'}),row('contribute','Contribute','/shop/contribute/',{sku:'DONATES1',showOnShopShelf:false}),row('climate','Nano Climate','/climate/',{sku:'CLIMATES',formattedPrice:'₹99.00'}),row('track','Track','/orders/#service=track',{sku:'TRACKSKU'}),row('merch','Merchandise','/merch/',{sku:'MERCHSKU'})];
const discovery=[row('matter','MatterCount','/matter/',{discoveryStatus:'Pricing not listed'}),row('tool','Free calculator','/matter/calculator/',{discoveryStatus:'Free tool'}),row('stale','Old Climate card','/climate',{discoveryStatus:'Not launched'})];
test('catalogue follows menu and includes new products, child tools, requests and contribution',()=>{
  assert.equal(typeof catalogue.buildPublicShopShelf,'function');
  const result=catalogue.buildPublicShopShelf(menu,paid,discovery,resolve);
  assert.deepEqual(result.map(r=>r.href),['/new/','/climate/','/matter/','/matter/calculator/','/paid/','/orders/#service=track','/orders/#service=subscribe','/orders/#service=referral','/merch/','/shop/contribute/']);
  assert.equal(result.find(r=>r.href==='/new/').discoveryStatus,'Pricing not listed');
  assert.equal(result.find(r=>r.href==='/new/').sku,undefined);
  assert.equal(result.find(r=>r.href==='/orders/#service=subscribe').discoveryStatus,'Sign-in required');
  assert.deepEqual(result.find(r=>r.slug==='paid'),paid[0]);
  assert.equal(result.find(r=>r.slug==='climate').formattedPrice,'₹99.00');
  assert.ok(!result.some(r=>r.slug==='stale'));
});
test('adding a priced child replaces its discovery row without duplication or lost price',()=>{
  const newPrice=row('actual-matter','MatterCount','/matter/',{sku:'MATTER01',formattedPrice:'₹199.00'});
  const result=catalogue.buildPublicShopShelf(menu,[...paid,newPrice],discovery,resolve);
  assert.equal(result.filter(r=>r.href==='/matter/').length,1);
  assert.deepEqual(result.find(r=>r.href==='/matter/'),newPrice);
  assert.equal(result[result.findIndex(r=>r.href==='/matter/')+1].href,'/matter/calculator/');
});
test('menu insertion, removal and reordering update automatically without retaining stale records',()=>{
  const reordered=[{sections:[{heading:'Products',links:[{label:'Paid',href:'/paid/'},{label:'Future',href:'/future/'}]}]}];
  const rows=catalogue.buildPublicShopShelf(reordered,paid,discovery,resolve);
  assert.deepEqual(rows.map(r=>r.href),['/paid/','/future/','/shop/contribute/']);
  assert.ok(!rows.some(r=>r.slug==='climate'||r.slug==='matter'||r.slug==='tool'||r.slug==='track'));
});

test('nested menu links retain their declared order rather than catalogue data order',()=>{
  const tree=[{sections:[{heading:'Products',links:[{label:'Family',href:'/family/',children:[{label:'Second',href:'/family/b/'},{label:'First',href:'/family/a/'}]}]}]}];
  const rows=[row('a','First','/family/a/'),row('b','Second','/family/b/'),row('root','Family','/family/')];
  assert.deepEqual(catalogue.buildPublicShopShelf(tree,rows,[],resolve).map(r=>r.slug),['root','b','a','contribute']);
});

test('explicit Shop children and retired identity follow their menu parent, removed nested products do not reappear',()=>{
  const tree=[{sections:[{heading:'Products',links:[
    {label:'Family',href:'/family/',children:[{label:'Kept',href:'/family/kept/'}],shopChildren:[{label:'Tool',href:'/family/tool/'}],shopIdentitySlug:'retired'},
    {label:'Other',href:'/other/'},
  ]}]}];
  const rows=[row('old','Old','/family/old/'),row('tool','Tool','/family/tool/'),row('kept','Kept','/family/kept/'),row('retired','Retired','/shop/'),row('root','Family','/family/'),row('other','Other','/other/')];
  assert.deepEqual(catalogue.buildPublicShopShelf(tree,rows,[],resolve).map(r=>r.slug),['root','kept','tool','retired','other','contribute']);
  tree[0].sections[0].links.shift();
  assert.deepEqual(catalogue.buildPublicShopShelf(tree,rows,[],resolve).map(r=>r.slug),['other','contribute']);
});
test('promotion to a visible menu position wins; contribution is unique and last even if in the menu',()=>{
  const tree=[{sections:[{heading:'Products',links:[
    {label:'Contribute',href:'/shop/contribute/'},
    {label:'Parent',href:'/family/',shopChildren:[{label:'Tool',href:'/family/tool/'}]},
    {label:'Next',href:'/next/'},{label:'Tool',href:'/family/tool/'},
    {label:'Contribute',href:'/checkout/?contribute=1'},
  ]}]}];
  const rows=[row('contribute','Contribute','/shop/contribute/',{sku:'DONATES1',showOnShopShelf:false}),row('tool','Tool','/family/tool/'),row('next','Next','/next/')];
  const result=catalogue.buildPublicShopShelf(tree,rows,[],resolve);
  assert.deepEqual(result.map(r=>r.href),['/family/','/next/','/family/tool/','/shop/contribute/']);
  assert.equal(result.at(-1),rows[0]);
  assert.deepEqual(catalogue.pinContributionLast([result.at(-1),result[2],result[1]]),[result[2],result[1],result.at(-1)]);
  assert.deepEqual(catalogue.pinContributionLast([]),[]);
});
