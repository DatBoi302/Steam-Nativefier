import os, sys, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *

emu = req('emulators')
ach = req('achievements')


def scan(d, appid=1782120):
    e = lua.table(key=1, dir=d.replace('\\', '/'), appid=appid)
    rows = emu.scan(to_lua_list([e]))
    return pyify(rows)[0]


def brief(row):
    out = []
    for i in row['installs']:
        dll = i.get('dll') or {}
        out.append(f"{i['family']}{' LIVE' if i.get('live') is True else (' notlive' if i.get('live') is False else '')}{' SHADOWED' if i.get('shadowed') else ''} dll={dll.get('kind')}{('/' + dll['variant']) if dll.get('variant') else ''} stats={i.get('has_stats')} ifaces={i.get('has_interfaces')} unk={i.get('allow_unknown_stats')}")
        for x in i['issues']:
            out.append(f"    {x['sev']}: {x['text'][:100]}{' {' + x['fix']['label'] + '}' if x.get('fix') else ''}")
    return out


FX = os.path.join(SP, 'fx')
for n in sorted(os.listdir(FX)):
    d = os.path.join(FX, n)
    row = scan(d)
    print('==', n)
    for l in brief(row):
        print('  ', l)
    st = pyify(ach.save_status(d.replace('\\', '/'), 1782120, lua.table()))
    print('   save:', st.get('state'), 'earned=', st.get('earned'), (st.get('target') or {}).get('dir', '')[-40:], '| elsewhere:', (st.get('elsewhere') or {}).get('path', '')[-30:])
