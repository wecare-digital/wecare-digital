import assert from 'node:assert/strict';
import {test} from 'node:test';
import {observeClosingBandMotion} from '../src/lib/closingBandMotion.ts';
function fixture({reduced=false, height=800, targetHeight=60, supported=true}={}) {
  const children=Array.from({length:8},()=>({
    attributes:new Set(), starts:0, getBoundingClientRect(){return {height:targetHeight};},
    setAttribute(name){this.attributes.add(name);this.starts++;},
    removeAttribute(name){this.attributes.delete(name);}
  }));
  const observers=[], focus=new Map(), changes=new Map();
  const root={attributes:new Set(),starts:0,getBoundingClientRect(){return {height:targetHeight};},
    setAttribute(name){this.attributes.add(name);this.starts++;},removeAttribute(name){this.attributes.delete(name);},
    querySelectorAll(selector){this.selector=selector;return children;},
    addEventListener(name,fn){focus.set(name,fn);},removeEventListener(name){focus.delete(name);}};
  const media={matches:reduced,addEventListener(name,fn){changes.set(name,fn);},removeEventListener(name){changes.delete(name);}};
  class Observer {
    constructor(callback,options){this.callback=callback;this.options=options;this.disconnects=0;observers.push(this);}
    observe(target){this.target=target;}
    disconnect(){this.disconnects++;}
    emit(ratio){this.callback([{target:this.target,isIntersecting:ratio>0,intersectionRatio:ratio}]);}
  }
  const env={innerHeight:height,matchMedia:()=>media,IntersectionObserver:supported?Observer:undefined};
  return {root,env,children,observers,focus,media,changes};
}
test('each closing element starts only on its own visible entry and only once',()=>{
  const f=fixture(), cleanup=observeClosingBandMotion(f.root,f.env,false);
  assert.equal(f.observers.length,8);
  assert.equal(f.root.selector,'.cb-rule,.cb-points > li,.cb-cta');
  f.observers[0].emit(.01); assert.equal(f.children[0].starts,0);
  f.observers[0].emit(.4); assert.equal(f.children[0].starts,1);
  assert.equal(f.children.slice(1).reduce((n,c)=>n+c.starts,0),0);
  f.observers[0].emit(1); assert.equal(f.children[0].starts,1);
  for(const observer of f.observers.slice(1))observer.emit(.8);
  assert.ok(f.children.every(c=>c.attributes.has('data-closing-motion')&&c.starts===1));
  cleanup(); assert.ok(f.children.every(c=>!c.attributes.size)); assert.ok(f.observers.every(o=>o.disconnects>=1));
  assert.equal(f.focus.size,0);assert.equal(f.changes.size,0);
});
test('tall content and restored-scroll initial entries can animate without hiding content',()=>{
  const f=fixture({height:240,targetHeight:1200});
  const cleanup=observeClosingBandMotion(f.root,f.env,true);
  assert.equal(f.observers[0].options.threshold,.1); // 240 / 1200 / 2, original adaptive threshold
  assert.equal(f.root.attributes.size,0);
  f.observers[0].emit(.09);assert.equal(f.root.starts,0);
  f.observers[0].emit(.1);assert.equal(f.root.starts,1);cleanup();
});
test('reduced motion, missing observer, preference changes and keyboard focus settle safely',()=>{
  for(const options of [{reduced:true},{supported:false}]){
    const f=fixture(options), cleanup=observeClosingBandMotion(f.root,f.env,true);
    assert.equal(f.observers.length,0); assert.ok(f.children.every(c=>c.starts===0));cleanup();
  }
  for(const stop of ['focus','preference']){
    const f=fixture(),cleanup=observeClosingBandMotion(f.root,f.env,false);
    assert.doesNotMatch(f.root.selector,/cb-eyebrow/);
    f.observers[0].emit(.5);
    if(stop==='focus')f.focus.get('focusin')();
    else{f.media.matches=true;f.changes.get('change')();}
    f.observers[1].emit(1);
    assert.equal(f.children[1].starts,0);assert.ok(f.children.every(c=>!c.attributes.size));cleanup();
  }
});

test('Home starts one coordinated original sequence only at the original threshold',()=>{
  const f=fixture({targetHeight:600}), cleanup=observeClosingBandMotion(f.root,f.env,true);
  assert.equal(f.observers.length,1);assert.equal(f.observers[0].target,f.root);
  assert.equal(f.observers[0].options.threshold,.18);
  assert.equal(f.root.attributes.size,0);
  f.observers[0].emit(.01);assert.equal(f.root.starts,0);
  f.observers[0].emit(.18);assert.equal(f.root.starts,1);
  f.observers[0].emit(1);assert.equal(f.root.starts,1);
  assert.ok(f.children.every(c=>c.starts===0));
  f.focus.get('focusin')();assert.equal(f.root.attributes.size,0);
  cleanup();assert.equal(f.focus.size,0);assert.equal(f.changes.size,0);
});
