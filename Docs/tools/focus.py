"""Who takes the keyboard: watches the active window while something else runs.

  python Docs/tools/focus.py SECONDS             watch and print
  python Docs/tools/focus.py -- COMMAND ARG...   watch while the command runs, then print what it did to the focus

`Watch` is what dev.py uses. Only Steam's and our own windows count as "taken"; the names of the user's other windows are never read. A change right after a
key press or a click of the user is theirs, not ours (`user`). With Steam already in front nothing can be seen: that is said instead of "quiet".
"""
import ctypes, subprocess, sys, threading, time
from ctypes import wintypes as w

u, k = ctypes.windll.user32, ctypes.windll.kernel32
OURS = ('steam.exe', 'steamwebhelper.exe', 'powershell.exe', 'conhost.exe', 'cmd.exe', 'luavm', 'gpe_')


class LASTINPUT(ctypes.Structure):
    _fields_ = [('cb', w.UINT), ('t', w.DWORD)]


def program(h):
    pid = w.DWORD()
    u.GetWindowThreadProcessId(h, ctypes.byref(pid))
    name, size = ctypes.create_unicode_buffer(400), w.DWORD(400)
    p = k.OpenProcess(0x1000, False, pid.value)
    k.QueryFullProcessImageNameW(p, 0, name, ctypes.byref(size))
    k.CloseHandle(p)
    return name.value.split('\\')[-1]


def ours(name):
    return any(x in name.lower() for x in OURS)


class Watch:
    def __enter__(self):
        self.taken, self.jumps, self.front, self.on = [], [], 0, True
        self.first = program(u.GetForegroundWindow())
        self.t0 = time.time()
        self.th = threading.Thread(target=self.loop, daemon=True)
        self.th.start()
        return self

    def loop(self):
        last, p0, n, hit = u.GetForegroundWindow(), None, 0, 0
        while self.on:
            h, now = u.GetForegroundWindow(), time.time()
            if h != last and h:
                name = program(h)
                if ours(name):
                    i = LASTINPUT(ctypes.sizeof(LASTINPUT))
                    u.GetLastInputInfo(ctypes.byref(i))
                    title = ctypes.create_unicode_buffer(120)
                    u.GetWindowTextW(h, title, 120)
                    self.taken.append({'t': now, 'who': f'{name} "{title.value}"', 'user': (k.GetTickCount() - i.t) & 0xFFFFFFFF < 250})
                last = h
            n += 1
            hit += bool(h) and n % 20 == 0 and ours(program(h))
            p = w.POINT()
            u.GetCursorPos(ctypes.byref(p))
            if p0 and abs(p.x - p0[0]) + abs(p.y - p0[1]) > 700:
                self.jumps.append(now)
            p0 = (p.x, p.y)
            time.sleep(.01)
        self.front = hit / max(1, n // 20)

    def __exit__(self, *_):
        self.on = False
        self.th.join()

    def report(self, spans=()):
        """`spans` = (name, start, end) in seconds: says which one was running when the focus went."""
        mine = [x for x in self.taken if not x['user']]
        for x in mine:
            during = [s[0] for s in spans if s[1] <= x['t'] <= s[2] + .5]
            print(f'FOCUS taken {time.strftime("%X", time.localtime(x["t"]))} by {x["who"]}' + (f' during {during[-1]}' if during else ''))
        for x in self.taken:
            if x['user']:
                print(f'maybe the user: {x["who"]} came to the front {time.strftime("%X", time.localtime(x["t"]))}, right after a key press or click')
        if self.jumps:
            print(f'pointer jumped {len(self.jumps)} time(s) (a fast hand does that too)')
        if self.front > .9:
            print('focus: Steam was in front all the time, so nothing can be said')
        elif not mine:
            print(f'ok   focus: never taken in {time.time() - self.t0:.0f} s')
        return not mine


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    with Watch() as watch:
        code = subprocess.run(sys.argv[2:]).returncode if sys.argv[1] == '--' else time.sleep(float(sys.argv[1])) or 0
    watch.report()
    sys.exit(code)
