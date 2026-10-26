"""Draft clip of the art studio: tab morph, picking pictures, the fan, the Browse -> Stylize morph, covers, the compare card, the magnetic card.
Run with Steam open (CDP on 8080) and the plugin built:  python scenario_art_studio.py   -> out/art-studio.mp4 (+ a big .gif: use the mp4).
Uses the skill's real-input driver (millennium-plugin-dev/scripts/cdp_drive.py) and record.py next to this file."""
import os, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.expanduser('~/.claude/skills/millennium-plugin-dev/scripts'))
from cdp_drive import Drive
from record import Recorder



def open_studio(d, appid=979110, name='Space Haven'):
    """Opens the art studio on a game of the user's library (Space Haven by default)."""
    d.ev(f"SteamUIStore.Navigate('/library/app/{appid}')")
    d.sleep(5)
    d.ev("if (doc.querySelector('.gpe-st')) { __gpeSgdb.close(); await sleep(700); }")
    d.ev(f"__gpeSgdb.open({{ appid: {appid}, real: {appid}, name: {name!r}, native: true }}); await sleep(1200);")
    for _ in range(50):
        if d.ev("return doc.querySelectorAll('.gst-item').length") >= 6:
            break
        d.sleep(0.3)
    d.sleep(0.8)


d = Drive()
open_studio(d)
d.move(5, 700, 0.5)
out = os.path.join(HERE, 'out')
with Recorder('art-studio', out=out, fps=30, scale=1280) as rec:
    for i in (1, 2, 0):                       # the picture types: the quick morph
        d.click_el('.gst-hd2 .gst-tab', i, 1.1)
    d.move_el('.gst-item', 2, 0.7); d.move_el('.gst-item', 3, 0.7)
    d.click_el('.gst-item .gst-ckc', 1, 0.8)  # a first pick, then more: the fan
    d.click_el('.gst-item .gst-ckc', 3, 0.8)
    d.click_el('.gst-item .gst-ckc', 5, 1.2)
    x, y = d.ev("const b = [...doc.querySelectorAll('.gst-foot .gpe-btn')].find(b => /Stylize/.test(b.textContent)); const r = b.getBoundingClientRect(); return [r.left + r.width/2, r.top + r.height/2];")
    d.click(x, y, 1.0)                        # the long morph into Stylize
    d.sleep(1.2)
    for _ in range(3):                        # the pictures the covers are made from: click them into the pool
        d.click_el('[data-zone=spare] [data-pid]', 0, 0.6)
    d.click_el('.gst-gen', 0, 0.5)
    t0 = time.time()
    while time.time() - t0 < 40:
        if d.ev("return doc.querySelectorAll('.gst-cv:not(.sk):not(.bad)').length") >= 12: break
        d.sleep(0.5)
    d.sleep(1.0)
    d.click_el('.gst-cv', 4, 1.0)
    d.move_el('.gst-cmpb', 0, 1.6)            # the compare card
    d.move(700, 800, 0.8)
    d.move_el('.gst-cv', 7, 0.8)
    d.click(*d.center('.gst-cv .gst-zb', 7), 1.4)   # the magnetic card
    c = d.rect('.gst-mag')
    for fx, fy in [(0.15, 0.2), (0.85, 0.25), (0.8, 0.85), (0.2, 0.8), (0.5, 0.5)]:
        d.move(c[0] + c[2] * fx, c[1] + c[3] * fy, 0.7)
    d.mouse('mousePressed', c[0] + c[2] * 0.5, c[1] + c[3] * 0.5, 'left', 1, 1); d.sleep(0.15); d.mouse('mouseReleased', c[0] + c[2] * 0.5, c[1] + c[3] * 0.5, 'left', 0, 1)
    d.sleep(1.6)
    d.click(*d.center('.gst-mag-x'), 0.8)
d.ev("__gpeSgdb.close(); return 1;")
