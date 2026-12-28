"""The launch fix never loses sight of a save: launch_fix_apply / _undo of rpc_functions.lua with made-up folders.
uv run --no-project --with lupa python Docs/tools/backend-tests/t_launchfix.py"""
import os, re
from lupa import LuaRuntime
here = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(here, '../../../plugins/game-page-enhancer/backend/rpc_functions.lua'), encoding='utf-8').read().replace('\r\n', '\n')
code = src[src.index('function launch_fix_apply('):src.index('--- Every shortcut started through the launcher')]
def world(code=code):
    L = LuaRuntime(unpack_returned_tuples=True)
    L.execute("""
    log, wrapped, fails, there = {}, {}, false, {}
    json = { encode = function(t) return t end }
    logger = { error = function() end }
    package.loaded.fs = { exists = function(p) return there[p] == true end }
    launcher = { wrap = function(exe, id) wrapped["d:/g"] = id; log[#log+1] = "wrap"; return { ok = true, launcher = "L" } end,
      unwrap = function(d) wrapped[d] = nil; log[#log+1] = "unwrap" end, is_wrapped = function(d) return wrapped[d] ~= nil end,
      copy_tree = function(a, b, newer, since) log[#log+1] = a .. ">" .. b .. (newer and " newer" or "") .. (since and " since" or ""); if fails then return false end; there[b] = true; return true end }
    achievements = { save_dirs = function(_, id, key) return { from = "s" .. key, to = "s" .. string.format("%d", id) } end }
    launch_fix = { data = {}, get = function(s, k) return s.data[k] end, set = function(s, k, v) s.data[k] = v end, delete = function(s, k) s.data[k] = nil end }
    """)
    L.execute(code)
    return L
def steps(L): r = list(L.eval('log').values()); L.execute('log = {}'); return r
def run(code=code):
    bad = []
    def want(name, ok):
        if not ok: bad.append(name)
    L = world(code); g = L.globals(); g.there['s7'] = True
    r = g.launch_fix_apply(10, 7, 'D:/g/a.exe', 'D:/g'); s = steps(L); want('saves first, then the launcher', r.ok and s == ['s7>s10', 'wrap'])
    r = g.launch_fix_apply(20, 7, 'D:/g/a.exe', 'D:/g'); s = steps(L); want('a corrected match takes along what was played since', r.ok and s == ['s10>s20 since', 's7>s20', 'wrap'])
    L.execute('wrapped["D:/g"] = 20')
    want('a second entry with another AppID is refused', not g.launch_fix_apply(30, 8, 'D:/g/a.exe', 'D:/g').ok and steps(L) == [])
    L.execute('fails = true'); r = g.launch_fix_undo(7); want('not undone when the saves cannot go back', not r.ok and 'unwrap' not in steps(L) and g.launch_fix.data['7'] is not None)
    L.execute('fails = false'); r = g.launch_fix_undo(7); want('undone', r.ok and steps(L) == ['s20>s7 newer', 'unwrap'] and g.launch_fix.data['7'] is None)
    L = world(code); g = L.globals(); g.there['s7'] = True; L.execute('fails = true')
    want('no launcher when the saves cannot be copied', not g.launch_fix_apply(10, 7, 'D:/g/a.exe', 'D:/g').ok and 'wrap' not in steps(L))
    return bad
bad = run()
# each protection taken out: the test has to notice
weak = {'copied': (r'if not fine or not copied then', 'if false then'), 'moved': (r'if not moved then', 'if false then'), 'other entry': (r'and launcher\.is_wrapped\(e\.dir\) then', 'and false then'), 'before': (r'before\.to ~= dirs\.to and', 'false and')}
for k, (a, b) in weak.items():
    c, n = re.subn(a, b, code)
    if n != 1 or not run(c): bad.append(f'without "{k}" nothing fails ({n})')
print('bad:', bad or 0); raise SystemExit(bool(bad))
