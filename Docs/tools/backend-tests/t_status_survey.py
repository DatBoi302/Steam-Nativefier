"""Read-only: save status of every non-Steam game of this PC (what the widget's save line would say), grouped by state and by the first warning.
Usage: python t_status_survey.py [--list STATE]"""
import os, sys, re, glob, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *

ach = req('achievements')
want = sys.argv[sys.argv.index('--list') + 1] if '--list' in sys.argv else None
games = []
for f in glob.glob(r"C:/Program Files (x86)/Steam/userdata/*/config/shortcuts.vdf"):
    b = open(f, 'rb').read()
    for m in re.finditer(rb'\x02appid\x00(.{4})', b, re.S):
        chunk = b[m.start():m.start() + 3000]
        nm = re.search(rb'\x01(?:AppName|appname)\x00([^\x00]*)\x00', chunk)
        exe = re.search(rb'\x01(?:exe|Exe)\x00([^\x00]*)\x00', chunk)
        sd = re.search(rb'\x01(?:StartDir|startdir)\x00([^\x00]*)\x00', chunk)
        if not (nm and exe):
            continue
        e = exe.group(1).decode('utf-8', 'replace').strip('"')
        s = (sd.group(1).decode('utf-8', 'replace').strip('"') if sd else '') or os.path.dirname(e)
        if os.path.isdir(s):
            games.append((nm.group(1).decode('utf-8', 'replace'), str(int.from_bytes(m.group(1), 'little')), s.rstrip('\\/').replace('\\', '/')))

states = collections.Counter()
warns = collections.Counter()
rows = []
for name, sid, d in games:
    try:
        st = pyify(ach.save_status(d, 0, lua.table(launch_id=sid, game_dirs=to_lua_list([d]))))
    except Exception as ex:
        states['error'] += 1
        continue
    if not st.get('found'):
        states['no emulator'] += 1
        continue
    state = st.get('state') or 'unknown'
    states['%s (%s)' % (state, st.get('family'))] += 1
    for c in st.get('checks', []):
        if c['state'] == 'warn':
            warns[c['text'][:90]] += 1
    rows.append((state, name, sid, [c['text'] for c in st.get('checks', []) if c['state'] in ('warn', 'todo')]))
for k, v in sorted(states.items(), key=lambda x: -x[1]):
    print('%4d  %s' % (v, k))
print('--- warnings')
for k, v in sorted(warns.items(), key=lambda x: -x[1]):
    print('%4d  %s' % (v, k.encode('ascii', 'replace').decode()))
if want:
    print('--- games in state', want)
    for state, name, sid, why in rows:
        if state == want:
            print(name.encode('ascii', 'replace').decode(), sid, '|', ' / '.join(why).encode('ascii', 'replace').decode()[:200])
