// Create independent public projects with the supported Capacitor CLI cwd.
// Never modify, copy, sign or publish the checked-in Stack CRM platform trees.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const platform=process.argv[2];
assert.ok(['android','ios'].includes(platform),'Specify android or ios');
assert.ok(process.argv.slice(3).every(a=>a==='--open'||a==='--check-identity'),'Unknown argument');
assert.ok(!(process.argv.includes('--open')&&process.argv.includes('--check-identity')),'Choose one action');
const id=process.env.WECARE_PUBLIC_APP_ID||'';
const qa=process.env.WECARE_PUBLIC_NATIVE_QA==='yes';
const mode=process.env.WECARE_PUBLIC_NATIVE_MODE||'local';
assert.match(id,/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/,'Explicit public application ID required');
assert.ok(!['wecare.digital','digital.wecare.stackcrm'].includes(id),'CRM identity forbidden');
assert.equal(id,qa?'digital.wecare.publicqa.ci':'wcare.digital','Public identity mismatch: QA uses the historical CI-only ID; release uses wcare.digital');
assert.ok(['local','auth-qa','connected-preview'].includes(mode));
assert.ok(mode==='local'||qa,'Connected experiments are CI-only, not release builds');
assert.ok(mode==='local'||!process.argv.includes('--open'),'Do not open a connected QA project for distribution');
if(process.argv.includes('--check-identity')){
  console.log('PUBLIC_NATIVE_ID_POLICY '+JSON.stringify({id,qa,mode,releaseApproved:false}));
  process.exit(0);
}
if(platform==='ios')assert.equal(process.platform,'darwin','iOS generation requires macOS');
const dest=process.env.WECARE_PUBLIC_NATIVE_DIR?path.resolve(process.env.WECARE_PUBLIC_NATIVE_DIR):null;
let project;
if(dest){
  const parent=fs.realpathSync(path.dirname(dest));
  assert.ok(parent!==root&&!parent.startsWith(root+path.sep),'Public native project must be outside the source repository');
  project=path.join(parent,path.basename(dest));
  fs.mkdirSync(project,{recursive:false}); // refuse existing directories, never overwrite
}else project=fs.mkdtempSync(path.join(os.tmpdir(),'wecare-public-native-'));
const nodeModules=path.join(root,'node_modules');
const cli=path.join(nodeModules,'@capacitor/cli/bin/capacitor');
assert.ok(fs.existsSync(cli),'Run the repository pinned npm ci first');
const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
const deps={};
for(const name of ['@capacitor/core','@capacitor/android','@capacitor/ios',...(mode==='local'?['@capacitor/app','@capacitor/browser','@capacitor/haptics','@capacitor/keyboard','@capacitor/splash-screen','@capacitor/status-bar']:[])]){
  assert.ok(pkg.dependencies[name],name);
  deps[name]=pkg.dependencies[name];
}
fs.writeFileSync(path.join(project,'package.json'),JSON.stringify({name:'wecare-public-native',version:'1.0.0',private:true,dependencies:deps,devDependencies:{'@capacitor/cli':pkg.devDependencies['@capacitor/cli']}},null,2));
fs.symlinkSync(nodeModules,path.join(project,'node_modules'),'dir');
if(mode==='local'){
  assert.ok(fs.existsSync(path.join(root,'out/index.html')),'Build the exact static export first');
  fs.symlinkSync(path.join(root,'out'),path.join(project,'out'),'dir');
  fs.copyFileSync(path.join(root,'capacitor.public.config.ts'),path.join(project,'capacitor.config.ts'));
}else{
  // Native browser prototype does not expose a Capacitor bridge to any remote origin.
  // The dummy bundled asset must never be used as a transactional fallback.
  fs.mkdirSync(path.join(project,'out'));
  fs.writeFileSync(path.join(project,'out/index.html'),'<!doctype html><title>QA only</title>');
  fs.writeFileSync(path.join(project,'capacitor.config.json'),JSON.stringify({appId:id,appName:'WECARE.DIGITAL',webDir:'out',ios:{scheme:'App'},android:{allowMixedContent:false,webContentsDebuggingEnabled:false}},null,2));
}
const run=(...args)=>{
  const result=spawnSync(process.execPath,[cli,...args],{cwd:project,env:process.env,stdio:'inherit'});
  assert.equal(result.status,0,'Capacitor '+args.join(' ')+' failed');
};
run('add',platform);
const read=p=>fs.readFileSync(path.join(project,p),'utf8');
const write=(p,s)=>fs.writeFileSync(path.join(project,p),s);
const template=p=>fs.readFileSync(path.join(root,'native/public',p),'utf8');
const replace=(s,from,to)=>{assert.ok(s.includes(from),'Unexpected generated template: '+from);return s.replace(from,to)};
if(platform==='android'){
  const gradle='android/app/build.gradle';
  assert.ok(read(gradle).includes('applicationId "'+id+'"'),'Generated Android application ID mismatch');
  const strings='android/app/src/main/res/values/strings.xml';
  assert.match(read(strings),/<string name="app_name">WECARE\.DIGITAL<\/string>/);
  const manifest='android/app/src/main/AndroidManifest.xml';
  let xml=read(manifest);
  xml=replace(xml,'android:allowBackup="true"','android:allowBackup="false"\n        android:usesCleartextTraffic="false"');
  xml=replace(xml,'android:launchMode="singleTask"','android:launchMode="singleTask"\n            android:windowSoftInputMode="adjustResize"');
  if(mode!=='local'){
    const java='android/app/src/main/java/'+id.replaceAll('.','/')+'/MainActivity.java';
    assert.ok(fs.existsSync(path.join(project,java)),'Fresh public activity missing');
    const origin=mode==='auth-qa'?'https://10.0.2.2:4443':'https://wecare.digital';
    write(java,template('MainActivity.java.in').replaceAll('__PACKAGE__',id).replaceAll('__ORIGIN__',origin));
    if(mode==='auth-qa'){
      const pem=process.env.WECARE_NATIVE_QA_CA;
      assert.ok(pem&&fs.existsSync(pem),'Ephemeral test CA required');
      fs.mkdirSync(path.join(project,'android/app/src/debug/res/raw'),{recursive:true});
      fs.mkdirSync(path.join(project,'android/app/src/debug/res/xml'),{recursive:true});
      fs.copyFileSync(pem,path.join(project,'android/app/src/debug/res/raw/qa_ca.pem'));
      write('android/app/src/debug/res/xml/qa_network_security.xml','<network-security-config><base-config cleartextTrafficPermitted="false"><trust-anchors><certificates src="system"/></trust-anchors></base-config><debug-overrides><trust-anchors><certificates src="@raw/qa_ca"/></trust-anchors></debug-overrides></network-security-config>');
      write('android/app/src/debug/AndroidManifest.xml','<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:networkSecurityConfig="@xml/qa_network_security"/></manifest>');
    }
    // A connected experiment may never become a signed release build.
    fs.appendFileSync(path.join(project,gradle),'\ntasks.configureEach { if (name.toLowerCase().contains("release")) { doFirst { throw new GradleException("Connected native QA only") } } }\n');
  }
  write(manifest,xml);
}else{
  const pbx='ios/App/App.xcodeproj/project.pbxproj';
  assert.deepEqual([...new Set([...read(pbx).matchAll(/PRODUCT_BUNDLE_IDENTIFIER\s*=\s*"?([^";\s]+)"?\s*;/g)].map(m=>m[1]))],[id]);
  assert.ok(read(pbx).includes(id),'Generated iOS bundle identity missing');
  const plist='ios/App/App/Info.plist';
  assert.match(read(plist),/<key>CFBundleDisplayName<\/key>\s*<string>WECARE\.DIGITAL<\/string>/);
  if(mode!=='local'){
    const origin=mode==='auth-qa'?'https://localhost:4443':'https://wecare.digital';
    write('ios/App/App/SceneDelegate.swift',template('SceneDelegate.swift.in').replaceAll('__ORIGIN__',origin));
    // Avoid instantiating the storyboard's Capacitor controller. No remote JS bridge.
    let content=read(plist).replace(/<key>UISceneStoryboardFile<\/key>\s*<string>Main<\/string>/g,'').replace(/<key>UIMainStoryboardFile<\/key>\s*<string>Main<\/string>/g,'');
    assert.ok(!content.includes('UISceneStoryboardFile')&&!content.includes('UIMainStoryboardFile'));
    write(plist,content);
  }
}
const evidence={platform,project,id,mode,qa,releaseApproved:false,authVerified:false,sourceRevision:process.env.SOURCE_REVISION||null};
write('public-native-project.json',JSON.stringify(evidence,null,2));
console.log('PUBLIC_NATIVE_PROJECT '+JSON.stringify(evidence));
if(process.env.GITHUB_OUTPUT)fs.appendFileSync(process.env.GITHUB_OUTPUT,'project='+project+'\n');
if(process.argv.includes('--open'))run('open',platform);
