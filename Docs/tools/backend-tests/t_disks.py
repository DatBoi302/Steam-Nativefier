"""Which folders are offered and which are measured: folder_roots / on_disk of importer.lua with made-up shortcuts.
uv run --no-project --with lupa python Docs/tools/backend-tests/t_disks.py"""
import os, re
from lupa import LuaRuntime
here = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(here, '../../../plugins/game-page-enhancer/backend/importer.lua'), encoding='utf-8').read().replace('\r\n', '\n')
code = src[src.index('local function unq('):src.index("--- The user's shortcuts as")] + src[src.index('--- Does the program a shortcut starts'):src.index('\nend', src.index('function M.on_disk(')) + 4]
def world(code=code):
    L = LuaRuntime(unpack_returned_tuples=True)
    L.execute('M = {}; paths = { is_system_dir = function(p) return p:lower():find("^c:\\\\windows") ~= nil end }; real_case = function(p) return p end; file_exists = function() return true end')
    L.execute(code)
    L.execute('''
    function sc(rows) local out = {} for i, r in ipairs(rows) do local e = r[1]:lower() out[i] = { appid = i, exe = e, exe_as = r[1], dir = r[2] and r[2]:lower() or "", gone = r[3] } end return out end
    there = function(s) return not s.gone end
    ''')
    return L
ROWS = '''{ {"D:/Games/A/a.exe", "D:/Games/A"}, {"D:/Games/B/bin/x64/b.exe", "D:/Games/B/bin/x64"}, {"D:/Games/C/c.exe"}, {"D:/Games/C/tool.exe", "D:/Games/C"},
  {"D:/Games/Itch.io/One/o.exe", "D:/Games/Itch.io/One"}, {"D:/Games/loose.exe", "D:/Games"}, {"C:/Windows/System32/conhost.exe", "C:/Windows/System32"},
  {"D:/Steam/steamapps/common/S/s.exe", "D:/Steam/steamapps/common/S"}, {"D:/Games/Steam/steamapps/common/T/t.exe", "D:/Games/Steam/steamapps/common/T"}, {"E:/Solo/Game/g.exe", "E:/Solo/Game"},
  {"F:/Games/X/x.exe", "F:/Games/X", true}, {"F:/Games/Y/y.exe", "F:/Games/Y", true}, {"F:/Games/Z/z.exe", "F:/Games/Z", true}, {"C:/Program Files/Launcher/l.exe", "C:/Program Files/Launcher"} }'''
def run(code=code):
    bad = []
    L = world(code)
    roots = [(r.path, r.games) for r in L.eval(f'M.folder_roots("", sc({ROWS}), there)').values()]
    if roots != [('d:\\games', 4)]: bad.append(f'offered {roots}')
    got = sorted((g.appid, g.folder) for g in L.eval(f'M.on_disk("", {{ ["14"] = "D:/Games/Epic Games/Limbo" }}, sc({ROWS}), there)').values())
    want = sorted([('1', 'd:\\games\\a'), ('2', 'd:\\games\\b'), ('3', 'd:\\games\\c'), ('5', 'd:\\games\\itch.io\\one'), ('10', 'e:\\solo\\game'), ('14', 'd:\\games\\epic games\\limbo')])
    if got != want: bad.append(f'measured {got}')
    return bad
bad = run()
# each rule taken out: the test has to notice
weak = {'gone drives': (r' and is_alive\(s\) then', ' then'), 'dead games measured': (r'or is_alive\(s\) and top\(', 'or top('), 'whole library measured': (r'and not is_top\[p\]', ''), 'store folder': (r'STORES\[first\] and rest:match', 'false and rest:match'), 'steamapps': (r'if at:find\("/steamapps", 1, true\) then', 'if false then'), 'windows': (r'and not paths\.is_system_dir\(\(p:gsub\("/", "\\\\"\)\)\)', ''), 'twice': (r' and not ids\[p\] then', ' then')}
for k, (a, b) in weak.items():
    c, n = re.subn(a, lambda m: b, code)
    if n != 1 or not run(c): bad.append(f'without "{k}" nothing fails ({n})')
print('bad:', bad or 0); raise SystemExit(bool(bad))
