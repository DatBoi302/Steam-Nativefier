"""Unlock files: the made-up ones, then every real one on this PC (read only; prints counts, no names).  uv run -q --no-project --with lupa python Docs/tools/backend-tests/t_achfiles.py"""
import glob, os, collections
from harness import lua, G
A = lua.eval('require')('achfiles'); A = A[0] if isinstance(A, tuple) else A
bad, n = A.probe(False)
print('made-up:', n, 'kinds', [bad[i] for i in range(1, len(bad) + 1)] or 'all right')
assert len(bad) == 0 and len(A.probe(True)[0]) > 0
u = os.environ
got = collections.defaultdict(list)
for kind, pat in {'CODEX/RUNE': r'C:\Users\Public\Documents\Steam\*\*\achievements.ini', 'OnlineFix': r'C:\Users\Public\Documents\OnlineFix\*\Stats\Achievements.ini',
                  'SKIDROW': u['USERPROFILE'] + r'\Documents\SKIDROW\*\SteamEmu\UserStats\achiev.ini', '3DM': r'C:\ProgramData\Steam\*\*\stats\achievements.ini',
                  'JSON': u['APPDATA'] + r'\GSE Saves\*\achievements.json'}.items():
    for p in glob.glob(pat):
        r = A.parse(open(p, encoding='utf8', errors='replace').read(), os.path.basename(p))
        got[kind].append((sum(v is not False for v in dict(r.state).values()), r.count) if r else None)
for k, v in got.items():
    print(k, len(v), 'files,', sum(x is None for x in v), 'empty,', sum(x[0] for x in v if x), 'unlocked of', sum(x[1] for x in v if x), v if len(v) < 6 else '')
