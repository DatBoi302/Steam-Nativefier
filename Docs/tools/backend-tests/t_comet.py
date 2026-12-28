# gpe_store.exe gog: is comet started beside the game, with the sign-in in a file that is gone at once, and ended after it? Everything here is made up.
# python t_comet.py            pretend comet, pretend game
# python t_comet.py real       the real comet of comet.ini with the pretend game: does it accept the account and listen?
import ctypes,json,os,re,shutil,socket,subprocess,sys,tempfile,time
HERE=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,HERE); from t_gogfiles import seal
CSC=r'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'; B=os.path.join(HERE,'..','..','..','plugins','game-page-enhancer','backend')
W=os.path.realpath(tempfile.mkdtemp(prefix='gpe-comet-')); os.chdir(HERE)
def cs(name,code,refs=()):
    open(W+'\\'+name+'.cs','w',encoding='utf-8').write(code); r=subprocess.run([CSC,'/nologo','/target:winexe',*refs,'/out:'+W+'\\'+name+'.exe',W+'\\'+name+'.cs'],capture_output=True,text=True); assert os.path.exists(W+'\\'+name+'.exe'),r.stdout[:800]
FAKE='''using System;using System.IO;using System.Net;using System.Net.Sockets;using System.Threading;class C{static void Main(string[] a){string d=Environment.GetEnvironmentVariable("LOCALAPPDATA"),f=Environment.GetEnvironmentVariable("APPDATA")+"\\\\heroic\\\\gog_store\\\\auth.json";
File.WriteAllText(d+"\\\\args",string.Join("|",a));File.WriteAllText(d+"\\\\auth",File.ReadAllText(f));File.WriteAllText(d+"\\\\where",f);Thread.Sleep(500);TcpListener l=new TcpListener(IPAddress.Loopback,9977);l.Start();{Directory.CreateDirectory(d+"\\\\comet\\\\redist");if(Directory.Exists(d+"\\\\slow"))Thread.Sleep(3000);File.WriteAllText(d+"\\\\comet\\\\redist\\\\.desktop-galaxy-peer-windows.toml","x");}File.WriteAllText(d+"\\\\pid",System.Diagnostics.Process.GetCurrentProcess().Id.ToString());Thread.Sleep(60000);}}'''
GAME='''using System;using System.IO;using System.Net.Sockets;using System.Threading;class G{static void Main(){string h=Path.GetDirectoryName(System.Reflection.Assembly.GetExecutingAssembly().Location);string s;try{using(TcpClient c=new TcpClient("127.0.0.1",9977))s="reached";}catch{s="nobody";}
File.WriteAllText(h+"\\\\heard",s);Thread.Sleep(4000);}}'''
def busy():
    with socket.socket() as s: return s.connect_ex(('127.0.0.1',9977))==0
bad=[]
def want(ok,what):
    if not ok: bad.append(what)
def play(ini,wait=25,stop=False):
    g=W+'\\game'; shutil.rmtree(g,ignore_errors=True); os.makedirs(g); shutil.copy(W+'\\game1.exe',g+'\\g.exe'); json.dump(dict(gameId='1',rootGameId='1',name='x',playTasks=[dict(isPrimary=True,path='g.exe',type='FileTask')]),open(g+'\\goggame-1.info','w'))
    open(W+'\\comet.ini','w').write(ini); t=time.time(); p=subprocess.Popen([W+'\\gpe_store.exe','gog','1','launch',g])
    if stop: time.sleep(3.5); p.kill(); return time.time()-t
    p.wait(wait+15); return time.time()-t
def heard():
    try: return open(W+'\\game\\heard').read()
    except OSError: return 'not started'
try:
    x=open(os.path.join(B,'xbox_layer.lua'),encoding='utf-8').read(); x=x[x.index('[==[')+4:]
    s=open(os.path.join(B,'importer.lua'),encoding='utf-8').read(); s=s[s.index('LAUNCH_SOURCE = [==[')+20:]; cs('gpe_store',s[:s.index(']==]')]+x[:x.index(']==]')],['/r:System.Management.dll','/r:System.Security.dll','/r:System.ServiceProcess.dll','/r:System.Web.Extensions.dll']); cs('fake',FAKE); cs('game1',GAME)
    if busy(): print('port 9977 is taken (Galaxy runs): not tried'); sys.exit(2)
    if 'service' in sys.argv: # as administrator; a made-up name, Galaxy's own is only looked at
        N='GpeTestStandIn1'; ex=W+'\\gpe_store.exe'; F=os.environ['ProgramFiles']+'\\Steam Nativefier\\'+N+'.exe'; go=lambda *a: subprocess.run([ex,'comet',*a],timeout=60).returncode; st=lambda *a: subprocess.run(['sc.exe',*a],capture_output=True,text=True).stdout
        try:
            want(go('on!',N)==0 and os.path.exists(F),'it is not registered'); st('start',N); time.sleep(2); q=st('query',N); want('RUNNING' in q,'it does not run: '+q); want('LocalService' in st('qc',N),'it has more rights than it needs'); want('WP' in st('sdshow',N).split(';;;WD')[0],'only administrators may use it')
            want(go('on!',N)==0,'a second time fails')
        finally: want(go('off!',N)==0,'it cannot be removed'); time.sleep(.5); want('1060' in st('query',N) and not os.path.exists(F),'something is left')
        want(go('on!','GalaxyCommunication')==5 and go('off!','GalaxyCommunication')==5,"Galaxy's own service is not left alone") if 'GalaxyCommunication' in st('qc','GalaxyCommunication') else print('no Galaxy here')
    elif 'real' in sys.argv:
        real=dict(l.split('=',1) for l in open(os.path.join(os.environ['LOCALAPPDATA'],'Steam Nativefier','comet.ini')).read().split('\n') if '=' in l); d=W+'\\data'; os.makedirs(d)
        n=play('exe=%s\nsignin=%s\ndata=%s\n'%(real['exe'],real['signin'],d)); want(heard()=='reached','the real comet does not listen: '+heard()); time.sleep(1); want(not busy(),'it is still there after the game'); want(not [x for x in os.listdir(W) if x.startswith('comet-')],'the sign-in is still on the disk'); print('real comet, %d s'%n)
    else:
        d=W+'\\data'; os.makedirs(d); v=W+'\\v.dat'; open(v,'wb').write(seal(json.dumps(dict(refresh='R1',access='A1',account='77',name='Jo "x')).encode())); ini='exe=%s\nsignin=%s\ndata=%s\n'%(W+'\\fake.exe',v,d)
        rd=lambda f: open(d+'\\'+f).read()
        play(ini); want(heard()=='reached','the game starts before comet listens'); a=json.loads(rd('auth'))['46899977096215655']; want((a['refresh_token'],a['access_token'],a['user_id'])==('R1','A1','77'),'the sign-in is wrong'); want('R1' not in rd('args') and 'A1' not in rd('args') and '--from-heroic' in rd('args') and '--quit' in rd('args'),'a key is on the command line: '+rd('args')); want(rd('args').split('|')[-1]=='Jo x','the name: '+rd('args')); want(not os.path.exists(rd('where')),'the sign-in stays on the disk'); time.sleep(.5); want(not busy(),'comet is left behind')
        toml=d+'\\comet\\redist\\.desktop-galaxy-peer-windows.toml'; os.remove(toml); os.makedirs(d+'\\slow'); play(ini); want(heard()=='reached' and os.path.getmtime(W+'\\game\\heard')>=os.path.getmtime(toml),'the game does not wait for what comet still fetches'); shutil.rmtree(d+'\\slow')
        play(ini,stop=True); time.sleep(1); want(not busy(),'Stop in Steam leaves comet running'); time.sleep(4)
        os.makedirs(W+'\\comet-old\\heroic'); play('exe=%s\nsignin=%s\ndata=%s\n'%(W+'\\fake.exe',W+'\\none.dat',d)); want(heard()=='nobody','comet runs without a sign-in'); want(not os.path.exists(W+'\\comet-old'),'what a crash left is not cleaned up')
        play(''); want(heard()=='nobody','the game does not start without comet: '+heard())
        with socket.socket() as k: k.bind(('127.0.0.1',9977)); k.listen(5); os.remove(d+'\\args'); play(ini); want(heard()=='reached' and not os.path.exists(d+'\\args'),'comet is started although Galaxy is there')
finally: time.sleep(.5); shutil.rmtree(W,ignore_errors=True)
print('bad:',len(bad),*bad,sep=' | '); sys.exit(bool(bad))
