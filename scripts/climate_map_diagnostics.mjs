// Safe live-map diagnostics. Never retain URLs, query strings, headers,
// request bodies, credentials, coordinates, or arbitrary provider messages.
const HOSTS = new Set(['maps.googleapis.com','maps.gstatic.com','maps.google.com']);
const METHODS = new Set(['GET','HEAD','OPTIONS','POST','PUT','PATCH','DELETE']);
const EVENTS = new Set(['request','response','requestfailed','blocked-non-read']);
const KNOWN_RPC = new Set(['GetViewportInfo','GetMapTile','GetMapDetails','GetMetadata']);
const MAP_ERROR_CODES = [
  'ApiNotActivatedMapError','ApiTargetBlockedMapError','BillingNotEnabledMapError',
  'ExpiredKeyMapError','InvalidKeyMapError','MissingKeyMapError','OverQuotaMapError',
  'ProjectDeniedMapError','RefererNotAllowedMapError','RequestDeniedMapError',
  'InvalidClientIdMapError','DeletedApiProjectMapError'
];
const NETWORK_ERRORS = [
  'ERR_ABORTED','ERR_BLOCKED_BY_CLIENT','ERR_BLOCKED_BY_RESPONSE',
  'ERR_NAME_NOT_RESOLVED','ERR_CONNECTION_TIMED_OUT','ERR_CONNECTION_RESET',
  'ERR_INTERNET_DISCONNECTED','ERR_CERT_AUTHORITY_INVALID','ERR_FAILED'
];

function mapTarget(raw) {
  let url;
  try { url=new URL(raw); } catch { return null; }
  const host=url.hostname;
  if(url.protocol!=='https:' || !(HOSTS.has(host) || /^(?:khms|mt)[0-3]\.google\.com$/.test(host))) return null;
  let kind='other';
  if(url.pathname==='/maps/api/js') kind='bootstrap';
  else if(/^\/\$rpc\/google\.internal\.maps\.mapsjs\.v1\.MapsJsInternalService\/[A-Za-z][A-Za-z0-9]{0,64}$/.test(url.pathname)) {
    const rpc=url.pathname.split('/').at(-1);
    kind=KNOWN_RPC.has(rpc)?'rpc:'+rpc:'rpc:other';
  } else if(url.pathname==='/maps/vt' || url.pathname==='/vt' || url.pathname.startsWith('/maps/vt/')) kind='tile';
  else if(host==='maps.gstatic.com') kind='static-resource';
  return {host,kind};
}

export function createClimateMapDiagnostics() {
  const counts=new Map(), errors=new Set();
  function record(event,url,method,detail) {
    if(!EVENTS.has(event)) return;
    const target=mapTarget(url);
    if(!target) return;
    const verb=METHODS.has(method)?method:'OTHER';
    let reason='';
    if(event==='response') reason=Number.isInteger(detail)&&detail>=100&&detail<=599?String(detail):'unknown';
    if(event==='requestfailed') reason=NETWORK_ERRORS.find(code=>String(detail||'')==='net::'+code)||'other';
    const key=[event,target.host,target.kind,verb,reason].join('|');
    if(counts.has(key)||counts.size<128) counts.set(key,(counts.get(key)||0)+1);
  }
  function consoleMessage(message) {
    const value=String(message||'');
    // Match only fixed, recognized diagnostic tokens. Never copy the message.
    for(const code of MAP_ERROR_CODES) {
      if(value.includes('Google Maps JavaScript API error: '+code)) errors.add(code);
    }
    if(/(?:Content Security Policy|content security policy)/.test(value) &&
       /https:\/\/(?:maps\.googleapis\.com|maps\.gstatic\.com)(?:[\s/'":]|$)/.test(value)) {
      errors.add('maps-csp-block');
    }
  }
  function summary() {
    return {
      counts:[...counts].sort(([a],[b])=>a.localeCompare(b)).map(([key,count])=>{
        const [event,host,kind,method,reason]=key.split('|');
        return {event,host,kind,method,...(reason?{reason}:{}),count};
      }),
      recognizedErrors:[...errors].sort()
    };
  }
  return {record,consoleMessage,summary};
}
