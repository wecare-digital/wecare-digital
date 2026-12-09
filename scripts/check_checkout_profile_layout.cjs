const assert=require('node:assert/strict');
const path=require('node:path');
const Module=require('node:module');
const React=require('react');
const {renderToStaticMarkup}=require('react-dom/server');
const esbuild=require('esbuild');
const root=path.resolve(__dirname,'..');
// Address fields have their own tests. Render the actual profile editor's
// name inputs without mounting unrelated address controls or making requests.
(async()=>{
 const output=await esbuild.build({
  entryPoints:[path.join(root,'src/components/CheckoutProfile.tsx')],
  bundle:true,platform:'node',format:'cjs',external:['react','react/jsx-runtime'],write:false,jsx:'automatic',
  plugins:[{name:'address-boundary',setup(b){
   b.onResolve({filter:/^\.\/AddressFields$/},args=>({path:args.path,namespace:'fixture'}));
   b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export default function AddressFields(){return null}; export const EMPTY_ADDRESS_DRAFT={}; export const addressDraftValid=()=>true; export const addressPayload=x=>x; export const draftFromStored=x=>x;',loader:'js'}));
  }}]
 });
 const m=new Module(path.join(root,'profile-fixture.cjs'),module);
 m.filename=path.join(root,'profile-fixture.cjs');m.paths=Module._nodeModulePaths(root);
 m._compile(output.outputFiles[0].text,m.filename);
 const Profile=m.exports.default;
 function fields(initial,subscribeCopy=false,requireAllDetails=false){
  const html=renderToStaticMarkup(React.createElement(Profile,{accessToken:'synthetic-only',mode:'name',initial:{companyName:'QA',designation:'Tester',address:null,...initial},onReady:()=>{},subscribeCopy,requireAllDetails}));
  return [...html.matchAll(/<label(?: class="([^"]+)")?(?: data-public-integrated-field="")?><span>([^<]+)<\/span><input([^>]*)\/>/g)].map(m=>({label:m[2],span:m[1]||'',value:m[3].match(/value="([^"]*)"/)?.[1]||'',required:m[3].includes('aria-required="true"')}));
 }
 const expected=[['First name','','Mary Ann'],['Last name','','Das'],['WhatsApp username','span-2','qa'],['Organization','','QA'],['Job title','','Tester']];
 const names=fields({name:'Mary Ann Das',firstName:'Mary Ann',lastName:'Das',username:'qa'});
 assert.deepEqual(names.map(x=>[x.label,x.span,x.value]),expected,'Checkout name parts and balanced grid');
 assert.deepEqual(fields({name:'Asha Roy',firstName:'Old',lastName:'Name'}).slice(0,2).map(x=>x.value),['Asha','Roy'],'Canonical name wins over stale legacy split');
 assert.deepEqual(fields({name:'Asha'}).slice(0,2).map(x=>x.value),['Asha',''],'Do not invent a surname');
 assert.deepEqual(fields({firstName:'Asha',lastName:'Roy'}).slice(0,2).map(x=>x.value),['Asha','Roy'],'Legacy profile data is preserved');
 const subscribe=fields({name:'Asha Roy'},true);
 assert.equal(subscribe[0].label,'Full name','F001 Subscribe retains its canonical full-name field');
 assert.deepEqual(fields({name:'Asha Roy'},false,true).map(x=>[x.label,x.required]),[['First name',true],['Last name',true],['WhatsApp username',false],['Organization',true],['Job title',true]],'Only username is optional in new website checkout');
 assert.equal(fields({name:'Asha Roy'},true).find(x=>x.label==='Job title').required,false,'Subscribe is not changed');
 console.log('CHECKOUT_PROFILE_LAYOUT_PASS 7 cases');
})().catch(e=>{console.error(e);process.exitCode=1});
