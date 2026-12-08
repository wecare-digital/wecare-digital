import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const project=process.env.WECARE_PUBLIC_NATIVE_DIR;
assert.ok(project,'Explicit generated public project required; never inspect the root CRM projects');
const root=fs.realpathSync(project);
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const data=JSON.parse(read('public-native-project.json'));
const id=process.env.WECARE_PUBLIC_APP_ID||'';
assert.match(id,/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/);
assert.equal(data.id,id);
assert.ok(!['wecare.digital','digital.wecare.stackcrm'].includes(id));
assert.equal(data.qa,process.env.WECARE_PUBLIC_NATIVE_QA==='yes');
assert.equal(id,data.qa?'digital.wecare.publicqa.ci':'wcare.digital','Generated app must match selected public identity');
assert.equal(data.releaseApproved,false);
let actualId,label;
if(data.platform==='android'){
  actualId=read('android/app/build.gradle').match(/applicationId\s+["']([^"']+)["']/)?.[1];
  label=read('android/app/src/main/res/values/strings.xml').match(/<string name="app_name">([^<]+)<\/string>/)?.[1];
}else{
  assert.equal(data.platform,'ios');
  const ids=[...new Set([...read('ios/App/App.xcodeproj/project.pbxproj').matchAll(/PRODUCT_BUNDLE_IDENTIFIER\s*=\s*"?([^";\s]+)"?\s*;/g)].map(m=>m[1]))];
  assert.deepEqual(ids,[id]);actualId=ids[0];
  label=read('ios/App/App/Info.plist').match(/<key>CFBundleDisplayName<\/key>\s*<string>([^<]+)<\/string>/)?.[1];
}
assert.equal(actualId,id);assert.equal(label,'WECARE.DIGITAL');
const result={platform:data.platform,generatedId:actualId,label,qa:data.qa,mode:data.mode,identityPassed:true,releaseApproved:false,nativeAuthVerified:false};
fs.mkdirSync('native-qa-evidence',{recursive:true});
fs.writeFileSync('native-qa-evidence/identity.json',JSON.stringify(result,null,2));
console.log('PUBLIC_NATIVE_IDENTITY '+JSON.stringify(result));
