#!/usr/bin/env node
// Local HTTPS fixture only. Requires openssl, no account or network access.
// Port 4173 is the existing approved snapshot origin; run before starting the export server.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:https';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { snapshotOrigin, verifyQaRevision } from './public_qa_origin.mjs';
const dir = await mkdtemp(join(tmpdir(), 'wecare-revision-qa-'));
const pin = 'a'.repeat(40);
let server, status = 200, body = pin + '\n', passed = 0;
try {
  const key = join(dir, 'key.pem'), cert = join(dir, 'cert.pem');
  execFileSync('openssl', ['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-days','1','-subj','/CN=localhost'], {stdio:'ignore'});
  server = createServer({ key:await readFile(key), cert:await readFile(cert) }, (req,res) => {
    assert.equal(req.url,'/revision.txt');
    assert.equal(req.headers['cache-control'],'no-cache');
    res.writeHead(status); res.end(body);
  });
  await new Promise((resolve,reject) => {server.once('error',reject);server.listen(4173,'127.0.0.1',resolve);});
  assert.equal(await verifyQaRevision(snapshotOrigin,pin),pin);passed++;
  await assert.rejects(verifyQaRevision(snapshotOrigin,'b'.repeat(40)),/revision mismatch/);passed++;
  await assert.rejects(verifyQaRevision(snapshotOrigin,'abbreviated'),/full Git commit SHA/);passed++;
  status=302;await assert.rejects(verifyQaRevision(snapshotOrigin,pin),/HTTP 302/);passed++;
  status=404;await assert.rejects(verifyQaRevision(snapshotOrigin,pin),/HTTP 404/);passed++;
  status=200;body='x'.repeat(129);await assert.rejects(verifyQaRevision(snapshotOrigin,pin),/Unexpected revision response/);passed++;
  body='b'.repeat(40);await assert.rejects(verifyQaRevision(snapshotOrigin,pin),/revision mismatch/);passed++;
  assert.equal(await verifyQaRevision(snapshotOrigin,''),null);passed++;
  console.log('Revision guard tests passed: '+passed);
} finally {
  if(server?.listening){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  await rm(dir,{recursive:true,force:true});
}
