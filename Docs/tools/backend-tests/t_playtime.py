"""Play time: Steam's own count, a typed number, and a game the other plugin knows under two names. Made-up files only.
uv run -q --no-project --with lupa python Docs/tools/backend-tests/t_playtime.py"""
import json, os, re, shutil, sys, tempfile
from lupa import LuaRuntime
here = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(here, '../../../plugins/game-page-enhancer/backend/playtime.lua'), encoding='utf-8').read()
d = tempfile.mkdtemp().replace('\\', '/')
os.makedirs(d + '/millennium/plugins/non-steam-playtimes'); os.makedirs(d + '/userdata/7/config')
json.dump({'Old': [{'started_at': 0, 'ended_at': 6000}], 'New': [{'started_at': 0, 'ended_at': 600}]}, open(d + '/millennium/plugins/non-steam-playtimes/sessions.json', 'w'))
# shortcut 4294967290 = -6, 4294967291 = -5
open(d + '/userdata/7/config/localconfig.vdf', 'w').write('"apps"\n{\n"620"\n{\n"playTime" "999"\n}\n"-6"\n{\n"Playtime2wks" "8"\n"playTime"  "500"\n}\n"-5"\n{\n"playTime" "70"\n}\n}\n')
L = LuaRuntime(unpack_returned_tuples=True)
g = L.globals()
def lua(x):
    return L.table_from({k: lua(v) for k, v in x.items()}) if isinstance(x, dict) else L.table_from([lua(v) for v in x]) if isinstance(x, list) else x
def py(t):
    if not hasattr(t, 'items'): return t
    k = list(t.keys()); return [py(t[i]) for i in k] if k and all(isinstance(i, int) for i in k) else {i: py(t[i]) for i in k}
g.dec = lambda s: lua(json.loads(s)); g.enc = lambda t: json.dumps(py(t)); g.D = d
L.execute("""package.preload.json = function() return { decode = dec, encode = enc } end
package.preload.logger = function() return { error = function() end } end
package.preload.millennium = function() return { steam_path = function() return D end } end
package.preload.paths = function() return { DATA = D } end
package.preload.fs = function() return { rename = function(a, b) os.remove(b) return os.rename(a, b) end } end
function detect_steamid3() return '{"id":"7"}' end""")
try:
    m = L.execute(src); m = m[0] if isinstance(m, tuple) else m
    f = lambda i: (lambda r: r and (r.f, r.w))(m.summary()[i])
    assert f('4294967290') == (500, 8) and f('620') is None, f('4294967290')
    assert m['import']('4294967290', lua(['Old', 'New'])) == 110 and m['import']('4294967290', lua(['New', 'Old'])) == 110
    assert f('4294967290') == (500, 8)                     # Steam saw more
    m.set('4294967290', 20); assert f('4294967290') == (20, 0)  # typed by hand: stays
    m.raise_ = None
    m.set('4294967291', 90); assert f('4294967291') == (90, 0)
    print('ok')
finally:
    shutil.rmtree(d)
