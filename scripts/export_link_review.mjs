// Offline export-link inventory. Report unresolved paths and unsafe protocols;
// the release audit blocks unresolved destinations pending review. Never
// classify valid external URLs as broken just because they are off-origin.
const origin='https://wecare.digital';
const norm=pathname=>pathname.replace(/\/+$/,'')||'/';
const pathForFile=file=>'/'+file.split('/').map(encodeURIComponent).join('/');
export function pageExportUrl(file){
  const path=pathForFile(file);
  return new URL(path.endsWith('/index.html')?path.slice(0,-10):path,origin);
}
export function exportedRoutes(files){
  const routes=new Map();
  for(const file of files){
    const path=pathForFile(file);
    routes.set(norm(path),file);
    if(path.endsWith('/index.html'))routes.set(norm(path.slice(0,-10)),file);
    else if(path.endsWith('.html'))routes.set(norm(path.slice(0,-5)),file);
  }
  return routes;
}
function htmlAttr(value){
  // Decode the ampersand last so '&amp;quot;' stays the literal text '&quot;'.
  return value.replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'").replace(/&#38;|&#x26;/gi,'&').replace(/&amp;/gi,'&');
}
export function extractExportLinks(html){
  const links=[];
  for(const m of html.matchAll(/<a\b[^>]*>/gi)){
    const href=/(?:^|\s)href\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(m[0]);
    if(href)links.push(htmlAttr(href[1]??href[2]).trim());
  }
  return links;
}
export function reviewExportLinks(file,links,routes){
  const missing=new Set(),checked=new Set();
  let external=0,dynamic=0;
  for(const href of links){
    if(!href||href.startsWith('#'))continue;
    let url;
    try{url=new URL(href,pageExportUrl(file));}catch{missing.add('Invalid internal link syntax');continue;}
    if(['javascript:','vbscript:','data:','file:','blob:'].includes(url.protocol)||url.username||url.password){missing.add('Unsafe link protocol or credentials');continue;}
    if(url.origin!==origin){external++;continue;}
    if(url.pathname.startsWith('/api/')||url.pathname.startsWith('/_next/')){dynamic++;continue;}
    // This reviewed fictional sample is hosted by the existing GET bucket, not Next's export.
    // Do not exempt other /get/ paths, private keys or modified asset URLs.
    if(url.pathname==='/get/secure/d/public/nano-climate/historical-report-sample.html'&&!url.search&&!url.hash){dynamic++;continue;}
    const path=norm(url.pathname);
    checked.add(path);
    if(!routes.has(path))missing.add(path);
  }
  return {checked:checked.size,external,dynamic,unresolved:[...missing].sort()};
}
