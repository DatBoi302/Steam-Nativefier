"""Every settings page: what changes on the screen when the move begins and when it comes to rest. hops.py [@1.25] [PAGE ...]   @ = another UI scale of Steam, put back at the end   (the pictures of the ends go to Docs/Delivery/hops/)"""
import io, base64, os, sys
sys.path.insert(0, '.agents/tools')
import themelab as lab
from PIL import Image, ImageChops

ALL = ['layout', 'menus', 'notif', 'launch', 'stores.stores', 'stores.acc', 'inst', 'lib.games', 'lib.add', 'art', 'emu.prof', 'emu.egames', 'data', 'about', 'dev']
OUT = 'Docs/Delivery/hops'
HOLD = """const V=D.defaultView;const E=V.Element.prototype;V.__A??=E.animate;V.__h=[];
E.animate=function(f,o){const a=V.__A.call(this,f,o);if(o&&o.id==='gpe-move'){a.pause();a.currentTime=0.001;V.__h.push(a)}return a};
__gpeSettings.open('%s');await W(330);return V.__h.length"""
# not longer: moves.ts ends every move by itself after 1070 ms, and from then on the rest would be compared with itself (it was, for a day)
END = "const V=D.defaultView;for(const a of V.__h){const t=a.effect.getComputedTiming();a.currentTime=t.endTime-(t.duration<300?0.001:12)}await W(130);return 1"
HELD = "return D.defaultView.__h.every(a=>a.playState==='paused')?1:0"
LET = "const V=D.defaultView;V.Element.prototype.animate=V.__A;for(const a of V.__h)a.play();await W(700);return 1"


def grab():
    r = lab.win.call('Page.captureScreenshot', 12, format='png')
    return Image.open(io.BytesIO(base64.b64decode(r['data']))).convert('RGB')


def diff(a, b):
    d = ImageChops.difference(a.crop(box), b.crop(box)).convert('L').point(lambda v: 255 if v > 24 else 0)
    return d.histogram()[255], d.getbbox()


args = [a for a in sys.argv[1:] if a[0] != '@']
dpr = next((float(a[1:]) for a in sys.argv[1:] if a[0] == '@'), 0)
SCALE = "settingsStore.GetClientSetting('accessibility_desktop_ui_scale')"
was = lab.js(f"return {SCALE}[0]")
if dpr:  # Steam's own setting (Accessibility), the only true way: an emulated size is laid on top of it. Steam puts it back by itself should this script die
    lab.js(f"globalThis.__hops=setTimeout(()=>{SCALE}[1]({was}),110000);{SCALE}[1]({dpr});await W(2500);return 1")
lab.js("__gpeSettings.open('home');await W(1500);return 1")
box = tuple(lab.js("const b=D.querySelector('.gw-body').getBoundingClientRect(),z=D.defaultView.devicePixelRatio;return JSON.stringify([Math.ceil(b.x*z),Math.ceil(b.y*z),Math.floor(b.right*z),Math.floor(b.bottom*z)])"))
os.makedirs(OUT, exist_ok=True)
bad = 0
try:
    for t in args or ALL:
        rest = grab()
        n = lab.js(HOLD % t)
        start = grab()
        lab.js(END)
        end = grab()
        if lab.js(HELD) != 1:
            sys.exit('too slow: the move was over before its end was photographed')
        lab.js(LET)
        done, own = grab(), None
        own = grab()
        b, e = diff(rest, start), diff(end, done)
        bad += max(b[0], e[0]) > 300
        print(f'{t:14} {n:3} parts  begin {b[0]:6} {b[1] or ""}  rest {e[0]:6} {e[1] or ""}  by itself {diff(done, own)[0]}')
        for what, d, one, two in (('begin', b, rest, start), ('rest', e, end, done)):
            if d[0] <= 300:
                continue
            x0, y0, x1, y1 = d[1]
            cut = (box[0] + x0, box[1] + y0, box[0] + min(x1, x0 + 500), box[1] + min(y1, y0 + 300))
            S = Image.new('RGB', ((cut[2] - cut[0]) * 2 + 10, cut[3] - cut[1]))
            S.paste(one.crop(cut), (0, 0)), S.paste(two.crop(cut), (cut[2] - cut[0] + 10, 0))
            S.save(f'{OUT}/{t}-{what}.png')
finally:
    lab.js("const V=D.defaultView;if(V.__A)V.Element.prototype.animate=V.__A;return 1")
    if dpr:
        print('scale back to', round(lab.js(f"clearTimeout(__hops);{SCALE}[1]({was});await W(1500);return {SCALE}[0]"), 3))
print('all pages come to rest where they were' if not bad else f'{bad} pages hop')
