"""What the plugin's script costs in Steam: cost.py idle|pages|scroll|settings [SECONDS]. Profiles Steam's script process and adds up the time inside our code,
by function (own time and with what it calls), against everything else. Read-only: changes pages through themelab, presses nothing that saves."""
import asyncio, collections, json, os, sys, threading, time, urllib.request, winreg
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '..', '.agents', 'tools'))
import themelab as lab
import websockets

if winreg.QueryValueEx(winreg.OpenKey(winreg.HKEY_CURRENT_USER, r'Software\Valve\Steam'), 'RunningAppID')[0] not in (0, 431960):  # Wallpaper Engine is no game
    sys.exit('a game is running: not now')
WHAT = sys.argv[1]
SECS = float(sys.argv[2]) if len(sys.argv) > 2 else 10


def act():
    if WHAT == 'idle':
        time.sleep(SECS)
    elif WHAT == 'pages':
        for a in (620, 976730, 620, 976730):
            lab.goto(a, 2.2)
    elif WHAT == 'scroll':
        lab.js("const s=[...D.querySelectorAll('*')].filter(e=>e.scrollHeight>e.clientHeight+800&&e.clientHeight>300&&getComputedStyle(e).overflowY!='visible').sort((a,b)=>b.scrollHeight-a.scrollHeight)[0];"
               "if(!s)return 0;const was=s.scrollTop;for(let i=0;i<60;i++){s.scrollTop+=120;await W(40)}s.scrollTop=was;return 1")
    elif WHAT == 'settings':
        lab.js("for(const p of ['home.home','layout.game','lib.games','about','stores.acc','home.home']){__gpeSettings.open(p);await W(1400)}__gpeSettings.close();return 1")


async def main():
    targets = json.load(urllib.request.urlopen('http://127.0.0.1:8080/json'))
    url = next(t['webSocketDebuggerUrl'] for t in targets if t['title'] == 'SharedJSContext')
    async with websockets.connect(url, max_size=None) as ws:
        n = 0

        async def call(m, **p):
            nonlocal n
            n += 1
            me = n
            await ws.send(json.dumps({'id': me, 'method': m, 'params': p}))
            while True:
                r = json.loads(await ws.recv())
                if r.get('id') == me:
                    return r.get('result', r)
        await call('Profiler.enable')
        await call('Profiler.setSamplingInterval', interval=500)
        await call('Profiler.start')
        t0 = time.time()
        th = threading.Thread(target=act)
        th.start()
        while th.is_alive():
            await asyncio.sleep(.1)
        secs = time.time() - t0
        prof = (await call('Profiler.stop'))['profile']
        await call('Profiler.disable')
        await call('Debugger.enable')
        src = {}
        for x in prof['nodes']:
            f = x['callFrame']
            if 'gamepageenhancer' in f['url'].lower() and f['scriptId'] not in src:
                src[f['scriptId']] = (await call('Debugger.getScriptSource', scriptId=f['scriptId'])).get('scriptSource', '').split('\n')
        await call('Debugger.disable')
    nodes = {x['id']: x for x in prof['nodes']}
    line = {}
    for x in prof['nodes']:
        f = x['callFrame']
        if f['scriptId'] in src:
            line[f"{f['functionName'] or 'anon'}:{f['lineNumber'] + 1}"] = src[f['scriptId']][f['lineNumber']].strip()[:110]
    at = collections.defaultdict(collections.Counter)  # the lines of a function the time is spent at
    for x in prof['nodes']:
        f = x['callFrame']
        for t in x.get('positionTicks', []):
            if f['scriptId'] in src:
                at[f"{f['functionName'] or 'anon'}:{f['lineNumber'] + 1}"][src[f['scriptId']][t['line'] - 1].strip()[:100]] += t['ticks']
    up = {c: x['id'] for x in prof['nodes'] for c in x.get('children', [])}
    ours = lambda x: 'gamepageenhancer' in x['callFrame']['url'].lower()
    own, tot, rest = collections.Counter(), collections.Counter(), collections.Counter()
    mine = busy = 0
    for i, d in zip(prof['samples'], prof['timeDeltas']):
        x = nodes[i]
        name = x['callFrame']['functionName']
        if name in ('(idle)', '(program)', '(root)'):
            continue
        busy += d
        seen, k, first = set(), i, None
        while k:
            y = nodes[k]
            if ours(y):
                key = f"{y['callFrame']['functionName'] or 'anon'}:{y['callFrame']['lineNumber'] + 1}"
                first = first or key
                seen.add(key)
            k = up.get(k)
        if first:
            mine += d
            own[first] += d
            for s in seen:
                tot[s] += d
        else:
            f = x['callFrame']
            rest[f['url'].split('/')[-1][:40] + ' ' + f['functionName']] += d
    print(f'{WHAT}: {secs:.1f} s, script busy {busy/1e4/secs:.1f} %, ours {mine/1e3:.0f} ms = {mine/1e4/secs:.2f} %')
    for k, v in own.most_common(14):
        print(f'{v/1e3:6.0f} ms  {k:28} {line.get(k, "")}')
        for l, n in at[k].most_common(2):
            print(f'              {n:4} x  {l}')
    print('with what it calls ', ' | '.join(f'{k} {v/1e3:.0f}' for k, v in tot.most_common(14)))
    print('others             ', ' | '.join(f'{k} {v/1e3:.0f}' for k, v in rest.most_common(5)))

asyncio.run(main())
