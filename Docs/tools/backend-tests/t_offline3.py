import os, sys, re, glob, time, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *

emu = req('emulators')
ach = req('achievements')
dirs = {}
for f in glob.glob(r"C:/Program Files (x86)/Steam/userdata/*/config/shortcuts.vdf"):
    b = open(f, 'rb').read()
    for m in re.finditer(rb'\x01(?:exe|Exe)\x00([^\x00]*)\x00\x01(?:StartDir|startdir)\x00([^\x00]*)\x00', b):
        exe = m.group(1).decode('utf-8', 'replace').strip('"')
        sd = m.group(2).decode('utf-8', 'replace').strip('"')
        d = sd or os.path.dirname(exe)
        if os.path.isdir(d):
            dirs[d.rstrip('\\/').lower()] = d.replace('\\', '/')
entries = [lua.table(key=i, dir=d) for i, d in enumerate(dirs.values())]
t0 = time.time()
rows = pyify(emu.scan(to_lua_list(entries)))
print('scanned', len(rows), 'folders in', round(time.time() - t0, 1), 's;', sum(1 for r in rows if r['installs']), 'with installs')
c = collections.Counter()
for r in rows:
    for i in r['installs']:
        c['installs'] += 1
        if i.get('shadowed'):
            c['shadowed'] += 1
        for x in i['issues']:
            t = x['text']
            if x.get('fix'):
                c['fix: ' + x['fix']['label'] + ' / ' + x['fix']['changes'][0]['setting']] += 1
            elif t.startswith('No steam_interfaces.txt, and no original'):
                c['interfaces: no original to make it from'] += 1
        if i['family'] == 'gbe' and i.get('has_achievements') and not i.get('has_stats'):
            c['gbe with achievements but no stats.json'] += 1
for k, v in sorted(c.items()):
    print(v, k)
# nothing may crash or write: the fake manifest must still be empty of real paths
print('http calls', len(HTTP_LOG))
