"""Carry-over of an old emulator's unlocks + the "inside the game folder" status. Needs `python mkfx.py` first (fx7 = gbe, save path inside the fixture)."""
import os, sys, json, shutil
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *

ach = req('achievements')
FX = os.path.join(SP, 'fx')
ok_all = True


def check(name, cond, extra=''):
    global ok_all
    ok_all = ok_all and bool(cond)
    print(('PASS ' if cond else 'FAIL ') + name + (' -- ' + str(extra) if extra and not cond else ''))


def opts(d):
    return lua.table(game_dirs=lua.table_from([d.replace('\\', '/')]))


def status(d, appid=1782120):
    return pyify(ach.save_status(d.replace('\\', '/'), appid, opts(d)))


def carry(d, appid=1782120):
    return pyify(ach.carry_over(d.replace('\\', '/'), appid, opts(d)))


src = os.path.join(FX, 'fx7')
game = os.path.join(FX, 'fx9')
if os.path.isdir(game):
    shutil.rmtree(game)
shutil.copytree(src, game)
saves = os.path.join(game, 'saves')
if os.path.isdir(saves):
    shutil.rmtree(saves)

st = status(game)
check('status: a save path inside the game folder is reported as such', st.get('inside_game') is True, st)
check('status: nothing to carry over yet', not st.get('elsewhere'))
r = carry(game)
check('carry: refused when there is nothing elsewhere', r['ok'] is False, r)

# an old CODEX / RUNE style save in the game folder
open(os.path.join(game, 'achievements.ini'), 'w').write('[First]\nAchieved=1\nCurProgress=0\nMaxProgress=0\nUnlockTime=1792217377\n\n[Second]\nAchieved=1\nCurProgress=3\nMaxProgress=9\nUnlockTime=1792218405\n\n[Third]\nAchieved=0\nCurProgress=0\nMaxProgress=0\nUnlockTime=0\n')
st = status(game)
check('status: unlocks elsewhere are found', st.get('elsewhere') and st['elsewhere']['earned'] == 2, st.get('elsewhere'))
r = carry(game)
check('carry: ok, 2 unlocks copied', r['ok'] is True and r['count'] == 2, r)
target = os.path.join(game, 'saves', '1782120', 'achievements.json')
data = json.load(open(target)) if os.path.exists(target) else {}
check('carry: gbe_fork format with time and progress', data.get('First', {}).get('earned') is True and data['First']['earned_time'] == 1792217377 and data.get('Second', {}).get('max_progress') == 9 and 'Third' not in data, data)
check('carry: the old file is untouched', open(os.path.join(game, 'achievements.ini')).read().startswith('[First]'))
r2 = carry(game)
check('carry: never overwrites an existing save file', r2['ok'] is False, r2)
st = status(game)
check('status: saving after the copy', st.get('state') == 'saving' and st.get('earned') == 2, st)

# a template save path is refused (fix it first)
cfg = os.path.join(game, 'steam_settings', 'configs.user.ini')
txt = open(cfg).read()
open(cfg, 'w').write(txt.replace('local_save_path=', 'local_save_path=./path/relative/to/dll #', 1) if 'local_save_path=' in txt else txt + '\n[user::saves]\nlocal_save_path=./path/relative/to/dll\n')
os.remove(target)
st = status(game)
check('status: the template path is flagged', st.get('state') == 'attention' and st['target'].get('bogus') is True, st.get('state'))
r3 = carry(game)
check('carry: refused while the template path is there', r3['ok'] is False and 'save path' in r3['error'], r3)
shutil.rmtree(game)
print('ALL PASS' if ok_all else 'SOME FAILED')
