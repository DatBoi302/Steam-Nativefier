"""The edit -> check -> live test -> ship loop of the plugin, as one command (safe to rerun).

  python Docs/tools/dev.py check                     types + Lua, side by side; changes nothing
  python Docs/tools/dev.py live [id-prefix ...]      check, build (Millennium reloads the plugin), wait for it, run those diagnostics checks
  python Docs/tools/dev.py diag  id-prefix ...       only the diagnostics checks, on what is running now
  python Docs/tools/dev.py ship -m "message" FILE... line endings, privacy scan, then commit exactly these files and push master
        --dry  stops before the commit

Words that may never be published are read from .git/info/ship-scan.txt (one regular expression a line): that file cannot be committed, so the
list itself stays private. Without it `ship` refuses to run.
"""
import json, os, re, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PLUGIN = ROOT / 'plugins' / 'game-page-enhancer'
KIT = Path.home() / '.claude' / 'skills' / 'millennium-plugin-dev' / 'scripts'
CSS_SRC = 'Docs/tools/settings-window/source-v6.css'
CSS_OUT = 'plugins/game-page-enhancer/frontend/settingsWindowCss.ts'
CRLF = {'.ts', '.tsx', '.lua', '.mjs', '.cs'}
# local only: owner's notes, research, logs, anything with names or art from a real library
PRIVATE = re.compile(r'^(\.agents|\.archive|\.codegraph|Docs/(?!tools/|Images/readme/)|SteamDev\.lnk|Docs/tools/backend-tests/(fakesteam|t_survey))')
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


def lua():
    code, out = run([sys.executable, KIT / 'lua_check.py', 'backend'], PLUGIN)
    bad = [l for l in out.splitlines() if l.strip() and not l.startswith('OK') and '[notice]' not in l]
    return 'lua', code == 0, '\n'.join(bad)[-2500:] if code else ''


def css():
    """The generated stylesheet: made again when its source changed, else back to what is committed (a build touches it)."""
    if git('status', '--porcelain', '--', CSS_SRC).strip():
        code, out = run([sys.executable, ROOT / 'Docs/tools/settings-window/css_to_plugin.py'])
        if code:
            sys.exit('css_to_plugin failed:\n' + out[-1500:])
    else:
        git('checkout', '-q', '--', CSS_OUT)


def check():
    with ThreadPoolExecutor() as pool:
        results = [f.result() for f in [pool.submit(types), pool.submit(lua)]]
    for name, ok, out in results:
        print(f'{"ok  " if ok else "FAIL"} {name}' + ('' if ok else '\n' + out))
    if not all(r[1] for r in results):
        sys.exit(1)


def cdp(expr, timeout=25):
    code, out = run([sys.executable, KIT / 'cdp.py'], stdin=expr, env={**os.environ, 'CDP_TIMEOUT': str(timeout)}, timeout=timeout + 15)
    return out.strip()


def diag(prefixes):
    failed = False
    for p in prefixes:
        out = cdp('(async()=>Object.entries(await __gpeDiag.only(%s)).map(([i,x])=>[i,x.status,String(x.detail||"").slice(0,240)]))()' % json.dumps(p), 100)  # ui.fit walks every settings page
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
    if failed:
        sys.exit(1)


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
    time.sleep(6)  # stores and menus load after the module itself
    print('ok   build, running in Steam')
    diag(prefixes)


def ship(args):
    dry = '--dry' in args
    args = [a for a in args if a != '--dry']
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
    env = {k: v for k, v in os.environ.items() if k not in ('GITHUB_TOKEN', 'GH_TOKEN')}
    code, out = run(['git', 'push', '-q', 'origin', 'master'], env=env)
    print('FAIL push:\n' + out if code else 'ok   pushed ' + git('log', '--oneline', '-1').strip())
    sys.exit(code)


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    what, rest = (sys.argv[1] if len(sys.argv) > 1 else ''), sys.argv[2:]
    todo = {'check': lambda: check(), 'live': lambda: live(rest), 'diag': lambda: diag(rest), 'ship': lambda: ship(rest)}.get(what)
    if not todo:
        sys.exit(__doc__)
    todo()
