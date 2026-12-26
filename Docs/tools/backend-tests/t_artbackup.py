"""The artwork backup against a made-up Steam folder: broken-off copies, a damaged record, restoring. Nothing real is touched.

   uv run --no-project --with lupa python Docs/tools/backend-tests/t_artbackup.py
"""
import os, shutil, sys, tempfile, time
from pathlib import Path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import harness as h

base = Path(tempfile.mkdtemp(prefix='gpe-art-'))
steam, root = base / 'steam', base / 'backup'
grid = steam / 'userdata/1/config/grid'
grid.mkdir(parents=True)
h.mill_t['steam_path'] = lambda: steam.as_posix()
art = h.req('artbackup')
where, bad = root.as_posix(), []


def ok(what, right):
    print(('ok   ' if right else 'FAIL ') + what)
    right or bad.append(what)


def todo():
    return sorted(x['name'] for x in h.pyify(art.scan('1', where)).get('todo') or [])


def run():
    names = todo()
    r = h.pyify(art.copy('1', where, h.to_lua_list(names)))
    art.finish('1', where)
    return r


def history():
    return sorted(p.name for p in (root / 'history').rglob('*.*') if p.is_file()) if (root / 'history').exists() else []


def cut(on):
    """A drive that is full after 3 bytes: writing a picture breaks off."""
    h.lua.execute('''
        __open = __open or io.open
        io.open = %s and function(p, m)
            local f, e = __open(p, m)
            if f and m == "wb" and p:find("%%.png") then
                return { write = function(_, d) f:write(d:sub(1, 3)) return nil, "full" end, close = function() return f:close() end }
            end
            return f, e
        end or __open''' % ('true' if on else 'false'))


try:
    (grid / 'a.png').write_bytes(b'first picture')
    (grid / 'b.png').write_bytes(b'other picture')
    run()
    cur = root / 'current'
    ok('both pictures are copied', (cur / 'a.png').read_bytes() == b'first picture' and (cur / 'b.png').exists() and todo() == [])

    os.utime(grid / 'a.png', (time.time() + 50,) * 2)
    run()
    ok('a new date alone makes no second copy', todo() == [] and history() == [])

    (grid / 'a.png').write_bytes(b'second, longer picture')
    cut(True)
    r = run()
    cut(False)
    ok('a copy that breaks off leaves the older one whole', not r['ok'] and (cur / 'a.png').read_bytes() == b'first picture' and not list(cur.glob('*.part')))
    run()
    ok('the next run makes up for it and keeps the older one', (cur / 'a.png').read_bytes() == b'second, longer picture' and history() == ['a.png'])

    (root / 'manifest.json').write_text('{"files":{"a.p')
    run()
    ok('a damaged record does not copy everything again', todo() == [] and history() == ['a.png'])

    (grid / 'b.png').unlink()
    (cur / 'b.png').write_bytes(b'oth')
    r = h.pyify(art.restore('1', where, h.to_lua_list(['b.png'])))
    ok('a damaged copy is not restored', not r['ok'] and not (grid / 'b.png').exists())
    (cur / 'b.png').write_bytes(b'other picture')
    (grid / 'a.png').write_bytes(b'something else entirely')
    cut(True)
    h.pyify(art.restore('1', where, h.to_lua_list(['a.png'])))
    cut(False)
    ok('restoring onto a full drive leaves the picture in Steam alone', (grid / 'a.png').read_bytes() == b'something else entirely')
    r = h.pyify(art.restore('1', where, h.to_lua_list(['a.png', 'b.png'])))
    ok('restoring puts both back, and they do not count as changed', r['ok'] and (grid / 'b.png').read_bytes() == b'other picture' and (grid / 'a.png').read_bytes() == b'second, longer picture' and todo() == [])
finally:
    shutil.rmtree(base, ignore_errors=True)
sys.exit(1 if bad else 0)
