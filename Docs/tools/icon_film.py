"""Saves an animation of the mixer page as an animated WebP and a GIF.

    python Docs/tools/icon_film.py NAME "MIX CODE" [intro|lift|apart|layers] [--size 512] [--fps 30]

The mix code is the text the mixer shows. Files go to Docs/Delivery/icon-films. The background is the mixer's dark grey unless --clear is given (WebP only)."""
import argparse, io, os, pathlib
from PIL import Image
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = os.path.join(HERE, '..', '..', 'assets', 'Icon-Mixer.html')
DIR = os.path.join(HERE, '..', 'Delivery', 'icon-films')
a = argparse.ArgumentParser()
a.add_argument('name'); a.add_argument('code'); a.add_argument('what', nargs='?', default='intro')
a.add_argument('--size', type=int, default=512); a.add_argument('--fps', type=int, default=30); a.add_argument('--clear', action='store_true')
a.add_argument('--out', default=DIR); a.add_argument('--hold', type=int, default=2200)
a = a.parse_args()
LENGTH = {'intro': 2.7}.get(a.what, 1.05)
n = round(LENGTH * a.fps)
at = [i / n for i in range(n + 1)]
if a.what != 'intro':                                    # open, wait, close
    at += [1] * round(a.fps * .7) + at[::-1]
frames, seen = [], {}
with sync_playwright() as p:
    b = p.chromium.launch(channel='chrome')
    g = b.new_page(viewport=dict(width=1200, height=900), device_scale_factor=a.size / 512)
    g.goto(pathlib.Path(PAGE).resolve().as_uri())
    g.wait_for_selector('body[data-ready]')
    g.fill('#code', a.code)
    g.add_style_tag(content='body{background:%s!important}aside,.strip,#play,#set,#dep,section>div:not(#big){visibility:hidden}aside{background:none!important}' % ('transparent' if a.clear else '#1b1d21'))
    box = g.evaluate("(()=>{const r=document.querySelector('#big').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}})()")
    for t in at:
        if t not in seen:
            g.evaluate('([t,m])=>iconAt(t,m)', [t, None if a.what == 'intro' else a.what])
            seen[t] = Image.open(io.BytesIO(g.screenshot(clip=box, omit_background=a.clear))).convert('RGBA' if a.clear else 'RGB')
        frames.append(seen[t])
    b.close()
hold = [round(1000 / a.fps)] * len(frames)
hold[-1] = a.hold
os.makedirs(a.out, exist_ok=True)
out = os.path.join(a.out, a.name)
frames[0].save(out + '.webp', save_all=True, append_images=frames[1:], duration=hold, loop=0, quality=88, method=3)
if not a.clear:                                          # a GIF counts in 1/100 s: every other frame, one palette from the last picture
    pal = frames[-1].quantize(255)
    small = [f.quantize(palette=pal, dither=Image.Dither.NONE) for f in frames[::2]]
    small[0].save(out + '.gif', save_all=True, append_images=small[1:], duration=[round(2000 / a.fps / 10) * 10] * (len(small) - 1) + [2200], loop=0)
print(a.name, len(frames), 'frames', {e: os.path.getsize(out + e) // 1024 for e in ('.webp', '.gif') if os.path.exists(out + e)}, 'KB')
