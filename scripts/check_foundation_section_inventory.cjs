#!/usr/bin/env node
/* Structural source census. A lexical miss is not proof of a runtime miss:
 * a caller may already supply the outer task section. Do not migrate native
 * provider controls or navigation solely to make this count go down. */
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const ts=require('typescript');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const attrName='data-public-task-frame';
const reviewed=[
'src/pages/auth.tsx',
'src/components/get/GetPage.tsx',
'src/components/cart/CartPage.tsx',
'src/components/CheckoutProfile.tsx',
'src/components/orders/SubmitRequestForm.tsx',
'src/components/orders/RequestApplication.tsx',
'src/components/public/AppointmentPlanner.tsx',
'src/components/ElsewhereTravelAssistant.tsx',
'src/components/workspace/service/RequestWorkspace.tsx',
'src/components/workspace/service/WebsiteDropDocsOrders.tsx',
'src/components/workspace/whatsapp/subscribe-settings.tsx',
'src/components/workspace/pay/VaultWorkbench.tsx',
'src/components/ws/customers/CustomerEditor.tsx',
'src/components/ws/inbox/InboxView.tsx'
];
const nativeControls=new Set(['input','textarea','select','button','option','label']);
function walk(dir,out=[]){
 for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
  const file=path.join(dir,entry.name);
  if(entry.isDirectory())walk(file,out);
  else if(/\.(tsx|jsx)$/.test(file))out.push(file);
 }
 return out;
}
function scan(source,file){
 const sf=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,file.endsWith('.jsx')?ts.ScriptKind.JSX:ts.ScriptKind.TSX);
 const forms=[],frames=[],violations=[];
 function visit(node,ancestorFrame=false){
  const opening=ts.isJsxElement(node)?node.openingElement:ts.isJsxSelfClosingElement(node)?node:null;
  if(!opening){ts.forEachChild(node,child=>visit(child,ancestorFrame));return;}
  const tag=opening.tagName.getText(sf);
  const attr=opening.attributes.properties.find(a=>ts.isJsxAttribute(a)&&a.name.getText(sf)===attrName);
  const line=sf.getLineAndCharacterOfPosition(opening.getStart(sf)).line+1;
  if(attr){
   frames.push({file,line,tag});
   if(nativeControls.has(tag))violations.push({file,line,reason:'Frame belongs to a task section, not '+tag});
   if(!attr.initializer||(ts.isStringLiteral(attr.initializer)&&!['idle','checking'].includes(attr.initializer.text)))violations.push({file,line,reason:'Invalid literal frame state'});
  }
  if(tag==='form'){
   const exempt=opening.attributes.properties.find(a=>ts.isJsxAttribute(a)&&a.name.getText(sf)==='data-public-task-frame-exempt');
   const reason=exempt&&exempt.initializer&&ts.isStringLiteral(exempt.initializer)?exempt.initializer.text.trim():'';
   if(exempt&&!reason)violations.push({file,line,reason:'Section exception requires an explicit literal rationale'});
   forms.push({file,line,covered:Boolean(attr)||ancestorFrame,exemption:reason||undefined});
  }
  // Children and inline expressions are traversed without visiting the opening tag twice.
  ts.forEachChild(node,child=>{if(child!==opening)visit(child,Boolean(attr)||ancestorFrame);});
  if(ts.isJsxElement(node))ts.forEachChild(opening.attributes,child=>visit(child,ancestorFrame));
 }
 visit(sf);
 return {forms,frames,violations};
}
function check(json=false){
 const sample=scan('const Sample=()=> <><section data-public-task-frame="idle"><form><input/></form></section><form/><input data-public-task-frame="checking"/></>;','sample.tsx');
 assert.equal(sample.forms.length,2);assert.equal(sample.forms[0].covered,true);assert.equal(sample.forms[1].covered,false);assert.equal(sample.violations.length,1);
 const files=walk(path.join(root,'src')),forms=[],frames=[],violations=[];
 for(const full of files){
  const file=path.relative(root,full).split(path.sep).join('/');
  const row=scan(fs.readFileSync(full,'utf8'),file);
  forms.push(...row.forms);frames.push(...row.frames);violations.push(...row.violations);
 }
 const frameFiles=new Set(frames.map(row=>row.file));
 for(const file of reviewed)assert.ok(frameFiles.has(file),file+': reviewed task frame is missing');
 assert.deepEqual(violations,[],'Task frames must be valid whole-section decoration');
 const candidates=forms.filter(row=>!row.covered&&!row.exemption);
 const unframedSurfaces=new Set(["src/components/SearchModal.tsx","src/components/BlogSearch.tsx","src/pages/post/[slug].tsx","src/components/ws/customers/CustomerList.tsx","src/components/public/PublicControlShelf.tsx","src/components/public/PublicDataResults.tsx","src/components/service/ServiceDataState.tsx","src/components/workspace/service/RequestDropDocsIndex.tsx","src/components/workspace/service/CustomerDropDocs.tsx","src/components/workspace/pay/PaymentFramework.tsx"]);
 for(const file of unframedSurfaces)assert.ok(!frameFiles.has(file),file+': read-only and search surfaces must not acquire transactional frames');
 const reviewedSearchExceptions=new Set(['src/components/public/PublicControlShelf.tsx','src/pages/post/[slug].tsx','src/components/BlogSearch.tsx']);
 for(const file of reviewedSearchExceptions)assert.ok(forms.some(row=>row.file===file&&!row.covered&&row.exemption),file+': compact search exception must be documented');
 // Existing PR workflow already verifies HEAD's first parent against BASE_SHA.
 // Compare lexical misses per changed source, not a stale repository-wide count.
 // A new inherited/specialist form may document its specific owning frame or exception.
 const base=process.env.BASE_SHA;
 if(process.env.GITHUB_EVENT_NAME==='pull_request'&&base){
  assert.match(base,/^[a-f0-9]{40}$/,'Exact PR base SHA');
  const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024});
  const changed=new Set(git('diff','--name-only','--no-renames','-z',base,'HEAD','--','src').split('\0').filter(Boolean));
  for(const file of new Set(candidates.map(row=>row.file))){
   if(!changed.has(file))continue;
   const previousPath=git('ls-tree','--name-only',base,'--',file).trim();
   const previous=previousPath?scan(git('show',base+':'+file),file).forms.filter(row=>!row.covered&&!row.exemption).length:0;
   const current=candidates.filter(row=>row.file===file);
   assert.ok(current.length<=previous,file+': new unframed forms require the approved section or a documented inherited/specialist exception; lines '+current.map(row=>row.line).join(', '));
  }
 }
 const result={scope:'TSX/JSX source, lexical ancestry only; component composition and runtime not expanded',files:files.length,formCount:forms.length,lexicallyCoveredForms:forms.filter(row=>row.covered).length,explicitExceptions:forms.filter(row=>!row.covered&&row.exemption).length,frameRoots:frames.length,reviewedFiles:reviewed.length,candidates,forms,frames};
 if(json)console.log(JSON.stringify(result,null,2));
 else console.log('Section inventory:',JSON.stringify({files:files.length,forms:forms.length,lexicallyCoveredForms:result.lexicallyCoveredForms,explicitExceptions:result.explicitExceptions,frameRoots:frames.length,reviewCandidates:candidates.length,reviewedFiles:reviewed.length}));
 if(!json&&candidates.length)console.log('Section review candidates:',candidates.map(row=>row.file+':'+row.line).join(', '));
 return result;
}
if(require.main===module)check(process.argv.includes('--json'));
module.exports={check,scan};
