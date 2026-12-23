# gpe_saves.exe asks a pretend GOG for unlocks (nothing leaves this PC): python t_unlocks.py
import ctypes,json,os,re,shutil,subprocess,sys,tempfile,threading,zlib
from ctypes import wintypes
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
HERE=os.path.dirname(os.path.abspath(__file__)); B=os.path.join(HERE,'..','..','..','plugins','game-page-enhancer','backend')
CSC=r'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
src=lambda f:re.search(r'SOURCE = \[==\[\r?\n?(.*?)\]==\]',open(os.path.join(B,f),encoding='utf-8').read(),re.S)[1]
d=tempfile.mkdtemp(prefix='gpe-unlocks-')
def protect(b):
    class Blob(ctypes.Structure): _fields_=[('n',wintypes.DWORD),('p',ctypes.POINTER(ctypes.c_char))]
    i=Blob(len(b),ctypes.cast(ctypes.create_string_buffer(b,len(b)),ctypes.POINTER(ctypes.c_char))); o=Blob()
    assert ctypes.windll.crypt32.CryptProtectData(ctypes.byref(i),None,None,None,None,0,ctypes.byref(o)); return ctypes.string_at(o.p,o.n)
ANS={'1':(200,{'items':[{'achievement_key':'A','name':'One','date_unlocked':'2026-01-02T03:04:05+0000'},{'achievement_key':'B','name':'Two','date_unlocked':None}]}),
     '2':(200,{'items':[]}),'3':(200,{'oops':1}),'4':(401,{'error':'x'}),'5':(503,{}),'6':(200,None)}
seen=[]
class H(BaseHTTPRequestHandler):
    def log_message(*a): pass
    def do_GET(s):
        p=s.path; seen.append((p,s.headers.get('Authorization')))
        m=re.search(r'/products/(\d)/',p); c=200
        if m: b=json.dumps({'items':[] if m[1]=='6' else [{'link':'https://cdn.gog.com/meta/'+m[1]}]}).encode()
        elif '/meta/' in p: b=zlib.compress(json.dumps({'clientId':'c'+p[-1],'clientSecret':'s'}).encode())
        elif 'auth.gog.com/token' in p: b=json.dumps({'access_token':'key','user_id':'77','refresh_token':'new'}).encode()
        else: c,j=ANS[re.search(r'/clients/c(\d)/',p)[1]]; b=json.dumps(j).encode()
        s.send_response(c); s.send_header('Content-Length',str(len(b))); s.end_headers(); s.wfile.write(b)
bad=[]
def want(ok,what):
    if not ok: bad.append(what)
try:
    a=src('cloudsaves.lua'); open(d+r'\a.cs','w',encoding='utf-8').write(a); open(d+r'\b.cs','w',encoding='utf-8').write(a.split('\n[assembly')[0]+'\n'+src('cloudsync.lua'))
    r=subprocess.run([CSC,'/nologo','/target:winexe','/r:System.Security.dll','/r:System.Web.Extensions.dll','/out:'+d+r'\s.exe',d+r'\a.cs',d+r'\b.cs'],capture_output=True,text=True); assert os.path.exists(d+r'\s.exe'),r.stdout
    v=protect(json.dumps({'refresh':'old','access':'x','account':'77'}).encode()); open(d+r'\v.dat','wb').write(v)
    w=ThreadingHTTPServer(('127.0.0.1',0),H); threading.Thread(target=w.serve_forever,daemon=True).start()
    json.dump({'op':'unlocks','store':'gog','vault':d+r'\v.dat','api':'http://127.0.0.1:%d'%w.server_port,'games':[{'id':i} for i in ANS]},open(d+r'\q.job','w'))
    subprocess.run([d+r'\s.exe',d+r'\q.job'],timeout=60); t=open(d+r'\q.out',encoding='utf-8').read(); g={x['id']:x for x in json.loads(t)['games']}
    want(g['1']['would']=='ok' and g['1']['who']=='77' and [(x['key'],bool(x['at'])) for x in g['1']['list']]==[('A',True),('B',False)],'the list is read wrongly')
    for i,to in {'2':'none','3':'odd','4':'refused','5':'offline','6':'noCloud'}.items(): want(g[i]['would']==to and not g[i].get('list'),'%s: %s instead of %s'%(i,g[i]['would'],to))
    want('key' not in re.sub(r'"key":"[AB]"','',t) and '_secret' not in t and '"s"' not in t,'a key or secret is in the answer')
    want(all('without_new_session=1' in p for p,_ in seen if '/token' in p),'the sign-in of the plugin would be replaced')
    want(all((h=='Bearer key')==('/clients/' in p) for p,h in seen),'a key went to the wrong address')
    want(open(d+r'\v.dat','rb').read()==v,'the stored sign-in was changed')
finally: shutil.rmtree(d,ignore_errors=True)
print('bad:',len(bad),*bad); sys.exit(bool(bad))
