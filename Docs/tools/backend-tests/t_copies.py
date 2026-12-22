"""Two copies of one game (a repack and the one from a store, matched to the same Steam AppID) keep their unlocks apart. Made-up saves only."""
import os, sys, json, shutil, tempfile
TMP = tempfile.mkdtemp(prefix='gpe-copies-').replace('\\', '/')
os.environ['APPDATA'] = TMP + '/appdata'
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import harness
harness.FAKE_STEAM = TMP + '/steam'
DATA = TMP + '/steam/millennium/plugins/dev.hudock.gamepageenhancer'
os.makedirs(DATA)
from harness import *

bad = 0


def check(name, cond, extra=''):
    global bad
    bad += not cond
    print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else ' -- ' + str(extra)))


def put(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, 'w', encoding='utf-8').write(data if isinstance(data, str) else json.dumps(data))


ID = 999000111
SHARED = TMP + '/appdata/GSE Saves/%d/achievements.json' % ID
put(DATA + '/achievement_data/schema_%d.json' % ID, {'at': 4102444800, 'list': [{'id': x, 'name': x} for x in 'ABCD']})
put(SHARED, {'A': {'earned': True, 'earned_time': 100}, 'B': {'earned': True, 'earned_time': 200}, 'C': {'earned': False}})
put(DATA + '/epic_achievements.json', {'ns1': {'state': {'A': False, 'B': False, 'C': 300}, 'who': 'x'}})
ach = req('achievements')


def T(**k):
    d = {a: (to_lua_list(v) if isinstance(v, list) else v) for a, v in k.items()}
    d.setdefault('game_dirs', to_lua_list([]))
    d.setdefault('folders', to_lua_list([]))
    return lua.table(**d)


def ids(o):
    r = pyify(ach.digest(ID, o))
    return sorted(i['id'] for i in r.get('ids') or []) if r and r.get('found') else None


def forget():
    ach.forget()


repack = lambda: T(launch_id='4000000001')
epic = lambda **k: T(launch_id='4000000002', copy='epic', epic='ns1', **k)
gog = lambda **k: T(launch_id='4000000003', copy='gog', **k)

check('the repack has its two', ids(repack()) == ['A', 'B'], ids(repack()))
check('right after it the Epic copy has only its own', ids(epic()) == ['C'], ids(epic()))
check('and the repack again only its own', ids(repack()) == ['A', 'B'])
check('the quick look of the watcher keeps them apart', [i['id'] for i in pyify(ach.digest(ID, None, 'epic'))['ids']] == ['C'] and len(pyify(ach.digest(ID, None, None))['ids']) == 2)
check('a store copy with nothing yet does not borrow', ids(gog()) is None)
r = pyify(ach.get(ID, gog()))
check('nor from the kept copy of the other one', r['found'] is False, r)
r = pyify(ach.get(ID, epic()))
check('the page: Epic, 1 earned', r['source'] == 'Epic Games' and r['earned'] == 1, (r.get('source'), r.get('earned')))
check('two files kept', sorted(x for x in os.listdir(DATA + '/achievement_data') if x.startswith('progress') and x.endswith('.json')) == ['progress_%d.json' % ID, 'progress_%d_epic.json' % ID], os.listdir(DATA + '/achievement_data'))

# a store copy that runs an emulator of its own: under the shortcut's id, or in its own folder
forget()
put(TMP + '/appdata/GSE Saves/4000000003/achievements.json', {'D': {'earned': True, 'earned_time': 5}})
check('a save under the shortcut\'s own id counts', ids(gog()) == ['D'], ids(gog()))
forget()
put(TMP + '/game/achievements.json', {'B': {'earned': True, 'earned_time': 6}})
check('and one in its game folder', ids(gog(game_dirs=[TMP + '/game'])) == ['B', 'D'], ids(gog(game_dirs=[TMP + '/game'])))

# history from before the split
def old(path, key='progress_%d.json' % ID):
    for f in os.listdir(DATA + '/achievement_data'):
        if f.startswith('progress'):
            os.remove(DATA + '/achievement_data/' + f)
    forget()
    put(DATA + '/achievement_data/' + key, {'v': 1, 'source': 'x', 'path': path, 'state': {'A': 1, 'D': 2}, 'progress': {}})


shutil.rmtree(TMP + '/appdata/GSE Saves/4000000003')
os.remove(TMP + '/game/achievements.json')
old(TMP + '/game/achievements.json')
r = pyify(ach.get(ID, gog(game_dirs=[TMP + '/game'])))
check('unlocks kept before, read from its own folder: they stay its own', r.get('earned') == 2 and r['found'], r.get('earned'))
check('the shared file is not touched', json.load(open(DATA + '/achievement_data/progress_%d.json' % ID))['state'] == {'A': 1, 'D': 2})
old(SHARED)
r = pyify(ach.get(ID, gog(game_dirs=[TMP + '/game'])))
check('read from a shared folder: they belong to the other copy', r['found'] is False, r)
old('galaxy:77')
r = pyify(ach.get(ID, gog(gog='77')))
check('a GOG game that is not installed keeps what Galaxy said', r.get('earned') == 2, r.get('earned'))
old('galaxy:77')
check('another GOG game does not get it', pyify(ach.get(ID, gog(gog='78')))['found'] is False)
p = ach.probe_copies
check('the check in Run diagnostics passes', len(tolist(p(False))) == 0, tolist(p(False)))
check('and fails when the split is off', len(tolist(p(True))) > 0)

shutil.rmtree(TMP, ignore_errors=True)
print('bad:', bad)
sys.exit(1 if bad else 0)
