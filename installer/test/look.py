"""Photographs every page of the installer on a hidden desktop: nothing shows on the screen, nothing takes the focus.
   python installer/test/look.py OUT.png [--no-millennium] [--install] ["VHS Stylizer" = untick that extra]
Uses a made-up Steam folder in the temp folder (/STEAMDIR), stops before anything is installed unless --install is given."""
import ctypes as c, os, subprocess, sys, tempfile, time
from ctypes import wintypes as w
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SETUP = os.path.join(HERE, '..', 'Output', 'SteamNativefierSetup.exe')
TEMP = os.path.join(tempfile.gettempdir(), 'sn-installer-look')
u, g, k = c.WinDLL('user32', use_last_error=True), c.WinDLL('gdi32'), c.WinDLL('kernel32')
for f, a, res in ((u.CreateDesktopW, [w.LPCWSTR, c.c_void_p, c.c_void_p, w.DWORD, w.DWORD, c.c_void_p], w.HANDLE), (u.SetThreadDesktop, [w.HANDLE], w.BOOL), (u.GetWindowDC, [w.HWND], w.HDC), (u.ReleaseDC, [w.HWND, w.HDC], c.c_int),
                  (u.PrintWindow, [w.HWND, w.HDC, w.UINT], w.BOOL), (g.CreateCompatibleDC, [w.HDC], w.HDC), (g.CreateCompatibleBitmap, [w.HDC, c.c_int, c.c_int], w.HBITMAP), (g.SelectObject, [w.HDC, w.HGDIOBJ], w.HGDIOBJ),
                  (g.GetDIBits, [w.HDC, w.HBITMAP, w.UINT, w.UINT, c.c_void_p, c.c_void_p, w.UINT], c.c_int), (u.PostMessageW, [w.HWND, w.UINT, w.WPARAM, w.LPARAM], w.BOOL)):
    f.argtypes, f.restype = a, res
ENUM = c.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)


def text(h):
    b = c.create_unicode_buffer(300)
    u.GetWindowTextW(h, b, 300)
    return b.value


def windows(parent=None):
    out = []
    cb = ENUM(lambda h, _: out.append(h) or True)
    u.EnumChildWindows(parent, cb, 0) if parent else u.EnumDesktopWindows(DESK, cb, 0)
    return [h for h in out if u.IsWindowVisible(h)]


def photo(h):
    r = w.RECT()
    u.GetWindowRect(h, c.byref(r))
    W, H = r.right - r.left, r.bottom - r.top
    dc = u.GetWindowDC(h)
    m = g.CreateCompatibleDC(dc)
    b = g.CreateCompatibleBitmap(dc, W, H)
    g.SelectObject(m, b)
    u.PrintWindow(h, m, 2)
    head = (c.c_uint32 * 10)(40, W, (-H) & 0xffffffff, 1 | 32 << 16, 0, 0, 0, 0, 0, 0)
    px = c.create_string_buffer(W * H * 4)
    g.GetDIBits(m, b, 0, H, px, head, 0)
    u.ReleaseDC(h, dc)
    return Image.frombuffer('RGB', (W, H), px, 'raw', 'BGRX', 0, 1).copy()


DESK = u.CreateDesktopW('gpe_look', None, None, 0, 0x10000000, None)
if not DESK or not u.SetThreadDesktop(DESK):
    sys.exit('no hidden desktop: ' + str(c.get_last_error()))
if '--install' in sys.argv and os.path.exists(os.path.expandvars(r'%LOCALAPPDATA%\Programs\Steam Nativefier\unins000.exe')):
    sys.exit('the real installer was used on this PC: --install would overwrite its entry')
for d in ('lib', 'config', 'plugins'):
    os.makedirs(os.path.join(TEMP, 'millennium', d), exist_ok=True)
for f in ('steam.exe', 'wsock32.dll'):
    open(os.path.join(TEMP, f), 'w').write('fake')
# Millennium's settings, so that the plugin can be turned on in them
os.makedirs(os.path.join(TEMP, 'millennium', 'config'), exist_ok=True)
open(os.path.join(TEMP, 'millennium', 'config', 'config.json'), 'w').write('{"plugins": {"enabledPlugins": []}}')
dll = os.path.join(TEMP, 'millennium', 'lib', 'millennium.dll')
if '--no-millennium' in sys.argv:
    os.path.exists(dll) and os.remove(dll)
else:
    open(dll, 'w').write('fake')
si = subprocess.STARTUPINFO()


class SI(c.Structure):
    _fields_ = [('cb', w.DWORD), ('a', w.LPWSTR), ('desk', w.LPWSTR), ('title', w.LPWSTR), ('n', w.DWORD * 8), ('show', w.WORD), ('cbr', w.WORD), ('r', c.c_void_p), ('h', w.HANDLE * 3)]


class PI(c.Structure):
    _fields_ = [('p', w.HANDLE), ('t', w.HANDLE), ('pid', w.DWORD), ('tid', w.DWORD)]


s, p = SI(), PI()
s.cb, s.desk = c.sizeof(SI), 'gpe_look'
cmd = c.create_unicode_buffer(f'"{os.path.abspath(SETUP)}" /OFFLINE "/STEAMDIR={TEMP}"')
if not k.CreateProcessW(None, cmd, None, None, False, 0, None, None, c.byref(s), c.byref(p)):
    sys.exit('setup did not start')
shots = []
try:
    end = time.time() + 45
    while time.time() < end and len(shots) < 7:
        time.sleep(.5)
        top = [h for h in windows() if text(h).startswith(('Setup', 'Steam Nativefier', 'Exit')) and len(windows(h)) > 3]
        if not top:
            continue
        time.sleep(.6)
        shots.append(photo(top[0]))
        btn = {text(h).replace('&', ''): h for h in windows(top[0])}
        for name in sys.argv[2:]:  # the name of an extra: untick it
            if name in btn and not name.startswith('--'):
                u.PostMessageW(btn[name], 0xF5, 0, 0)
                time.sleep(.3)
        go = btn.get('Next')
        if text(go or 0) == '' and btn.get('Finish'):
            break
        if not go and '--install' in sys.argv:
            go = btn.get('Install')
        if not go or not u.IsWindowEnabled(go):
            break
        u.PostMessageW(go, 0xF5, 0, 0)
finally:
    subprocess.run(['taskkill', '/T', '/F', '/PID', str(p.pid)], capture_output=True)
    un = os.path.expandvars(r'%LOCALAPPDATA%\Programs\Steam Nativefier\unins000.exe')
    if '--install' in sys.argv and os.path.exists(un):  # the installer's own entry in Windows goes again (it points at the made-up folder)
        subprocess.run([un, '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'])
req = os.path.join(TEMP, 'millennium', 'plugins', 'dev.hudock.gamepageenhancer', 'install_request.json')
if '--install' in sys.argv:
    print('asked for:', open(req).read() if os.path.exists(req) else 'nothing')
W, H = max(i.width for i in shots), max(i.height for i in shots)
o = Image.new('RGB', (W * 2 + 10, (H + 10) * ((len(shots) + 1) // 2)), (90, 90, 90))
for n, i in enumerate(shots):
    o.paste(i, (n % 2 * (W + 10), n // 2 * (H + 10)))
o.save(sys.argv[1])
print(len(shots), 'pages', shots[0].size)
