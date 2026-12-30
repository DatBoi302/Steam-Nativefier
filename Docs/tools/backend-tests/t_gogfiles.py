# gpe_fetch.exe and a pretend GOG (nothing leaves this PC): install, check, repair, update, DLC, uninstall. python t_gogfiles.py
import ctypes,hashlib,json,os,re,shutil,subprocess,sys,tempfile,threading,time,zlib
from ctypes import wintypes
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
HERE=os.path.dirname(os.path.abspath(__file__)); B=os.path.join(HERE,'..','..','..','plugins','game-page-enhancer','backend')
CSC=r'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
src=lambda f:re.search(r'\[==\[\r?\n?(.*?)\]==\]',open(os.path.join(B,f),encoding='utf-8').read(),re.S)[1]
W=os.path.realpath(tempfile.mkdtemp(prefix='gpe-gogfiles-')); # the long name, never JOHNDO~1
md=lambda b:hashlib.md5(b).hexdigest()
def seal(b):
    class Blob(ctypes.Structure): _fields_=[('n',wintypes.DWORD),('p',ctypes.POINTER(ctypes.c_char))]
    i=Blob(len(b),ctypes.cast(ctypes.create_string_buffer(b,len(b)),ctypes.POINTER(ctypes.c_char))); o=Blob()
    assert ctypes.windll.crypt32.CryptProtectData(ctypes.byref(i),None,None,None,None,0,ctypes.byref(o)); return ctypes.string_at(o.p,o.n)
class Gog(ThreadingHTTPServer):
    daemon_threads=True
    def __init__(s): super().__init__(('127.0.0.1',0),H); s.meta={}; s.piece={}; s.builds=[]; s.owned={'9'}; s.asked=[]; s.spoil=0; s.cut=10**9; s.keys=[]; threading.Thread(target=s.serve_forever,daemon=True).start()
    def depot(s,files,product='9',lang='en-US',flags={}):
        items=[]
        for n,b in files.items():
            ch=[]
            for k in range(0,len(b),1000):
                c=b[k:k+1000]; z=zlib.compress(c); s.piece[md(z)]=z; ch.append(dict(md5=md(c),size=len(c),compressedMd5=md(z),compressedSize=len(z)))
            items.append(dict(type='DepotFile',path=n.replace('/','\\'),chunks=ch,flags=flags.get(n,[]),md5=md(b)))
        z=zlib.compress(json.dumps({'depot':{'items':items}}).encode()); s.meta[md(z)]=z
        return dict(productId=product,languages=[lang],manifest=md(z),size=1)
    def build(s,no,version,depots,deps=[],products=('9',)):
        z=zlib.compress(json.dumps(dict(baseProductId='9',depots=depots,dependencies=deps,products=[dict(productId=p,name=p) for p in products],installDirectory='G')).encode()); s.meta['b'+no]=z
        s.builds.insert(0,dict(build_id=no,version_name=version,public=True,branch=None,generation=2,link='https://cdn.gog.com/meta/b'+no))
class H(BaseHTTPRequestHandler):
    def log_message(*a): pass
    def do_GET(s):
        g=s.server; p=s.path; c=200; g.keys.append((p,s.headers.get('Authorization')))
        m=re.search(r'/products/(\d+)/secure_link',p)
        if '/builds?' in p: b=json.dumps({'items':g.builds}).encode()
        elif '/products?ids=' in p: b=json.dumps([{'id':int(i),'images':{'logo2x':'//images.gog.com/'+i+'.jpg'}} for i in p.split('=')[1].split(',')]).encode()
        elif m: c=200 if m[1] in g.owned else 403; b=json.dumps({'urls':[dict(url_format='{base_url}/store/{token}{path}',parameters=dict(base_url='https://cdn.gog.com',path='',token='t'))]}).encode()
        elif '/store/' in p:
            h=p.split('/')[-1]; g.asked.append(h); b=g.piece[h]
            if len(g.asked)>g.cut: c=503; b=b''
            elif g.spoil: g.spoil-=1; b=b[:-1]+bytes([b[-1]^1])
        else: b=g.meta[p.split('/')[-1]]
        s.send_response(c); s.send_header('Content-Length',str(len(b))); s.end_headers(); s.wfile.write(b)
def put(root,files):
    for n,b in files.items(): p=os.path.join(root,n); os.makedirs(os.path.dirname(p),exist_ok=True); open(p,'wb').write(b)
def tree(root): return {os.path.relpath(os.path.join(d,n),root).replace('\\','/'):open(os.path.join(d,n),'rb').read() for d,_,ns in os.walk(root) for n in ns}
class Box:
    def __init__(s,name): s.d=os.path.join(W,name); shutil.rmtree(s.d,ignore_errors=True); os.makedirs(s.d); s.game=os.path.join(s.d,'G','Game'); s.list=os.path.join(s.d,'x.list'); s.g=Gog(); open(s.d+r'\.test','w').close(); s.weak=''
    def run(s,**k):
        for f in ('st','cancel','pause'): 
            if os.path.exists(os.path.join(s.d,f)): os.remove(os.path.join(s.d,f))
        j=dict(status=s.d+r'\st',cancel=s.d+r'\cancel',pause=s.d+r'\pause',list=s.list,replaced=s.d+r'\mine',name='Game',game='9',token='key',weak=s.weak or 'x',gogapi='http://127.0.0.1:%d'%s.g.server_port,created='',total='0',**k)
        open(s.d+r'\job','wb').write(seal('\n'.join(a+'='+str(b) for a,b in j.items()).encode())); subprocess.run([EXE,s.d+r'\job'],timeout=60)
        return dict(l.split('=',1) for l in open(s.d+r'\st',encoding='utf-8').read().splitlines() if '=' in l)
    def fresh(s,**k): return s.run(root=os.path.join(s.d,'G')+'\\',url1='http://127.0.0.1:1/x',files='1',size='0',**k)
    def work(s,what,**k): return s.run(kind='gogfiles',install=s.game,dest=s.game,work=what,**k)
INFO='goggame-9.info'; A={INFO:b'{}','game.exe':b'D'*1000+b'E'*1500,'data/big.bin':bytes(range(256))*20,'old.txt':b'old','empty.txt':b''}
N={INFO:b'{}','game.exe':b'F'*2600,'data/big.bin':A['data/big.bin'],'new.txt':b'new','empty.txt':b''}
def need(ok,what):
    if not ok: raise AssertionError(what)
def placed(b): b.g.build('1','1.0',[b.g.depot(A)]); r=b.fresh(); need(r['state']=='done' and r['way']=='files 1','install: %s %s'%(r['state'],r['error'])); return r
def install(b): placed(b); need(tree(b.game)==A,'the files are not GOG\'s'); need(all(h is None for p,h in b.g.keys if 'secure_link' not in p),'the sign-in went to the file host')
def spoiled(b): b.g.spoil=2; placed(b); need(tree(b.game)==A,'a damaged piece was accepted')
def resume(b):
    b.g.build('1','1.0',[b.g.depot(A)]); b.g.cut=3; r=b.fresh(); need(r['state']=='paused','a cut connection: '+r['state']); need(not os.path.exists(b.game+r'\game.exe'),'half a game was put in place')
    b.g.cut=10**9; had=set(b.g.asked[:3]); b.g.asked.clear(); r=b.fresh(dest=b.game); need(r['state']=='done' and tree(b.game)==A,'it does not go on'); need(not had&set(b.g.asked),'it starts from the beginning')
def verify(b):
    placed(b); put(b.game,{'game.exe':b'D'*1000+b'E'*1499+b'x','save.sav':b's'}); os.remove(b.game+r'\old.txt'); t=tree(b.game); r=b.work('verify',build='1'); need(r['found']=='1,1,5','found '+r['found']); need(tree(b.game)==t,'checking changed something')
def repair(b):
    placed(b); mine=b'D'*1000+b'E'*1499+b'x'; put(b.game,{'game.exe':mine,'save.sav':b's'}); os.remove(b.game+r'\old.txt'); b.g.build('2','2.0',[b.g.depot(N)])
    r=b.work('repair',build='1'); need(r['state']=='done','repair: '+r['error']); need(tree(b.game)=={**A,'save.sav':b's'},'not as it was delivered'); need(mine in tree(b.d+r'\mine').values() if os.path.isdir(b.d+r'\mine') else False,'my version is gone')
def by_version(b): placed(b); b.g.build('2','2.0',[b.g.depot(N)]); need(b.work('verify',version='1.0')['found']=='0,0,5','checked against another version'); r=b.work('verify',version='0.9'); need(r['state']=='error' and 'Update' in r['error'],'a version GOG does not list: '+r['state'])
def update(b):
    placed(b); put(b.game,{'save.sav':b's','data/big.bin':b'mod'}); b.g.asked.clear(); b.g.build('2','2.0',[b.g.depot(N)]); r=b.work('update'); need(r['state']=='done' and r['way']=='files 2',r['error']); need(tree(b.game)=={**N,'save.sav':b's'},'not the new version'); need(b'mod' in tree(b.d+r'\mine').values() if os.path.isdir(b.d+r'\mine') else False,'my changed file is gone')
def mine_stays(b): placed(b); put(b.game,{'old.txt':b'my notes'}); b.g.build('2','2.0',[b.g.depot(N)]); b.work('update'); need(tree(b.game).get('old.txt')==b'my notes','a changed file was taken away')
def dlc(b):
    D={'dlc/a.bin':b'a'*10}; X={'dlc/b.bin':b'b'*10}; b.g.owned={'9','10'}; b.g.build('1','1.0',[b.g.depot(A),b.g.depot(D,'10'),b.g.depot(X,'11')],products=('9','10','11')); r=b.fresh(); need(tree(b.game)=={**A,**D},'DLC: '+r['state']+r['error'])
D10={'goggame-10.info':b'{}','dlc/a.bin':b'a'*2500,'old.txt':b'dlc has its own'}
def three(b,own=('9','10')): b.g.owned=set(own); b.g.build('1','1.0',[b.g.depot(A),b.g.depot(D10,'10'),b.g.depot({'goggame-11.info':b'{}','dlc/b.bin':b'b'*10},'11')],products=('9','10','11'))
def dlc_remove(b):
    three(b); b.fresh(); full={**A,**D10}; need(tree(b.game)==full,'install'); put(b.game,{'save.sav':b's','dlc/a.bin':b'my mod','dlc/mine.txt':b'm'}); r=b.work('remove',build='1',dlc='10')
    need(r['state']=='done',r['error']); need(tree(b.game)=={**A,'save.sav':b's','dlc/mine.txt':b'm'},'left: %s'%sorted(tree(b.game))); need(b'my mod' in tree(b.d+r'\mine').values() if os.path.isdir(b.d+r'\mine') else False,'my changed file is gone')
    names={l.split('\t')[3] for l in open(b.list,encoding='utf-8').read().split('\n') if l}; need(names==set(A),'the list still has it: %s'%names)
def dlc_add(b):
    three(b); b.fresh(); b.work('remove',build='1',dlc='10'); os.remove(b.game+r'\data\big.bin'); b.g.asked.clear(); r=b.work('add',build='1',dlc='10'); t=tree(b.game)
    need(r['state']=='done',r['error']); need(t=={**{k:v for k,v in A.items() if k!='data/big.bin'},**D10},'not there, or the rest was touched'); need({l.split('\t')[3] for l in open(b.list,encoding='utf-8').read().split('\n') if l}==set(A)|set(D10),'the list does not know it')
def dlc_quiet(b):
    three(b); b.fresh(); b.work('remove',build='1',dlc='10'); need(b.work('verify',build='1')['found']=='0,0,5','a DLC that is not here counts as missing'); b.work('repair',build='1'); need(tree(b.game)==A,'a repair brought the DLC back')
    b.g.build('2','2.0',[b.g.depot(N),b.g.depot(D10,'10')],products=('9','10')); b.work('update'); need(tree(b.game)==N,'an update brought the DLC back: %s, list %s'%(sorted(set(tree(b.game))^set(N)),open(b.list).read()))
def dlc_update(b):
    three(b); b.fresh(); E={'goggame-10.info':b'{}','dlc/renamed.bin':b'z'}; b.g.build('2','2.0',[b.g.depot(N),b.g.depot(E,'10')],products=('9','10')); b.work('update'); need(tree(b.game)=={**N,**E},'the DLC did not follow the update: %s'%sorted(tree(b.game)))
def dlc_foreign(b): three(b); b.fresh(); t=tree(b.game); r=b.work('add',build='1',dlc='11'); need(r['state']=='error' and 'own' in r['error'],'a DLC that is not owned: '+r['state']); need(tree(b.game)==t,'something changed')
def dlc_cut(b):
    three(b); b.fresh(); b.work('remove',build='1',dlc='10'); b.g.asked.clear(); b.g.cut=1; r=b.work('add',build='1',dlc='10'); need(r['state'] in('paused','error'),'a cut connection: '+r['state']); need(tree(b.game).get('dlc/a.bin') is None,'half a DLC'); b.g.cut=10**9; r=b.work('add',build='1',dlc='10'); need(tree(b.game)=={**A,**D10},'it does not go on')
def dlc_list(b):
    three(b); b.fresh(); q=lambda:(b.run(kind='gogdlc',install=b.game,lang='en',build='1',answer=b.d+r'\ans'),open(b.d+r'\ans',encoding='utf-8').read())[1]
    need(re.match('ok\n10\t1\t2517\t\\d+\thttps://images.gog.com/10.jpg\t10\n$',q()),'list: '+repr(q())); b.work('remove',build='1',dlc='10'); t=tree(b.game); need('10\t0\t' in q(),'still here: '+q()); need(tree(b.game)==t,'looking changed something')
def dlc_setup(b):
    b.g.owned={'9','10'}; b.g.build('1','1.0',[b.g.depot(A)]); b.fresh(); b.g.builds.clear(); b.g.build('1','1.0',[b.g.depot(A),b.g.depot({**D10,'goggame-10.script':json.dumps({'actions':[{'install':{'action':'Execute'}}]}).encode()},'10')],products=('9','10')); r=b.work('add',build='1',dlc='10')
    need(r['state']=='error' and 'installer' in r['error'],'a DLC with a setup was put there without it: '+r['state']); need(tree(b.game)==A,'something is left of it'); b.run(kind='gogdlc',install=b.game,lang='en',build='1',answer=b.d+r'\ans'); need('10\t2\t' in open(b.d+r'\ans').read(),'the list does not say so')
def limit(b):
    R={**A,'noise.bin':os.urandom(60000)}; open(b.d+r'\limit.txt','w').write('160'); b.g.build('1','1.0',[b.g.depot(R)]); t=time.time(); r=b.fresh(); t=time.time()-t; need(r['state']=='done' and tree(b.game)==R,r['error']); need(t>2,'60 KB at 20 KB/s took %.1f s'%t)
def refused(b):
    for k in ({'deps':['MSVC2015']},{}):
        b.g.builds.clear(); b.g.asked.clear(); f={**A,'goggame-9.script':json.dumps({'actions':[{'install':{'action':'setRegistry'}}]}).encode()}; b.g.build('1','1.0',[b.g.depot(f if not k else A)],**k); r=b.fresh()
        need(r['way'] and not r['way'].startswith('files') and r['state']!='done','a game that needs GOG\'s setup was installed without it'); need(len(b.g.asked)<=1,'it was downloaded for nothing')
def language(b):
    G={**A,'text.txt':b'deutsch'}; E={**A,'text.txt':b'english'}; b.g.build('1','1.0',[b.g.depot(E),b.g.depot(G,lang='de-DE')]); r=b.fresh(lang='de'); need(tree(b.game)==G,'not in German: '+r['error']); need(b.work('verify',build='1',lang='de')['found']=='0,0,6','a German copy looks damaged'); need(b.work('verify',build='1',lang='xx')['state']=='error','the language was guessed')
def outside(b): b.g.build('1','1.0',[b.g.depot({**A,'../../evil.txt':b'x'})]); r=b.fresh(); need(r['state']!='done' and not os.path.exists(os.path.join(b.d,'evil.txt')),'a file was written outside the folder')
def remove(b):
    placed(b); put(b.game,{'save/s.sav':b's','old.txt':b'my notes'}); j=b.d+r'\rm'; open(j,'w').write(b.game+'\n'+b.list+'\n'); subprocess.run([EXE,'--gog-files-remove',j],timeout=30); t=tree(b.game); need(open(j+'.done').read()=='ok',open(j+'.done').read()); need(set(t)=={'save/s.sav','old.txt','gpe-uninstalled.txt'},'left: %s'%sorted(t))
    r=b.fresh(); need(tree(b.game).get('save/s.sav')==b's' and os.path.exists(b.game+r'\game.exe'),'installing again does not use the folder')
def remove_all(b): placed(b); j=b.d+r'\rm'; open(j,'w').write(b.game+'\n'+b.list+'\n'); subprocess.run([EXE,'--gog-files-remove',j],timeout=30); need(not os.path.exists(b.game),'the empty folder stays')
TESTS=dict(install='',spoiled='',resume='',verify='',repair='keep',by_version='',update='keep',mine_stays='mine',dlc='',dlc_remove='',dlc_add='',dlc_quiet='dlchere',dlc_update='',dlc_foreign='',dlc_cut='',dlc_list='',dlc_setup='',limit='limit',refused='',language='',outside='',remove='',remove_all='')
def one(n,weak=''):
    b=Box(n+weak); b.weak=weak
    try: globals()[n](b); return None
    except Exception as e: return '%s: %s'%(type(e).__name__,e) if not isinstance(e,AssertionError) else str(e)
    finally: b.g.shutdown()
if __name__=='__main__':
    os.makedirs(W+r'\bin'); a=src('itch.lua'); u='\n'.join(l for l in a.split('static partial class')[0].split('\n') if l.startswith('using'))
    open(W+r'\bin\a.cs','w',encoding='utf-8').write(a); open(W+r'\bin\b.cs','w',encoding='utf-8').write(u+'\n'+src('gogfiles.lua')); open(W+r'\bin\c.cs','w',encoding='utf-8').write(u+'\n'+src('brake.lua')); EXE=W+r'\bin\gpe_fetch.exe'
    r=subprocess.run([CSC,'/nologo','/target:winexe','/r:System.Security.dll','/r:System.Drawing.dll','/r:System.IO.Compression.dll','/r:System.Web.Extensions.dll','/r:System.IO.Compression.FileSystem.dll','/out:'+EXE,W+r'\bin\a.cs',W+r'\bin\b.cs',W+r'\bin\c.cs'],capture_output=True,text=True); assert os.path.exists(EXE),r.stdout[:900]
    from concurrent.futures import ThreadPoolExecutor
    t0=time.time(); jobs=[(n,w) for n,w in TESTS.items() if not sys.argv[1:] or n in sys.argv[1:]]; jobs=[(n,'') for n,_ in jobs]+[(n,w) for n,w in jobs if w]
    with ThreadPoolExecutor(5) as x: res=list(x.map(lambda j:one(*j),jobs))
    bad=0
    for (n,w),r in zip(jobs,res):
        if bool(r)!=bool(w): bad+=1; print(n,w and 'without "%s" passes all the same'%w,r or '')
    print('bad:',bad,'of',len(jobs),'in %d s'%(time.time()-t0)); shutil.rmtree(W,ignore_errors=True); sys.exit(bool(bad))
