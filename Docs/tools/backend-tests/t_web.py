"""web.lua and jobs.lua on this PC without Steam: uv run --no-project --with lupa --with psutil python t_web.py"""
import sys,time,threading,socket,http.server,os
import importlib
for m in ('lupa.luajit21','lupa.luajit20','lupa'):
    try: L=importlib.import_module(m); break
    except Exception as e: print(m,e)
print(L.__name__)
seen=[]
class H(http.server.BaseHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    def log_message(s,*a): pass
    def go(s):
        n=int(s.headers.get('Content-Length') or 0); b=s.rfile.read(n); seen.append((s.command,s.path,dict(s.headers),b))
        p=s.path
        def out(c,b=b'',h=()):
            s.send_response(c); [s.send_header(*x) for x in h]; s.send_header('Content-Length',str(len(b))); s.end_headers(); s.wfile.write(b)
        if p=='/nul': out(200,b'a\0b\xff\xfe')
        elif p=='/rel/x': out(302,b'',[('Location','y')])
        elif p=='/rel/y': out(200,b'rel ok')
        elif p=='/other': out(302,b'',[('Location',f'http://localhost:{P}/echo')])
        elif p=='/loop': out(302,b'',[('Location','/loop')])
        elif p=='/slow': time.sleep(8); out(200,b'late')
        elif p=='/drip':
            s.send_response(200); s.send_header('Content-Length','100'); s.end_headers()
            try:
                for i in range(100): s.wfile.write(b'x'); s.wfile.flush(); time.sleep(.3)
            except OSError: pass
        elif p=='/404': out(404,b'nope')
        elif p=='/empty': out(200)
        elif p=='/big': out(200,bytes(range(256))*4096*20)
        elif p.startswith('/wait'): time.sleep(1); out(200,b'w')
        else: out(200,repr((s.command,s.path,{k.lower():v for k,v in s.headers.items()},b)).encode())
    do_GET=do_POST=do_PUT=do_DELETE=do_HEAD=go
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),H); P=srv.server_port; srv.daemon_threads=True
threading.Thread(target=srv.serve_forever,daemon=True).start()
hole=socket.socket(); hole.bind(('127.0.0.1',0)); hole.listen(5); HP=hole.getsockname()[1]
lua=L.LuaRuntime(unpack_returned_tuples=True,encoding='latin-1')
pumps=[0]
def ver(): pumps[0]+=1; return 'x'
g=lua.globals(); g.ver=ver
lua.execute(r'''package.path=[[D:/Code Projects/Steam Plugins/Game Page Enhancer/plugins/game-page-enhancer/backend/?.lua]]
package.preload.millennium=function() return {version=ver} end
package.preload.http=function() return {request=function() return nil,"REAL" end,download=function() return nil,"REAL" end} end
web=require("web")''')
f=lua.eval('function(u,o) local r,e=web.request(u,o) return r and r.status, r and r.body, e, r and r.headers and r.headers["Content-Length"] end')
d=lua.eval('function(u,p,o) local r,e=web.download(u,p,o) return r and r.status, r and r.bytes_written, e end')
def T(n,ok,x=''): print('ok  ' if ok else 'FAIL',n,str(x)[:200])
B=f'http://127.0.0.1:{P}'
t=lambda s:lua.eval(s)
def R(p,o='{}'):
    t0=time.time(); pumps[0]=0; r=f(B+p if p.startswith('/') else p,t(o)); return r,round(time.time()-t0,2)
r,s=R('/echo?appids[0]=5&q=a%20b'); T('get',r[0]==200,(r,s))
r,s=R('/nul'); T('zero bytes',r[1]=='a\0b\xff\xfe',r)
r,s=R('/rel/x'); T('relative redirect',r[1]=='rel ok',r)
r,s=R('/rel/x','{follow_redirects=false}'); T('no follow',r[0]==302,r)
r,s=R('/other','{headers={Authorization="Bearer S"}}'); T('sign-in stays home',r[0]==200 and 'Bearer' not in r[1],r)
r,s=R('/echo','{headers={Authorization="Bearer S",["X-A"]="1"}}'); T('sign-in sent',"'authorization': 'Bearer S'" in r[1] and "'x-a': '1'" in r[1])
r,s=R('/echo','{method="POST",data="a=1&b=\\195\\169\\0z",auth={user="u",pass="p"}}'); T('post',"dTpw" in r[1] and 'urlencoded' in r[1] and '\\x00z' in r[1] and '\\xc3\\xa9' in r[1],r)
r,s=R('/other','{method="POST",data="a=1"}'); T('post then redirect = get',"('GET'" in r[1],r)
r,s=R('/loop'); T('loop ends',r[0] is None,(r,s))
r,s=R('/404'); T('404',r[0]==404 and r[1]=='nope',r)
r,s=R('/empty'); T('empty',r[0]==200 and r[1]=='',r)
r,s=R('/slow','{timeout=2}'); T('slow: ends at 2 s',r[0] is None and s<2.4,(r,s,pumps))
r,s=R('/drip','{timeout=3}'); T('drip: ends at 3 s',r[0] is None and s<3.4,(r,s,pumps))
r,s=R(f'http://127.0.0.1:{HP}/','{timeout=2}'); T('silent server',r[0] is None and s<2.4,(r,s))
r,s=R('http://10.255.255.1/','{timeout=2}'); T('no route',r[0] is None and s<2.4,(r,s))
r,s=R('http://no-such-host-gpe.invalid/','{timeout=4}'); T('no such host',r[0] is None and s<4.4,(r,s))
r,s=R('http://127.0.0.1:1/','{timeout=5}'); T('refused',r[0] is None,(r,s))
r,s=R('file:///c:/windows/win.ini'); T('only http',r[0] is None,r)
p=os.path.join(os.environ['TEMP'],'gpe web \u00e9.bin'); p2=os.path.join(os.environ['TEMP'],'gpeweb.bin')
t0=time.time(); r=d(B+'/big',p2,t('{}')); T('download 20 MB',r[0]==200 and open(p2,'rb').read()==bytes(range(256))*4096*20,(r,round(time.time()-t0,2)))
r=d(f'http://127.0.0.1:{HP}/',p2,t('{timeout=1}')); T('failed download leaves no file',not os.path.exists(p2),r)
r,s=R('https://expired.badssl.com/','{timeout=8}'); T('bad certificate refused',r[0] is None,(r,s))
for u in ('https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=620','https://store.steampowered.com/appreviews/620?json=1&num_per_page=0','https://api.github.com/repos/DatBoi302/Steam-Nativefier/releases/latest','https://www.pcgamingwiki.com/api/appid.php?appid=620'):
    r,s=R(u,'{timeout=10,headers={["User-Agent"]="SteamNativefier"}}'); T(u[8:40],r[0]==200,(s,pumps,len(r[1] or ''),r[2]))
# ---- calls that are set aside (jobs.lua) ----
lua.execute(r"""
log={}
require("jobs").adopt(function()
  function slow(u) log[#log+1]="in" local r=web.request(u,{timeout=5}) log[#log+1]="out" return r and r.body or "none" end
  function get_player_count(u) local r=web.request(u,{timeout=5}) return r and r.body end
  function quick() return "q" end
  function bad(u) web.request(u,{}) error("oops",0) end
  function slip(u) web.request(u,{}) local x; return x.y end
  function viasort(u) local t={2,1}; table.sort(t,function(a,b) web.request(u,{}) return a<b end) return t[1] end
  function inner(u) return slow(u) end
  function diag_x(u) return slow(u) end
  function two(u) local a=web.request(u,{}) local ok,b=pcall(web.request,u,{}) return a.body..b.body end
end)
J=require("jobs")
function jmore() local t=J.more() return table.concat(t,",") end
""")
import re
g=lua.globals()
def start(n,*a):
    r=g[n](*a); m=re.match(r'\{"gpe_wait":(\d+)\}',str(r)); return int(m.group(1)) if m else r
def drain(ids,lim=12):
    got={}; t0=time.time()
    while len(got)<len(ids) and time.time()-t0<lim:
        for i in [int(x) for x in g.jmore().split(',') if x]:
            if i in got: continue
            try: got[i]=g.J.take(i)
            except Exception as e: got[i]='ERR '+str(e)
        time.sleep(.01)
    return got,round(time.time()-t0,2)
W=B+'/wait'
T('no web: answered at once',start('quick')=='q')
a=start('slow',W); t0=time.time(); q=start('quick'); T('others go on meanwhile',isinstance(a,int) and q=='q' and time.time()-t0<.05)
b=start('slow',W); got,s=drain([a,b]); T('web calls take turns',got=={a:'w',b:'w'} and 1.9<s<2.6 and list(g.log.values())==['in','in','out','out'],(got,s,list(g.log.values())))
ids=[start('get_player_count',W) for _ in range(4)]; got,s=drain(ids); T('lookups run side by side',s<1.5 and set(got.values())=={'w'},s)
a=start('bad',W); got,s=drain([a]); T('an error arrives as one','oops' in got[a],got)
a=start('slip',W); got,s=drain([a]); T('a slip too','ERR' in got[a],got)
a=start('slow',W); got,s=drain([a]); T('the turn is free after an error',got=={a:'w'},got)
T('below table.sort it waits by itself',start('viasort',B+'/rel/y')==1)
a=start('inner',W); got,s=drain([a]); T('a function that asks another',got=={a:'w'},got)
T('diag_ calls are never set aside',start('diag_x',W)=='w')
a=start('two',W); got,s=drain([a]); T('two requests, one below pcall',got=={a:'ww'},got)
a=start('slow',f'http://127.0.0.1:{HP}/'); b=start('slow',W); got,s=drain([a,b]); T('a dead server holds its line 5 s, no longer',got[b]=='w' and s<6.8,(got,s))
# ---- the proxy of the environment is the second try ----
px=[0]
class PX(H):
    def do_GET(s):
        px[0]+=1; b=b'via proxy '+s.path.encode(); s.send_response(200); s.send_header('Content-Length',str(len(b))); s.end_headers(); s.wfile.write(b)
ps=http.server.ThreadingHTTPServer(('127.0.0.1',0),PX); ps.daemon_threads=True; threading.Thread(target=ps.serve_forever,daemon=True).start()
lua.execute(f'web.test_proxy="http://127.0.0.1:{ps.server_port}/"')
r,s=R('http://api.steampowered.com/nothing-here','{timeout=8}'); T('straight first',px[0]==0 and 'via' not in str(r[1]),(r[0],s))
r,s=R('http://no-such-host-gpe.invalid/x','{timeout=9}'); T('then the proxy',r[1]=='via proxy http://no-such-host-gpe.invalid/x',(r,s))
r,s=R('http://no-such-host-gpe.invalid/y','{timeout=9}'); T('the proxy is remembered',s<1 and 'via' in r[1],s)
lua.execute(f'web.test_proxy="http://127.0.0.1:{HP}"'); r,s=R('http://api.steampowered.com/','{timeout=4}'); T('a proxy that hangs: at most the limit',s<4.5,(r[0],r[2],s))
lua.execute('web.test_proxy=nil')
import gc,psutil
m0=psutil.Process().memory_info().rss
for i in range(300): R('/echo')
m1=psutil.Process().memory_info().rss; T('no leak in 300',m1-m0<8e6,(m1-m0)//1024)
t0=time.time(); [R('/echo') for _ in range(100)]; print('ms each',(time.time()-t0)*10)
