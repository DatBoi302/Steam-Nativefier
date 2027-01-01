"""Offline harness: runs the plugin's Lua backend modules under lupa with stub platform modules (fs, http, logger, millennium)."""
import os, sys, json, time, urllib.request, shutil
from lupa import LuaRuntime

BACKEND = r"D:/Code Projects/Steam Plugins/Game Page Enhancer/plugins/game-page-enhancer/backend"
SP = os.path.dirname(os.path.abspath(__file__))
FAKE_STEAM = os.path.join(SP, 'fakesteam')
os.makedirs(os.path.join(FAKE_STEAM, 'millennium', 'plugins', 'dev.hudock.gamepageenhancer'), exist_ok=True)

lua = LuaRuntime(unpack_returned_tuples=True, register_eval=False)
G = lua.globals()


def to_lua_list(items):
    t = lua.table()
    for i, x in enumerate(items, 1):
        t[i] = x
    return t


class FS:
    def exists(self, p):
        return os.path.exists(p)

    def is_directory(self, p):
        return os.path.isdir(p)

    def last_write_time(self, p):
        return int(os.path.getmtime(p))

    def create_directories(self, p):
        os.makedirs(p, exist_ok=True)
        return True

    def list(self, d):
        out = []
        for n in os.listdir(d):
            full = os.path.join(d, n)
            e = lua.table()
            e['name'] = n
            e['is_directory'] = os.path.isdir(full)
            e['is_file'] = os.path.isfile(full)
            e['size'] = os.path.getsize(full) if os.path.isfile(full) else 0
            e['path'] = full
            out.append(e)
        return to_lua_list(out)

    def remove(self, p):
        os.remove(p)
        return True

    def rename(self, a, b):
        os.replace(a, b)
        return True


fs = FS()
fs_t = lua.table()
for name in ('exists', 'is_directory', 'last_write_time', 'create_directories', 'list', 'remove', 'rename'):
    fs_t[name] = getattr(fs, name)

HTTP_LOG = []


def http_request(url, opts=None):
    HTTP_LOG.append(url.split('?')[0])  # never the query: it can hold the key
    try:
        r = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'x'}), timeout=25)
        return lua.table(status=r.status, body=r.read().decode('utf-8', 'replace'))
    except urllib.error.HTTPError as e:
        return lua.table(status=e.code, body='')
    except Exception:
        return lua.table(status=0, body='')


http_t = lua.table()
http_t['request'] = http_request

logger_t = lua.table()
for lvl in ('info', 'warn', 'error', 'debug'):
    logger_t[lvl] = lua.eval('function(self, m) end')

mill_t = lua.table()
mill_t['steam_path'] = lambda: FAKE_STEAM.replace('\\', '/')

lua.execute('''
local mod = ...
''') if False else None
G['__stub'] = lua.table(fs=fs_t, http=http_t, logger=logger_t, millennium=mill_t)
lua.execute('''
package.path = "''' + BACKEND + '''/?.lua;" .. package.path
package.preload["fs"] = function() return __stub.fs end
package.preload["http"] = function() return __stub.http end
package.preload["logger"] = function() return __stub.logger end
package.preload["millennium"] = function() return __stub.millennium end
''')


def req(name):
    r = lua.eval('require')(name)
    return r[0] if isinstance(r, tuple) else r


def tolist(t):
    return [t[i] for i in range(1, len(t) + 1)] if t is not None else []


def pyify(x):
    if lua.eval('function(x) return type(x) end')(x) == 'table':
        keys = list(x.keys())
        if keys and all(isinstance(k, int) for k in keys):
            return [pyify(x[k]) for k in sorted(keys)]
        return {k: pyify(x[k]) for k in keys}
    return x
