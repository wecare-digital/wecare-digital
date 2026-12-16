#!/usr/bin/env node
// Local HTTPS fixture only; no AWS or production calls.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:https';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { snapshotOrigin, verifyQaRevision } from './public_qa_origin.mjs';
import { summarizePublicLab } from './lib/public_perf_stats.mjs';
const labRows=[0,1,2].map((run)=>({device:'mobile',path:'/shop/',run,lcpMs:[1100,900,1200][run],fcpMs:600,cls:0}));
assert.deepEqual(summarizePublicLab(labRows,['mobile'],['/shop/'])[0].lcpMs,{min:900,median:1100,max:1200});
assert.throws(()=>summarizePublicLab(labRows.slice(0,2),['mobile'],['/shop/']));
assert.throws(()=>summarizePublicLab([labRows[0],labRows[0],labRows[2]],['mobile'],['/shop/']));
assert.throws(()=>summarizePublicLab([{...labRows[0],lcpMs:null},...labRows.slice(1)],['mobile'],['/shop/']));
const dir = await mkdtemp(join(tmpdir(), 'wecare-private-build-qa-'));
const pin = 'a'.repeat(40), buildId = 'fixture-build-1';
const evidence = join(dir,'build.json');
const html = id => '<script id="__NEXT_DATA__" type="application/json">'+JSON.stringify({buildId:id})+'</script>';
let server, status = 200, body = html(buildId), passed = 0;
const verify = expected => verifyQaRevision(snapshotOrigin, expected, evidence);
try {
  await writeFile(evidence, JSON.stringify({revision:pin,buildId}), {mode:0o600});
  const key = join(dir, 'key.pem'), cert = join(dir, 'cert.pem');
  execFileSync('openssl', ['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-days','1','-subj','/CN=localhost'], {stdio:'ignore'});
  server = createServer({ key:await readFile(key), cert:await readFile(cert) }, (req,res) => {
    assert.equal(req.url,'/');
    assert.equal(req.headers['cache-control'],'no-cache');
    res.writeHead(status); res.end(body);
  });
  await new Promise((resolve,reject) => {server.once('error',reject);server.listen(4173,'127.0.0.1',resolve);});
  assert.equal(await verify(pin),pin);passed++;
  await assert.rejects(verify('b'.repeat(40)),/revision mismatch/);passed++;
  await assert.rejects(verify('abbreviated'),/full Git commit SHA/);passed++;
  status=302;await assert.rejects(verify(pin),/HTTP 302/);passed++;
  status=404;await assert.rejects(verify(pin),/HTTP 404/);passed++;
  status=200;body='x'.repeat(5000001);await assert.rejects(verify(pin),/Unexpected Home response/);passed++;
  body=html('fixture-build-2');await assert.rejects(verify(pin),/build identifier mismatch/);passed++;
  body='<html></html>';await assert.rejects(verify(pin),/build identifier mismatch/);passed++;
  body=html(buildId)+html(buildId);await assert.rejects(verify(pin),/build identifier mismatch/);passed++;
  await assert.rejects(verifyQaRevision(snapshotOrigin,pin,join(dir,'absent.json')),/ENOENT/);passed++;
  assert.equal(await verify(''),null);passed++;
  console.log('Private build evidence guard tests passed: '+passed);
} finally {
  if(server?.listening){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  await rm(dir,{recursive:true,force:true});
}
