import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as catalogue from '../src/lib/publicCatalogueOrder.ts';
const row=(slug,name,href,extra={})=>({slug,name,href,blurb:name,source:'catalogue',...extra});
const menu=[{sections:[
  {heading:'',links:[{label:'Home',href:'/'}]},
  {heading:'Products',links:[{label:'New service',href:'/new/'},{label:'Atmos',children:[{label:'Nano Climate',href:'/climate/'},{label:'MatterCount',href:'/matter/'}]},{label:'Paid',href:'/paid/'}]},
  {heading:'Request',links:[{label:'Track',href:'/orders/'},{label:'Subscribe',href:'/orders/'}]},
  {heading:'Refer & Earn',links:[{label:'Partner',children:[{label:'Referral',href:'/orders/'},{label:'Merchandise',href:'/merch/'}]}]},
  {heading:'Extras',links:[{label:'External',href:'https://example.com/',external:true}]}
]}];
const resolve=(label,href)=>href==='/orders/'?'/orders/#service='+label.toLowerCase():href;
const paid=[row('paid','Paid','/paid/',{sku:'PAIDSKU1',formattedPrice:'₹100.00'}),row('contribute','Contribute','/contribute/',{sku:'DONATES1',showOnShopShelf:false}),row('climate','Nano Climate','/climate/',{sku:'CLIMATES',formattedPrice:'₹99.00'}),row('track','Track','/orders/#service=track',{sku:'TRACKSKU'}),row('merch','Merchandise','/merch/',{sku:'MERCHSKU'})];
const discovery=[row('matter','MatterCount','/matter/',{discoveryStatus:'Pricing not listed'}),row('tool','Free calculator','/matter/calculator/',{discoveryStatus:'Free tool'}),row('stale','Old Climate card','/climate',{discoveryStatus:'Not launched'})];
test('catalogue follows menu and includes new products, child tools, requests and contribution',()=>{
  assert.equal(typeof catalogue.buildPublicShopShelf,'function');
  const result=catalogue.buildPublicShopShelf(menu,paid,discovery,resolve);
  assert.deepEqual(result.map(r=>r.href),['/new/','/climate/','/matter/','/matter/calculator/','/paid/','/orders/#service=track','/orders/#service=subscribe','/orders/#service=referral','/merch/','/contribute/']);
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
test('menu insertion and reordering update automatically; non-menu commerce remains visible',()=>{
  const reordered=[{sections:[{heading:'Products',links:[{label:'Paid',href:'/paid/'},{label:'Future',href:'/future/'}]}]}];
  const rows=catalogue.buildPublicShopShelf(reordered,paid,[],resolve);
  assert.deepEqual(rows.slice(0,2).map(r=>r.href),['/paid/','/future/']);
  assert.ok(rows.some(r=>r.slug==='contribute'));
  assert.ok(rows.some(r=>r.slug==='climate'));
});

test('nested menu links retain their declared order rather than catalogue data order',()=>{
  const tree=[{sections:[{heading:'Products',links:[{label:'Family',href:'/family/',children:[{label:'Second',href:'/family/b/'},{label:'First',href:'/family/a/'}]}]}]}];
  const rows=[row('a','First','/family/a/'),row('b','Second','/family/b/'),row('root','Family','/family/')];
  assert.deepEqual(catalogue.buildPublicShopShelf(tree,rows,[],resolve).map(r=>r.slug),['root','b','a']);
});
