"""The edit -> check -> live test -> ship loop of the plugin, as one command (safe to rerun).

  python Docs/tools/dev.py check                     types + Lua, side by side; changes nothing
  python Docs/tools/dev.py live [id-prefix ...]      check, build (Millennium reloads the plugin), wait for it, run those diagnostics checks
  python Docs/tools/dev.py diag  id-prefix ...       only the diagnostics checks, on what is running now
  python Docs/tools/dev.py pcs                       the checks that read facts about the PC, on the made-up PCs of diag-pcs.json: right verdict, no false alarm
  python Docs/tools/dev.py run [full]                a whole diagnostics run without the checks that open real windows, then its verdict
  python Docs/tools/dev.py go [full]                 the end of a piece of work in one go: check, build, wait until Steam is quiet, whole run
  python Docs/tools/dev.py redo [id-prefix ...]      after repairing what a run found: check, build, then only what failed or warned in it (and what you name)
  python Docs/tools/dev.py screen                    only those (Windows file dialogs): they take the keyboard for a moment, so last, and say so first
  python Docs/tools/dev.py ship -m "message" FILE... line endings, privacy scan, then commit exactly these files and push master
        --dry  stops before the commit

While working: `live` with the checks of the part you touched. One `go` at the end, `redo` for what it found; a second whole run only when the repair
reaches further than those checks. Nothing here needs a `sleep` after a build: it waits until Steam really is quiet.

live, diag, run and screen also say whether Steam took the keyboard away meanwhile, and which check did it (Docs/tools/focus.py).

Words that may never be published are read from .git/info/ship-scan.txt (one regular expression a line): that file cannot be committed, so the
list itself stays private. Without it `ship` refuses to run.
"""
import json, os, re, subprocess, sys, tempfile, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from focus import Watch
import uicheck

ROOT = Path(__file__).resolve().parents[2]
PLUGIN = ROOT / 'plugins' / 'game-page-enhancer'
KIT = Path.home() / '.claude' / 'skills' / 'millennium-plugin-dev' / 'scripts'
CSS_SRC = ['Docs/tools/settings-window/' + f for f in ('source-v6.css', 'extra.css', 'css_to_plugin.py')]
CSS_OUT = 'plugins/game-page-enhancer/frontend/settingsWindowCss.ts'
CRLF = {'.ts', '.tsx', '.lua', '.mjs', '.cs'}
# local only: owner's notes, research, logs, anything with names or art from a real library
PRIVATE = re.compile(r'^(\.agents|\.archive|\.codegraph|Docs/(?!tools/|Images/readme/)|SteamDev\.lnk|Docs/tools/backend-tests/(fakesteam|t_survey))')
LAST = Path(tempfile.gettempdir()) / 'gpe-last-run.txt'  # what failed or warned in the newest whole run
AUTHOR = ['-c', 'user.name=DatBoi302', '-c', 'user.email=DatBoi302@users.noreply.github.com']
TRAILER = 'Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>'


def run(cmd, cwd=ROOT, stdin=None, env=None, timeout=300):
    p = subprocess.run([str(c) for c in cmd], cwd=cwd, input=stdin, env=env, timeout=timeout, capture_output=True, text=True, encoding='utf-8', errors='replace')
    return p.returncode, (p.stdout or '') + (p.stderr or '')


def git(*args):
    code, out = run(['git', *args])
    if code:
        sys.exit(f'git {args[0]} failed:\n{out[-1500:]}')
    return out


def types():
    run(['bun', 'run', 'prepare'], PLUGIN)  # the types of the backend calls come from the Lua files
    code, out = run(['node', 'node_modules/typescript/bin/tsc', '--noEmit', '--noUnusedLocals', '-p', '.'], PLUGIN)
    return 'types', code == 0, out.strip()[-2500:]


LUA_TOKEN = re.compile(rb'--\[(=*)\[.*?\]\1\]|--[^\n]*|\[(=*)\[.*?\]\2\]|"(?:\\.|[^"\\\n])*"|\'(?:\\.|[^\'\\\n])*\'', re.S)


def lua():
    code, out = run([sys.executable, KIT / 'lua_check.py', 'backend'], PLUGIN)
    bad = [l for l in out.splitlines() if l.strip() and not l.startswith('OK') and '[notice]' not in l] if code else []
    # `starlight pack --release` breaks letters outside ASCII inside a Lua text (0.4.1-0.5.1: "Pokemon" with an accent matched nothing, only
    # in the released file): they are written as byte codes ("\\195\\169"), in C# inside Lua as \\u00e9
    for f in sorted((PLUGIN / 'backend').rglob('*.lua')):
        src = f.read_bytes()
        for m in LUA_TOKEN.finditer(src):
            if not m.group(0).startswith(b'--') and re.search(rb'[\x80-\xff]', m.group(0)):
                bad.append(f'{f.name}:{src.count(10, 0, m.start()) + 1}: a letter outside ASCII in a text (the release build breaks it): write its byte codes')
    return 'lua', not bad and code == 0, '\n'.join(bad)[-2500:]


def css():
    """The generated stylesheet: made again when a source or the generator changed, else back to what is committed (a build touches it)."""
    if git('status', '--porcelain', '--', *CSS_SRC).strip():
        code, out = run([sys.executable, ROOT / 'Docs/tools/settings-window/css_to_plugin.py'])
        if code:
            sys.exit('css_to_plugin failed:\n' + out[-1500:])
    else:
        git('checkout', '-q', '--', CSS_OUT)


def hooks(files=None):
    """A React hook after an early return crashes the component as soon as that return stops (or starts) being taken. The type check does not see it."""
    call = re.compile(r'^\t(?:const .*?=\s*|return\s+)?(?:React\.)?use[A-Z]\w*(?:<[^(]*>)?\(')
    bad = []
    for name, text in files or [(p.relative_to(PLUGIN).as_posix(), p.read_text(encoding='utf-8')) for p in (PLUGIN / 'frontend').rglob('*.tsx')]:
        left = None
        for n, line in enumerate(text.splitlines(), 1):
            if re.match(r'^(export )?(default )?(async )?(function|const|class) ', line):
                left = None
            elif re.match(r'^\t(if \(.*\)\s*(\{\s*)?return\b|return\b)', line) and not call.match(line):
                left = left or n
            elif left and call.match(line):
                bad.append(f'{name}:{n}: hook after the return in line {left}: {line.strip()[:90]}')
    return 'hooks', not bad, '\n'.join(bad)


def check():
    with ThreadPoolExecutor() as pool:
        results = [f.result() for f in [pool.submit(types), pool.submit(lua), pool.submit(hooks), pool.submit(uicheck.gate)]]
    for name, ok, out in results:
        print(f'{"ok  " if ok else "FAIL"} {name}' + ('' if ok else '\n' + out))
    if not all(r[1] for r in results):
        sys.exit(1)


def cdp(expr, timeout=25):
    code, out = run([sys.executable, KIT / 'cdp.py'], stdin=expr, env={**os.environ, 'CDP_TIMEOUT': str(timeout)}, timeout=timeout + 15)
    return out.strip()


def diag(prefixes):
    failed = False
    spans = []
    watch = Watch().__enter__()
    for p in prefixes:
        t0 = time.time()
        out = cdp('(async()=>Object.entries(await __gpeDiag.only(%s)).map(([i,x])=>[i,x.status,String(x.detail||"").slice(0,240)]))()' % json.dumps(p), 100)  # ui.fit walks every settings page
        spans.append((p, t0, time.time()))
        try:
            rows = json.loads(out)
        except ValueError:
            rows = None
        if not rows:
            print(f'FAIL {p}: no check answered: {out[:300]}')
            failed = True
            continue
        for i, s, d in rows:
            print(f'{s} {i}: {d}')
            failed |= str(s).upper().startswith('F')
    watch.__exit__()
    if prefixes:
        watch.report(spans)
    if failed:
        sys.exit(1)


def pcs():
    """Every check that reads facts about the PC, on PCs that are not this one. What a PC's `expect` does not name may not warn or fail."""
    ids = 'env.versions env.lang env.plugins env.conflicts env.theme env.install env.millennium env.flags env.paths env.drives env.admin env.av env.blocks env.tools net.proxy cache.stores cache.sizes art.grid art.heavy perf.startup store.helper'.split()
    failed = False
    for name, pc in json.loads((ROOT / 'Docs/tools/diag-pcs.json').read_text(encoding='utf-8')).items():
        out = cdp('(async()=>{const o={};for(const i of %s)Object.assign(o,await __gpeDiag.only(i,%s));return Object.entries(o).map(([i,x])=>[i,x.status,String(x.detail||"").slice(0,140)])})()' % (json.dumps(ids), json.dumps({'env': pc['env']})), 40)
        try:
            rows = json.loads(out)
        except ValueError:
            sys.exit(f'FAIL {name}: {out[:300]}')
        want = pc['expect']
        bad = [f'{i} is {s}, not {want.get(i, "quiet")}: {d}' for i, s, d in rows if (s != want[i] if i in want else s in 'WF')]
        bad += [f'{i} was not run' for i in want if i not in [r[0] for r in rows]]
        print(('FAIL ' if bad else 'ok   ') + f'{name} ({len(rows)} checks)' + ''.join('\n       ' + b for b in bad))
        failed |= bool(bad)
    if failed:
        sys.exit(1)


def quiet(most=45):
    """Waits until Steam's window answers without hiccups for two seconds: after a build it reloads everything, and a check made then blames us for it."""
    t0 = time.time()
    while time.time() - t0 < most:
        lag = cdp('(async()=>{let w=0,l=performance.now();const e=l+2000;while(l<e){await new Promise(r=>setTimeout(r,50));const n=performance.now();w=Math.max(w,n-l-50);l=n}return Math.round(w)})()')
        if lag.isdigit() and int(lag) < 60:
            break
    else:
        print(f'note: Steam was still busy after {most} s')
    print(f'ok   Steam is quiet ({time.time() - t0:.0f} s)')


def whole(full, screen=False):
    quiet()
    with Watch() as watch:
        r = whole_run(full, screen)
    print(f'{r["took"]:.0f} s; slowest: ' + ', '.join(r['slow']) + f'\n{r.get("refused") or r.get("error") or r.get("zip")}\n{r["s"]}')
    if not screen and r['at']:
        LAST.write_text('\n'.join(m[1] for m in re.finditer(r'^\| [FW] \| (\S+) \|', r['s'], re.M)), encoding='utf-8')
    watch.report([(i, at / 1000, (at + ms) / 1000) for i, at, ms in r['at'] if at])
    if not re.search(r'VERDICT: 0 FAIL', r['s']):
        sys.exit(1)  # so that `run && ship` never ships a failure


def whole_run(full, screen):
    cdp('globalThis.__gpeWhole=null;__gpeDiag.run(%s,%s).then(r=>globalThis.__gpeWhole=r,e=>globalThis.__gpeWhole={error:String(e)});1' % ('true' if full else 'false', 'true' if screen else 'false'))
    t0 = time.time()
    while time.time() - t0 < 560:
        time.sleep(4)
        out = cdp('globalThis.__gpeWhole&&{refused:__gpeWhole.refused,error:__gpeWhole.error,zip:__gpeWhole.zip&&__gpeWhole.zip.path,s:(__gpeWhole.summaryText||"").slice(0,6000),slow:(__gpeWhole.out||[]).slice().sort((a,b)=>b.ms-a.ms).slice(0,8).map(x=>x.id+" "+x.ms)}')
        if out and out != 'null':
            r = json.loads(out)
            at = '|'.join(json.loads(cdp('(__gpeWhole.out||[]).slice(%d,%d).map(x=>[x.id,x.at,x.ms].join(" ")).join("|")' % (k, k + 100)) or '""') for k in range(0, 1000, 100))  # cdp.py prints 8000 characters at most
            r['at'] = [(i, int(a), int(m)) for i, a, m in (x.split(' ') for x in at.split('|') if x.count(' ') == 2 and 'undefined' not in x)]
            return {**r, 'took': time.time() - t0}
    sys.exit('FAIL: the run did not end')


def live(prefixes):
    check()
    css()
    cdp('globalThis.__gpeDevOld = globalThis.__gpeDiag; 1')
    code, out = run(['bun', 'run', 'build'], PLUGIN)
    css()
    if code or re.search(r'(?i)\berror\b', out):
        sys.exit('FAIL build\n' + out[-2500:])
    for _ in range(40):  # the new copy brings its own __gpeDiag
        if cdp('!!globalThis.__gpeDiag && globalThis.__gpeDiag !== globalThis.__gpeDevOld') == 'true':
            break
        time.sleep(1)
    else:
        sys.exit('FAIL: built, but the plugin did not come back in Steam (is Steam running in dev mode?)')
    time.sleep(3)  # stores and menus load after the module itself
    print('ok   build, running in Steam')
    if prefixes:
        quiet()
        diag(prefixes)


def party():
    """The hidden Steam anniversary, on any day: only in the running Steam, gone with the next reload, nothing of it is in a menu."""
    print(cdp('__gpePeek.on=true;__gpeSettings.close();setTimeout(()=>__gpeSettings.open("home.home"),500);"the anniversary is on until Steam reloads the plugin"'))


def redo(more):
    if not LAST.exists():
        sys.exit('no whole run to repair: use go')
    ids = [i for i in LAST.read_text(encoding='utf-8').split() if i not in more] + more
    if not ids:
        return print('the last whole run had nothing to repair')
    live(ids)


def go(full):
    live([])
    whole(full)


def ship(args):
    dry = '--dry' in args
    local = '--local' in args
    args = [a for a in args if a not in ('--dry', '--local')]
    if '-m' not in args:
        sys.exit('ship needs -m "message"')
    at = args.index('-m')
    message, files = args[at + 1], args[:at] + args[at + 2:]
    files = [Path(os.path.relpath(Path(f).resolve(), ROOT)).as_posix() for f in files]
    words = ROOT / '.git/info/ship-scan.txt'
    if not files or not words.exists():
        sys.exit('ship needs the files by name, and .git/info/ship-scan.txt')
    private = [f for f in files if PRIVATE.match(f)]
    if private:
        sys.exit('local only, not for the repository: ' + ', '.join(private))
    if git('diff', '--cached', '--name-only').strip():
        sys.exit('something is staged already: look at it first')
    if git('branch', '--show-current').strip() != 'master':
        sys.exit('not on master')
    for f in files:
        p = ROOT / f
        if p.is_file() and (p.suffix in CRLF or p.name == 'README.md') and '/vendor/' not in f:
            raw = p.read_bytes()
            fixed = raw.replace(b'\r\n', b'\n').replace(b'\n', b'\r\n')
            if fixed != raw:
                p.write_bytes(fixed)
    git('add', '--', *files)
    try:
        # everything that is about to be public: these files and any commit not pushed yet
        added = [l for l in (git('diff', '--cached', '-U0') + git('log', '-p', '-U0', 'origin/master..HEAD')).splitlines() if l.startswith('+')]
        bad = re.compile('|'.join(w for w in words.read_text(encoding='utf-8').split('\n') if w.strip()), re.I)
        hits = [l[:160] for l in added + ['+' + message] if bad.search(l)]
        print(git('diff', '--cached', '--stat').strip())
        if hits:
            sys.exit('FAIL privacy scan:\n' + '\n'.join(hits[:15]))
        print(f'ok   privacy scan ({len(added)} added lines)')
        if dry:
            return
        git(*AUTHOR, 'commit', '-q', '-m', f'{message}\n\n{TRAILER}')
    finally:
        git('reset', '-q')  # after a commit this changes nothing; otherwise the index is as it was
    if local:
        print('ok   committed, not pushed: ' + git('log', '--oneline', '-1').strip())
        return
    env = {k: v for k, v in os.environ.items() if k not in ('GITHUB_TOKEN', 'GH_TOKEN')}
    code, out = run(['git', 'push', '-q', 'origin', 'master'], env=env)
    print('FAIL push:\n' + out if code else 'ok   pushed ' + git('log', '--oneline', '-1').strip())
    sys.exit(code)


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    what, rest = (sys.argv[1] if len(sys.argv) > 1 else ''), sys.argv[2:]
    todo = {'check': lambda: check(), 'party': party, 'live': lambda: live(rest), 'diag': lambda: diag(rest), 'pcs': lambda: pcs(), 'run': lambda: whole('full' in rest), 'go': lambda: go('full' in rest), 'redo': lambda: redo(rest), 'screen': lambda: whole(True, True), 'ship': lambda: ship(rest)}.get(what)
    if not todo:
        sys.exit(__doc__)
    todo()
