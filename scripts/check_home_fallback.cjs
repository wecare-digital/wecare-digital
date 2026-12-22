#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'scripts/home-fallback-function.js'), 'utf8');
const template = JSON.parse(fs.readFileSync(path.join(root, 'amplify/infra/home-fallback.json'), 'utf8'));
assert.equal(template.Resources.RedirectFunction.Properties.FunctionCode, source);
const sandbox = {};
vm.runInNewContext(source, sandbox);
for (const host of ['www.wecare.digital', 'unused.wecare.digital']) {
  for (const uri of ['/', '/contact/', '/r/example', '/unknown/path']) {
    const response = sandbox.handler({request: {uri, headers: {host: {value: host}}, querystring: {sample: {value: 'x'}}}});
    assert.equal(response.statusCode, 404);
    assert.equal(response.headers.location, undefined);
    assert.equal(response.headers['x-robots-tag'].value, 'noindex');
    assert.equal(response.headers['cache-control'].value, 'no-store');
    assert.equal(response.headers.refresh.value, '0; url=https://wecare.digital/');
    assert.match(response.body.data, /<meta http-equiv="refresh" content="0; url=https:\/\/wecare\.digital\/">/);
  }
}
console.log('All 8 www 404 cases passed (404 status, browser sent to https://wecare.digital/); template and source match.');
