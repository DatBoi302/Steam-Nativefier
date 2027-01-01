"""The store launcher waits for the game and not for a crash reporter it left behind. Stand-in programs in a temporary folder; nothing is installed."""
import os, re, shutil, subprocess, tempfile, time
from concurrent.futures import ThreadPoolExecutor
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', 'plugins', 'game-page-enhancer', 'backend'))
part = lambda n, rx: re.search(rx + r' = \[==\[\n?(.*?)\]==\]', open(os.path.join(ROOT, n), encoding='utf-8').read().replace('\r\n', '\n'), re.S).group(1)
src = part('importer.lua', 'LAUNCH_SOURCE')
head = 'static int Main(string[] args)\n\t{'
assert src.count(head) == 1
src = src.replace(head, head + '\n\t\tif (args.Length == 2 && args[0] == "wait") return Wait(args[1], 1);') + part('xbox_layer.lua', r'M\.source')
csc = os.path.join(os.environ['WINDIR'], r'Microsoft.NET\Framework64\v4.0.30319\csc.exe')
d = tempfile.mkdtemp()
kids = []


def build(name, text, *more):
    f, out = os.path.join(d, name + '.cs'), os.path.join(d, name + '.exe')
    open(f, 'w', encoding='utf-8').write(text)
    r = subprocess.run([csc, '/nologo', '/target:winexe', *more, '/out:' + out, f], capture_output=True, text=True)
    assert os.path.exists(out), r.stdout[:800]
    return out


def case(helper):
    g = tempfile.mkdtemp(dir=d) + os.sep
    shutil.copy(idle, g + 'game.exe')
    shutil.copy(idle, g + helper)
    w = subprocess.Popen([tool, 'wait', g])
    t = time.time()
    kids.extend([w, subprocess.Popen([g + helper, '16000']), subprocess.Popen([g + 'game.exe', '4000'])])
    assert w.wait(40) == 0
    return round(time.time() - t, 1)


try:
    tool = build('tool', src, *['/r:System.%s.dll' % x for x in ('Management', 'Security', 'ServiceProcess', 'Web.Extensions')])
    idle = build('idle', 'class P { static void Main(string[] a) { System.Threading.Thread.Sleep(int.Parse(a[0])); } }')
    with ThreadPoolExecutor() as ex:
        a, b = ex.map(case, ('UnityCrashHandler64.exe', 'server.exe'))
    assert 7 < a < 14, a  # the game's 4 s and the 5 s of grace, while the crash reporter still runs
    assert b > 18, b  # any other program of the game counts
    print('ok', a, b)
finally:
    for k in kids:
        if k.poll() is None:
            k.kill()
    time.sleep(0.5)
    shutil.rmtree(d, ignore_errors=True)
