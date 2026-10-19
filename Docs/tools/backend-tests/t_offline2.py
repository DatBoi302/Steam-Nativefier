import os, sys, json, filecmp, shutil
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *

emu = req('emulators')
ach = req('achievements')
sa = req('steamapi')
FX = os.path.join(SP, 'fx').replace('\\', '/')
REAL = 'D:/Games/ZERO Sievert/steam_settings/'
ok_all = True


def check(name, cond, detail=''):
    global ok_all
    ok_all = ok_all and bool(cond)
    print(('PASS ' if cond else 'FAIL ') + name + (' -- ' + str(detail) if detail else ''))


def scan(n, appid=1782120):
    e = lua.table(key=1, dir=f'{FX}/{n}', appid=appid)
    return pyify(emu.scan(to_lua_list([e])))[0]


def to_lua(x):
    if isinstance(x, dict):
        t = lua.table()
        for k, v in x.items():
            t[k] = to_lua(v)
        return t
    if isinstance(x, list):
        return to_lua_list([to_lua(i) for i in x])
    return x


def apply(changes):
    r = pyify(emu.apply(to_lua(changes)))
    r['ok'] = bool(r.get('written')) and not r.get('failed')
    return r


# ---- elsewhere (needs the game folder in the search options, as the RPC passes it)
opts = lua.table(game_dirs=to_lua_list([f'{FX}/fx8']))
st = pyify(ach.save_status(f'{FX}/fx8', 1782120, opts))
check('fx8 elsewhere detected', st.get('state') == 'elsewhere' and st.get('elsewhere', {}).get('earned') == 5, st.get('state'))
opts6 = lua.table(game_dirs=to_lua_list([f'{FX}/fx6']))
check('fx6 saving 3', pyify(ach.save_status(f'{FX}/fx6', 1782120, opts6)).get('earned') == 3)

# ---- Steam key: file only, schema vs the user's real stats.json
r = pyify(sa.test('', 'F:/API Tokens/Steam API KEY.txt'))
check('key file accepted by Steam', r.get('ok'), r.get('message'))
check('missing key reported', not pyify(sa.test('', '')).get('ok'))
check('bad key file reported', 'does not' in pyify(sa.test('', 'D:/nonexistent.txt')).get('message', '') or 'could not' in pyify(sa.test('', 'D:/nonexistent.txt')).get('message', ''))
sch = pyify(sa.schema(1782120, '', 'F:/API Tokens/Steam API KEY.txt'))
check('schema stats = 13', sch.get('ok') and sch.get('count') == 13, sch.get('count'))
check('http log has no key', all('key=' not in u for u in HTTP_LOG), HTTP_LOG[-2:])

# ---- fx1: apply every fix the scan offers, then re-scan
row = scan('fx1')
live = next(i for i in row['installs'] if i.get('live') is True)
fixes = [x for x in live['issues'] if x.get('fix')]
check('fx1 offers 3 fixes', len(fixes) == 3, [f['fix']['label'] for f in fixes])
for fx in fixes:
    res = apply(fx['fix']['changes'])
    check('fx1 fix applied: ' + fx['fix']['label'], res.get('ok') and not res.get('failed'), res.get('failed'))
ss = f'{FX}/fx1/steam_settings'
check('fx1 interfaces file written', os.path.exists(ss + '/steam_interfaces.txt'))
gen = [l.strip() for l in open(ss + '/steam_interfaces.txt').read().split('\n') if l.strip()]
real = [l.strip() for l in open(REAL + 'steam_interfaces.txt').read().split('\n') if l.strip()]
check('generated interfaces == ZERO Sievert real file (same original DLL)', set(gen) == set(real), (sorted(set(gen) - set(real)), sorted(set(real) - set(gen))))
u = open(ss + '/configs.user.ini').read(); m = open(ss + '/configs.main.ini').read()
check('placeholders gone', 'path/relative' not in u and 'path/relative' not in m)
check('other config lines kept', 'account_name=Tester' in u and 'allow_unknown_stats=0' in m)
row = scan('fx1')
live = next(i for i in row['installs'] if i.get('live') is True)
check('fx1 after fixes: no fixable issues, interfaces present', not [x for x in live['issues'] if x.get('fix')] and live['has_interfaces'])
st = pyify(ach.save_status(f'{FX}/fx1', 1782120, lua.table()))
check('fx1 save target is the normal folder now', st['target']['how'] == 'default' and 'path/relative' not in st['target']['dir'], st['target']['dir'][-30:])

# ---- stats: write from the live schema, compare with the real file
res = pyify(emu.put_stats(f'{ss}', to_lua(sch['stats'])))
check('stats.json written', os.path.exists(ss + '/stats.json'))
a = json.load(open(ss + '/stats.json')); b = json.load(open(REAL + 'stats.json', encoding='utf-8-sig'))
check('generated stats == ZERO Sievert real stats.json', sorted((x['name'], x['default'], x['type'], x['global']) for x in a) == sorted((x['name'], x['default'], x['type'], x['global']) for x in b))
again = emu.put_stats(ss, to_lua(sch['stats']))
check('second write refused', not (again[0] if isinstance(again, tuple) else again))

# ---- clean up the leftover RUNE ini, then Undo it
leftover = next(i for i in row['installs'] if i.get('shadowed'))
ini = leftover['files'][0]
res = apply([{'path': ini['path'], 'name': ini['name'], 'label': ini['name'], 'setting': 'cleanup', 'old': 'present', 'new': 'removed', 'kind': 'delete'}])
check('cleanup removed steam_emu.ini', res.get('ok') and not os.path.exists(f'{FX}/fx1/steam_emu.ini'))
check('backup kept', os.path.exists(f'{FX}/fx1/steam_emu.ini.gpe-bak'))
r = pyify(emu.restore(f'{FX}/fx1/steam_emu.ini'))
check('undo restored steam_emu.ini', r.get('ok') and os.path.exists(f'{FX}/fx1/steam_emu.ini'))
check('install back as shadowed leftover', any(i.get('shadowed') for i in scan('fx1')['installs']))
# undo the created files / edited configs
bl = pyify(emu.backups(f'{FX}/fx1'))
names = sorted(b['name'] for b in bl)
check('undo list holds the interfaces file, stats.json and both configs', {'steam_interfaces.txt', 'stats.json', 'configs.user.ini', 'configs.main.ini'} <= set(names), names)
for b in bl:
    pyify(emu.restore(b['path']))
check('undo removed created interfaces + stats', not os.path.exists(ss + '/steam_interfaces.txt') and not os.path.exists(ss + '/stats.json'))
check('undo restored placeholders', 'path/relative/to/dll' in open(ss + '/configs.user.ini').read())

# ---- fx3: interfaces from the original DLL in place
row = scan('fx3')
fx = next(x for x in row['installs'][0]['issues'] if x.get('fix'))
res = apply(fx['fix']['changes'])
check('fx3 interfaces created from the in-place original', res.get('ok') and os.path.exists(f'{FX}/fx3/steam_settings/steam_interfaces.txt'))

# ---- unsafe requests are refused
bad = apply([{'path': 'relative/steam_interfaces.txt', 'name': 'x', 'label': 'x', 'setting': 'x', 'new': 'x', 'kind': 'file'}])
check('relative path refused', not bad.get('written'))
bad = apply([{'path': f'{FX}/fx4/evil.txt', 'name': 'x', 'label': 'x', 'setting': 'x', 'new': 'x', 'kind': 'file'}])
check('non-allow-listed name refused', not os.path.exists(f'{FX}/fx4/evil.txt'))
bad = emu.put_stats(f'{FX}/fx4/steam_settings/../..', to_lua(sch['stats']))
check('put_stats refuses a non steam_settings dir', not (bad[0] if isinstance(bad, tuple) else bad))
print('ALL PASS' if ok_all else 'SOME FAILED')
