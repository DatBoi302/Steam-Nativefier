"""Achievement saves keyed by the SHORTCUT id (gbe_fork reads SteamAppId / SteamGameId, which Steam sets to the shortcut's id, before steam_appid.txt).
Read-only against the real saves of this PC; needs the three test games (Quantum Void, Probably Stolen, Neuron Activation) in %APPDATA%\\GSE Saves."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *

ach = req('achievements')
GAMES = [
    ('Quantum Void', 2710650, '3840015271', 'D:/Games/Quantum Void'),
    ('Probably Stolen', 4348910, '3926642362', 'D:/Games/Probably Stolen - Cyberpunk Shopkeeper Sim'),
    ('Neuron Activation', 3978110, '2825401485', 'D:/Games/Neuron Activation'),
]
bad = 0
for name, real, launch, d in GAMES:
    if not os.path.isdir(d):
        print('skip', name)
        continue
    without = pyify(ach.locations(real, lua.table(game_dirs=to_lua_list([d]))))
    with_ = pyify(ach.locations(real, lua.table(launch_id=launch, game_dirs=to_lua_list([d]))))
    ok = len(with_) > len(without) and any(launch in l['path'] for l in with_)
    bad += not ok
    print('%-18s without launch id: %d saves | with: %d saves %s' % (name, len(without), len(with_), 'OK' if ok else 'FAIL'))
    for l in with_:
        print('    ', l['earned'], l['source'], l['path'])
    st = pyify(ach.save_status(d, real, lua.table(launch_id=launch, game_dirs=to_lua_list([d]))))
    print('     status:', st.get('state'), (st.get('target') or {}).get('dir'))
    dg = pyify(ach.digest(real, lua.table(launch_id=launch, game_dirs=to_lua_list([d]))))
    print('     digest:', dg.get('found'), [i['id'] for i in dg.get('ids', [])])
print('FAILED' if bad else 'all ok')
