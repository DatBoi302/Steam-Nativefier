"""Loader layout (Cast n Chill) + SteamStub detection (Solar Expanse), read-only against the real game folders."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *

emu = req('emulators')


def scan(d, exe):
    e = lua.table(key=1, dir=d)
    if exe:
        e['exe'] = exe
    return pyify(emu.scan(to_lua_list([e])))[0]


def show(title, row):
    print('==', title)
    for i in row['installs']:
        print('  ', i['rel'], 'live=', i.get('live'), 'shadowed=', i.get('shadowed'), 'starts=', i.get('starts'), 'loader=', i.get('loader'),
              'dll=', (i.get('dll') or {}).get('path', '').split('/')[-1], 'kind=', (i.get('dll') or {}).get('kind'))
        for x in i['issues']:
            print('      -', x['sev'], x['text'][:150])


cnc = 'D:/Games/Cast n Chill'
show('CnC via loader exe', scan(cnc, cnc + '/Cast n Chill.exe'))
show('CnC via nested exe', scan(cnc, cnc + '/Cast n Chill/castnchill.exe'))
show('CnC exe unknown', scan(cnc, None))
show('Solar Expanse', scan('D:/Games/Solar Expanse', 'D:/Games/Solar Expanse/Solar Expanse.exe'))
