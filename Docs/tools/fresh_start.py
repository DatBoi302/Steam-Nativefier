"""The plugin as somebody sees it who has just installed it, in the running Steam, without touching what is there.
   fresh_start.py on     an empty data folder and empty settings (kept in memory only); calls that change the library are noted, not made
   fresh_start.py off    back to the real ones
   fresh_start.py log    what it wanted to change, and the errors since
`on` stays until `off`: it holds a connection to Steam, so start it in the background. A Steam restart also ends it, except for the marker file."""
import json, os, shutil, subprocess, sys, time, urllib.request
from pathlib import Path
from websockets.sync.client import connect

ROOT = Path(__file__).resolve().parents[2]
DATA = Path(r'C:\Program Files (x86)\Steam\millennium\plugins\dev.hudock.gamepageenhancer')
MARK, FRESH = DATA / 'dev_data_folder', Path(r'D:\Code Projects\_Temp\gpe-fresh')
STOP = FRESH / 'stop'
LOCAL = Path(os.environ['LOCALAPPDATA']) / 'Steam Nativefier'
KEEP = Path(r'D:\Code Projects\_Temp\gpe-fresh-keep')  # the small files beside the data folder that name paths in it
GUARD = r"""(() => { if (globalThis.__gpeFresh || !/SharedJSContext/.test(document.title + location.href)) { if (globalThis.__gpeFresh) return 1; }
const mem = new Map([['gpe-auto-ach-lists', 'false']]), log = []; globalThis.__gpeFresh = { mem, log, errors: [] };
const P = Storage.prototype, { getItem, setItem, removeItem, key } = P, mine = (k) => /^gpe/i.test(String(k));
P.getItem = function (k) { return mine(k) ? (mem.get(k) ?? null) : getItem.call(this, k); };
P.setItem = function (k, v) { mine(k) ? mem.set(k, String(v)) : setItem.call(this, k, v); };
P.removeItem = function (k) { mine(k) ? mem.delete(k) : removeItem.call(this, k); };
const names = ['SetCustomArtworkForApp', 'ClearCustomArtworkForApp', 'SetCustomLogoPositionForApp', 'ClearCustomLogoPositionForApp', 'SetShortcutIcon', 'SetShortcutName', 'SetShortcutExe', 'SetShortcutStartDir', 'SetShortcutLaunchOptions', 'SetAppLaunchOptions', 'AddShortcut', 'RemoveShortcut'];
const guard = () => { const A = globalThis.SteamClient?.Apps; if (!A) return void setTimeout(guard, 20); for (const n of names) if (A[n] && !A[n].__gpe) { const f = async (...a) => { log.push(n + ' ' + a.slice(0, 2).map((x) => String(x).slice(0, 60)).join(' ')); return 0; }; f.__gpe = 1; try { A[n] = f; } catch {} if (A[n] !== f) log.push('NOT GUARDED ' + n); } };
guard();
addEventListener('error', (e) => __gpeFresh.errors.push(String(e.message).slice(0, 300))); addEventListener('unhandledrejection', (e) => __gpeFresh.errors.push('promise: ' + String(e.reason?.stack ?? e.reason).slice(0, 300)));
return 1; })()"""


class Steam:
    def __init__(self):
        self.ws, self.n = None, 0
    def call(self, method, **p):
        if not self.ws:
            t = next(t for t in json.load(urllib.request.urlopen('http://127.0.0.1:8080/json', timeout=5)) if 'SharedJSContext' in t['title'])
            self.ws = connect(t['webSocketDebuggerUrl'], max_size=100_000_000, ping_interval=None, legacy=True)
        self.n += 1
        self.ws.send(json.dumps({'id': self.n, 'method': method, 'params': p}))
        while True:
            m = json.loads(self.ws.recv(timeout=40))
            if m.get('id') == self.n:
                return m.get('result') or m
    def js(self, code):
        r = self.call('Runtime.evaluate', expression=code, awaitPromise=True, returnByValue=True)
        if 'exceptionDetails' in r:
            raise RuntimeError(str(r['exceptionDetails'])[:400])
        return r['result'].get('value')
    def restart(self):
        self.call('Runtime.evaluate', expression='setTimeout(()=>location.reload(),50);1')
        time.sleep(6)
        for _ in range(60):
            try:
                if self.js('performance.now()>4000&&!!globalThis.__gpeDiag&&!!globalThis.appStore') is True:
                    return
            except Exception:
                pass
            time.sleep(1)
        sys.exit('FAIL: Steam did not come back')


def reload_backend():
    r = subprocess.run([sys.executable, ROOT / 'Docs/tools/dev.py', 'live'], capture_output=True, text=True, encoding='utf8', env={**os.environ, 'PYTHONIOENCODING': 'utf-8'})
    print(r.stdout[-300:])
    return 'running in Steam' in r.stdout


def small():
    return [f for f in LOCAL.iterdir() if f.is_file() and f.suffix in ('.ini', '.txt', '.version', '.json')]


def on():
    if MARK.exists() or KEEP.exists():
        sys.exit('it is on already, or was not ended: fresh_start.py off')
    shutil.rmtree(FRESH, ignore_errors=True)
    FRESH.mkdir(parents=True)
    KEEP.mkdir()
    for f in small():
        shutil.copy2(f, KEEP / f.name)
    (FRESH / 'dev_fresh_ok').write_text('')
    s = Steam()
    try:
        s.js(GUARD)  # first of all: the real settings must never meet the empty folder
        s.js("__gpeFresh.mem.set('gpe-pt-import','{}');1")  # until the restart the real folder still answers: no import of play times into it
        if s.js('__gpeFresh.log.filter((l)=>/NOT GUARDED/.test(l)).join()'):
            sys.exit('FAIL: Steam does not let its calls be caught')
        s.call('Page.enable')
        s.call('Page.addScriptToEvaluateOnNewDocument', source=GUARD)
        MARK.write_text(FRESH.as_posix(), encoding='utf-8')
        if not reload_backend():
            sys.exit('FAIL: no build')
        s.restart()
        print('ON: first start running; files so far: ' + ', '.join(sorted(x.name for x in FRESH.iterdir())), flush=True)
        while not STOP.exists():
            time.sleep(1)
            s.js('1')
    finally:
        MARK.unlink(missing_ok=True)
        ok = reload_backend()  # the real folder again, while the page still has the empty settings and the guards
        try:
            s.ws and s.ws.close()  # lets go of the script for new pages
            s.ws = None
            s.restart()
        finally:
            for f in KEEP.iterdir():
                now = LOCAL / f.name
                if not now.exists() or now.read_bytes() != f.read_bytes():
                    print('put back: ' + f.name)
                    shutil.copy2(f, now)
            shutil.rmtree(KEEP)
        print('OFF: the real data again' if ok else 'FAIL: run dev.py live', flush=True)


def log():
    s = Steam()
    print(s.js('JSON.stringify(globalThis.__gpeFresh?{wanted:__gpeFresh.log,errors:__gpeFresh.errors,settings:[...__gpeFresh.mem.keys()]}:"not on",null,1)'))
    print('files:', *sorted(x.name for x in FRESH.iterdir()) if FRESH.exists() else ['none'])


if __name__ == '__main__':
    a = sys.argv[1] if len(sys.argv) > 1 else ''
    if a == 'on':
        on()
    elif a == 'off':
        if MARK.exists():
            MARK.unlink()
        STOP.parent.exists() and STOP.write_text('')
        print('ending')
    elif a == 'log':
        log()
    else:
        sys.exit(__doc__)
