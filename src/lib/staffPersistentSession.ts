/** Staff-only provider adapter; no bearer or refresh token in persistent web storage.
 * Keep Amplify's actual Cognito sign-in, MFA, and fallback for native/dev.
 * Once exchanged, the opaque server cookie is the only persisted credential.
 */
import { decodeJWT, signOut as sdkSignOut, type AuthTokens, type FetchAuthSessionOptions } from 'aws-amplify/auth';
import { cognitoUserPoolsTokenProvider } from 'aws-amplify/auth/cognito';
import { sessionStorage } from 'aws-amplify/utils';

const CLIENT = '1j8kbi48m4v2rped3n224rlevb';
const PREFIX = 'CognitoIdentityServiceProvider.' + CLIENT + '.';
const LAST = PREFIX + 'LastAuthUser';
const MARKER = 'wecare.staff.session-state.v1';
const ENDPOINT = '/api/auth/validate';
const ORIGIN = 'https://wecare.digital';
type Response = { accessToken?: unknown; idToken?: unknown; expiresAt?: unknown; signedOut?: unknown };
type Result = {kind:'ok';data:Response} | {kind:'expired'|'unavailable'};

let enabled = false;
let tokens: AuthTokens | null = null;
let pending: Promise<AuthTokens | null> | null = null;
let generation = 0;
let blocked = false;
let unavailableUntil = 0;
let knownAbsent = false;
let signingOut: Promise<boolean> | null = null;
let logoutStarted = false;

function supported(): boolean {
  return enabled && typeof window !== 'undefined' && window.location.origin === ORIGIN;
}

function marker(): string {
  try { return window.localStorage.getItem(MARKER) || ''; } catch { return ''; }
}
function recordMarker(value:string) {
  try { window.localStorage.setItem(MARKER,value); } catch { /* the server remains authoritative */ }
}
function clearSdkTokens() {
  try {
    for(let index=window.sessionStorage.length-1;index>=0;index--) {
      const key=window.sessionStorage.key(index);
      if(key?.startsWith(PREFIX))window.sessionStorage.removeItem(key);
    }
  } catch { /* Amplify signOut still clears its own adapter */ }
}

export function activateStaffPersistence() {
  if(enabled || typeof window==='undefined') return;
  enabled=true;
  if(!supported())return;
  // Remove only legacy staff SDK credentials, not customer hints or app settings.
  try {
    for(let i=window.localStorage.length-1;i>=0;i--){
      const key=window.localStorage.key(i);
      if(key?.startsWith(PREFIX)) window.localStorage.removeItem(key);
    }
  } catch { /* storage denial does not authorize anyone */ }
  blocked=marker().startsWith('out:');
  if(blocked) clearSdkTokens();
  window.addEventListener('storage',event=>{
    if(event.key!==MARKER || event.oldValue===event.newValue)return;
    generation++; tokens=null; pending=null; knownAbsent=false; unavailableUntil=0;
    blocked=Boolean(event.newValue?.startsWith('out:'));
    clearSdkTokens();
    // Re-enter the original auth gate, never keep the prior user's workspace.
    if(window.location.pathname.startsWith('/ws') || window.location.pathname.startsWith('/workspace')) {
      window.location.reload();
    }
  });
}

async function request(action:string, refreshToken?:string, accessToken?:string): Promise<Result> {
  try {
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),15_000);
    const response=await fetch(ENDPOINT,{method:'POST',credentials:'same-origin',cache:'no-store',signal:controller.signal,
      redirect:'error',headers:{'Content-Type':'application/json','X-Wecare-Staff-Session':'v1',
        ...(accessToken?{Authorization:'Bearer '+accessToken}:{})},
      body:JSON.stringify({action,...(refreshToken?{refreshToken}:{})})}).finally(()=>clearTimeout(timer));
    if(response.status===401||response.status===403)return {kind:'expired'};
    if(!response.ok)return {kind:'unavailable'};
    const data=await response.json() as Response;
    return {kind:'ok',data};
  }catch{return {kind:'unavailable'};}
}

function parse(data:Response):AuthTokens|null {
  try{
    if(typeof data.accessToken!=='string'||typeof data.idToken!=='string'||typeof data.expiresAt!=='number'||data.expiresAt<=Date.now())return null;
    const accessToken=decodeJWT(data.accessToken),idToken=decodeJWT(data.idToken);
    const a=accessToken.payload,i=idToken.payload;
    const issuer='https://cognito-idp.us-east-1.amazonaws.com/us-east-1_cSx0RHCIR';
    if(a.iss!==issuer||i.iss!==issuer||a.client_id!==CLIENT||i.aud!==CLIENT||
      a.token_use!=='access'||i.token_use!=='id'||typeof a.sub!=='string'||a.sub!==i.sub||
      typeof a.exp!=='number'||typeof i.exp!=='number'||Math.min(a.exp,i.exp)*1000!==data.expiresAt)return null;
    return {accessToken,idToken};
  }catch{return null;}
}
function live(value:AuthTokens|null) {
  const exp=value?.accessToken.payload.exp,idExp=value?.idToken?.payload.exp;
  return typeof exp==='number' && typeof idExp==='number' && Math.min(exp,idExp)*1000-Date.now()>60_000;
}

async function localRefresh() {
  const user=await sessionStorage.getItem(LAST);
  const key=user?PREFIX+user+'.refreshToken':'';
  return {key,refresh:key?await sessionStorage.getItem(key):null};
}

async function resolve(options:FetchAuthSessionOptions, ticket:number):Promise<AuthTokens|null> {
  const local=await localRefresh();
  if(ticket!==generation||logoutStarted)return null;
  // A fresh successful SDK sign-in is the only way to replace a signed-out marker.
  if(local.refresh){
    const native=await cognitoUserPoolsTokenProvider.getTokens(options);
    if(ticket!==generation || logoutStarted || !native?.accessToken)return null;
    const groups=native.accessToken.payload['cognito:groups'];
    // Partner-only principals remain on their existing tab-local SDK session.
    if(!Array.isArray(groups)||!groups.some(group=>group==='Admin'||group==='Operator'||group==='Viewer'))return native;
    if(Date.now()<unavailableUntil)return native;
    const latest=await localRefresh();
    if(!latest.refresh)return native;
    const result=await request('staff-session-exchange',latest.refresh,native.accessToken.toString());
    if(ticket!==generation||logoutStarted)return null;
    const next=result.kind==='ok'?parse(result.data):null;
    if(next && next.accessToken.payload.sub===native.accessToken.payload.sub){
      await sessionStorage.removeItem(latest.key);
      if(ticket!==generation)return null;
      tokens=next; blocked=false; knownAbsent=false;
      recordMarker('in:'+crypto.randomUUID());
      return next;
    }
    // Current tab may use its ordinary SDK session; never pretend persistence worked.
    unavailableUntil=Date.now()+60_000;
    return native;
  }
  if(blocked || marker().startsWith('out:'))return null;
  if(!options.forceRefresh && live(tokens))return tokens;
  if(knownAbsent)return null;
  if(Date.now()<unavailableUntil)return live(tokens)?tokens:null;
  const result=await request('staff-session-refresh');
  if(ticket!==generation)return null;
  if(result.kind==='expired'){
    const hadTokens=Boolean(tokens);
    knownAbsent=true;tokens=null;clearSdkTokens();
    // Reload only after a definitive refusal of an already-active browser
    // session. An expired cookie during initial boot simply shows Sign In.
    if(hadTokens){blocked=true;recordMarker('out:'+crypto.randomUUID());window.location.reload();}
    return null;
  }
  const next=result.kind==='ok'?parse(result.data):null;
  if(!next){unavailableUntil=Date.now()+15_000;return live(tokens)?tokens:null;}
  tokens=next;
  return next;
}

export function getStaffTokens(options:FetchAuthSessionOptions={}):Promise<AuthTokens|null>{
  if(!supported())return cognitoUserPoolsTokenProvider.getTokens(options);
  if(logoutStarted)return Promise.resolve(null);
  if(pending)return pending;
  const ticket=generation;
  const run=resolve(options,ticket).catch(()=>null).finally(()=>{if(pending===run)pending=null;});
  pending=run;
  return run;
}

/** Locally invalidate first, then revoke server custody and the Cognito refresh
 * family. A failed network logout leaves an explicit signed-out intent; it cannot
 * silently restore the previous browser session. */
export function logoutStaffSession(fallback?:()=>void):Promise<boolean>{
  if(!supported()){fallback?.();return Promise.resolve(true);}
  if(signingOut)return signingOut;
  const exchange=pending;
  logoutStarted=true;generation++;blocked=true;tokens=null;knownAbsent=true;pending=null;
  recordMarker('out:'+crypto.randomUUID());
  const run=(async()=>{
    // The old response may still Set-Cookie even after generation invalidation.
    // Finish that exchange before sending the revocation request.
    await exchange?.catch(()=>null);
    const result=await request('staff-session-logout');
    const revoked=result.kind==='ok'&&result.data.signedOut===true;
    // SDK signOut emits the original Authenticator signed-out event and also
    // revokes any tab-local refresh credential when exchange was unavailable.
    try { await sdkSignOut(); } catch { fallback?.(); }
    finally { clearSdkTokens(); }
    return revoked;
  })().finally(()=>{signingOut=null;logoutStarted=false;unavailableUntil=0;});
  signingOut=run;
  return run;
}
