#!/usr/bin/env node
/** Serve only a fixed static export on TLS loopback, never a backend proxy. */
import {createServer} from 'node:https';
import {readFile,stat,realpath} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {resolve,join,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
const root=await realpath(resolve(process.argv[2]||'out'));
const key=await readFile(process.env.PUBLIC_QA_TLS_KEY);
const cert=await readFile(process.env.PUBLIC_QA_TLS_CERT);
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.json':'application/json','.xml':'application/xml','.txt':'text/plain; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2'};
// PUBLIC_QA_PORT lets parallel QA sessions each run their own immutable export; the default stays 4173.
const port=process.env.PUBLIC_QA_PORT||'4173';
assert.match(port,/^[1-9][0-9]{3,4}$/,'PUBLIC_QA_PORT must be a port number');
const origin='https://127.0.0.1:'+port;
// Optional measurement-only simulation of the exact revision's PUBLIC static
// cache rules. The default QA server stays no-store and never proxies an API.
const cacheRules=new Map();
if(process.env.PUBLIC_QA_CACHE_CONFIG){
  const config=await readFile(process.env.PUBLIC_QA_CACHE_CONFIG,'utf8');
  for(const block of config.split(/\n  - pattern: /).slice(1)){
    const pattern=block.match(/^"([^"]+)"/)?.[1];
    if(!['/_next/static/**/*','/fonts/InterVariable-4.1.woff2','/vendor/global-public.*.css'].includes(pattern))continue;
    const cache=block.match(/- key: Cache-Control\s*\n\s*value: "([^"]+)"/)?.[1];
    if(cache==='public, max-age=31536000, immutable')cacheRules.set(pattern,cache);
  }
}
function assetCache(path){
  if(path.startsWith('/_next/static/'))return cacheRules.get('/_next/static/**/*');
  if(path==='/fonts/InterVariable-4.1.woff2')return cacheRules.get(path);
  if(/^\/vendor\/global-public\.[a-f0-9]{64}\.css$/.test(path))return cacheRules.get('/vendor/global-public.*.css');
}
const server=createServer({key,cert},async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  try{
    if(req.headers.host!=='127.0.0.1:'+port||!['GET','HEAD'].includes(req.method)){res.writeHead(405);return res.end();}
    const url=new URL(req.url,origin);
    if(url.origin!==origin){res.writeHead(400);return res.end();}
    if(url.pathname==='/qa-fixture/invoice'&&url.search==='?X-Amz-Signature=synthetic-only'){
      res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="synthetic-checkout-fixture.txt"'});
      return res.end(req.method==='HEAD'?'':'SYNTHETIC CHECKOUT QA ONLY - NOT AN INVOICE');
    }
    const name=decodeURIComponent(url.pathname);
    if(name.includes('\0')||name.includes('\\')||name.split('/').some(p=>p==='..'||p==='.')||name.startsWith('/api/')){res.writeHead(404);return res.end();}
    const path=resolve(root,'.'+name);
    assert.ok(path===root||path.startsWith(root+sep));
    let candidate=path;
    if((await stat(candidate)).isDirectory()) candidate=join(candidate,'index.html');
    const file=await realpath(candidate);
    assert.ok(file.startsWith(root+sep));
    const info=await stat(file);
    if(!info.isFile()){res.writeHead(404);return res.end();}
    const cache=assetCache(name);
    if(cache)res.setHeader('Cache-Control',cache);
    res.writeHead(200,{'Content-Type':types[extname(file).toLowerCase()]||'application/octet-stream','Content-Length':info.size});
    if(req.method==='HEAD') return res.end();
    createReadStream(file).on('error',()=>res.destroy()).pipe(res);
  }catch{if(!res.headersSent)res.writeHead(404);res.end();}
});
server.listen(Number(port),'127.0.0.1',()=>console.log('Immutable QA export listening on '+origin));
