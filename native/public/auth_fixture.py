"""Disposable HTTPS native cookie/CSRF contract. No provider calls or customer data."""
import argparse, json, ssl, secrets, hmac, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from http.cookies import SimpleCookie
from urllib.parse import urlparse
from pathlib import Path
p=argparse.ArgumentParser()
p.add_argument('--cert',required=True); p.add_argument('--key',required=True)
p.add_argument('--host',default='0.0.0.0'); p.add_argument('--port',type=int,default=4443)
p.add_argument('--evidence',required=True)
args=p.parse_args()
csrf=secrets.token_urlsafe(24); challenge=secrets.token_urlsafe(24); session=secrets.token_urlsafe(24)
lock=threading.Lock(); active=False; issued=False; events=[]
def record(event):
    events.append(event)
    Path(args.evidence).write_text(json.dumps({'syntheticOnly':True,'events':events},indent=2))
html="""<!doctype html><html><meta name=viewport content="width=device-width,initial-scale=1"><title>Native synthetic Auth</title><h1 id="status">AUTH_ORIGIN_PROBE_RUNNING</h1><script>
(async()=>{
 const check=(v,msg)=>{if(!v)throw Error(msg)};
 const post=(url,body,token)=>fetch(url,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-Customer-CSRF':token},body:JSON.stringify(body)});
 check(window.isSecureContext&&location.protocol==='https:','TLS context');
 const r=await fetch('/auth/state',{credentials:'same-origin',cache:'no-store'});
 check(r.ok,'challenge');const state=await r.json();
 check(!document.cookie.includes('qa_challenge='),'HttpOnly challenge');
 check((await post('/auth/step',{code:'synthetic-only'},'wrong')).status===403,'wrong CSRF refused');
 check((await post('/auth/step',{code:'synthetic-only'},state.csrf)).ok,'same-origin challenge accepted');
 check(!document.cookie.includes('qa_session='),'HttpOnly session');
 check((await post('/api/ecommerce/customer-session',{},'wrong')).status===403,'session wrong CSRF refused');
 check((await post('/api/ecommerce/customer-session',{},state.csrf)).ok,'owned cookie accepted');
 check((await post('/api/ecommerce/customer-session',{action:'logout'},state.csrf)).ok,'logout');
 check((await post('/api/ecommerce/customer-session',{},state.csrf)).status===401,'session revoked');
 check((await post('/auth/step',{code:'synthetic-only'},state.csrf)).status===401,'challenge replay refused');
 document.title='AUTH_ORIGIN_PROBE_PASSED';document.getElementById('status').textContent=document.title;
})().catch(e=>{document.title='AUTH_ORIGIN_PROBE_FAILED';document.getElementById('status').textContent=document.title+': '+e.message});
</script></html>"""
class Handler(BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def reply(self,code,body,ctype='application/json',cookie=None):
        self.send_response(code);self.send_header('Content-Type',ctype);self.send_header('Cache-Control','no-store')
        self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'")
        if cookie:self.send_header('Set-Cookie',cookie)
        data=body.encode() if isinstance(body,str) else json.dumps(body).encode()
        self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
    def do_GET(self):
        route=urlparse(self.path).path
        if route=='/auth/':return self.reply(200,html,'text/html')
        if route=='/auth/state':return self.reply(200,{'csrf':csrf},cookie=f'qa_challenge={challenge}; Path=/; Secure; HttpOnly; SameSite=Strict')
        return self.reply(404,{})
    def do_POST(self):
        global active, issued
        if self.headers.get('Origin') not in ('https://10.0.2.2:4443','https://localhost:4443'):
            return self.reply(403,{})
        if not hmac.compare_digest(self.headers.get('X-Customer-CSRF',''),csrf):
            with lock: record('csrf-refused')
            return self.reply(403,{})
        try:
            size=int(self.headers.get('Content-Length','0'))
            if not 0<=size<=2048:return self.reply(400,{})
            data=json.loads(self.rfile.read(size));cookies=SimpleCookie(self.headers.get('Cookie',''))
        except Exception:return self.reply(400,{})
        def has(name,value):return name in cookies and hmac.compare_digest(cookies[name].value,value)
        with lock:
            if self.path=='/auth/step':
                if issued or not has('qa_challenge',challenge) or data.get('code')!='synthetic-only':
                    record('challenge-replay-refused');return self.reply(401,{})
                issued=True;active=True;record('challenge-accepted')
                return self.reply(200,{},cookie=f'qa_session={session}; Path=/; Secure; HttpOnly; SameSite=Strict')
            if self.path=='/api/ecommerce/customer-session':
                if not active or not has('qa_session',session):
                    record('session-refused');return self.reply(401,{})
                if data.get('action')=='logout':
                    active=False;record('session-revoked')
                    return self.reply(200,{},cookie='qa_session=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0')
                record('session-accepted');return self.reply(200,{'syntheticOnly':True})
        return self.reply(404,{})
server=ThreadingHTTPServer((args.host,args.port),Handler)
tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);tls.minimum_version=ssl.TLSVersion.TLSv1_2;tls.load_cert_chain(args.cert,args.key)
server.socket=tls.wrap_socket(server.socket,server_side=True)
server.serve_forever()
