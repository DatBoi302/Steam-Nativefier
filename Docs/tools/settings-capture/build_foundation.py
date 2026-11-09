"""Build Docs/mockups/settings-v1/index.html: the CURRENT settings UI as a static, clickable mock-up (the foundation for the overhaul).

Input  : the raw capture folder (capture.py + capture_setup.py): gpe.css, tab_0..7.html, setup.html. Run both capture scripts first.
Output : ../../mockups/settings-v1/index.html, one self-contained file (real DOM + the plugin's own CSS) with three pages:
         1. Millennium stub (the new, tiny plugin entry: Open Settings + info; DRAFT, not captured, designed here)
         2. Settings window (today's tabbed Millennium page, real rows, jelly tab bar)
         3. User Config Panel (today's Setup window, opens over the settings window)
Personal data is scrubbed (player name, backup paths, game titles in the emulator list are trimmed to a few rows).
"""
import os, re, sys
from bs4 import BeautifulSoup

here = os.path.dirname(os.path.abspath(__file__))
cap = os.path.normpath(os.path.join(here, '..', '..', 'mockups', 'settings-v1', 'capture'))
out = os.path.normpath(os.path.join(here, '..', '..', 'mockups', 'settings-v1', 'index.html'))
rd = lambda n: open(os.path.join(cap, n), encoding='utf-8').read()

css = rd('gpe.css')
setup = BeautifulSoup(rd('setup.html'), 'html.parser')
TABS = []
BODIES = []
for i in range(8):
    soup = BeautifulSoup(rd(f'tab_{i}.html'), 'html.parser')
    root = soup.select_one('.gpe-settings-root')
    kids = [c for c in root.children if getattr(c, 'name', None)]
    head = kids[0]
    if i == 0:
        TABS = [b.get_text(strip=True) for b in head.select('.gpe-tabstrip-btn')]
        search = head.select_one('.gpe-input-wrap')
        card = head.select_one('.gpe-row')
    body = ''.join(str(k) for k in kids[1:])
    bs = BeautifulSoup(body, 'html.parser')
    # keep the mock-up light: only a few rows of the long lists
    for n, row in enumerate(bs.select('.gpe-emu-tr')):
        if n >= 9:
            row.decompose()
            continue
        for el in row.select('.gpe-emu-game'):  # real titles and install folders are the user's library: anonymise
            el['title'] = 'D:/Games/Example Game/'
            el.string = f' Example Game {n}'
        cols = row.find_all('span', recursive=False)
        if n and len(cols) > 3 and cols[2].get_text(strip=True) not in ('—', ''):
            cols[2].string = 'Player'  # the name column holds repack tags in real data
    if i == 0:  # the games list is the user's own library: keep six anonymous cards
        cards = bs.select('.gpe-card')
        for n, c in enumerate(cards):
            if n >= 6:
                c.decompose()
                continue
            for im in c.select('img'):
                im.decompose()
            for t in c.find_all(string=True):
                v = t.strip()
                if not v or v in ('MATCHED', 'NOT INSTALLED', 'NO MATCH', 'Guess') or v.startswith('Game name'):
                    continue
                t.replace_with('000000' if v.isdigit() else f'Example Game {n + 1}')
            for inp in c.select('input'):
                inp['value'] = '000000' if inp.get('value') else ''
        for t in bs.find_all(string=re.compile(r'\d+ games')):
            t.replace_with('600 games · 240 matched · 360 without a match · 2 excluded')
    BODIES.append(str(bs))


def scrub(s: str) -> str:
    s = s.replace('DatBoi302', 'Player')
    s = re.sub(r'[A-Z]:\\\\?Steam[^"<]*', r'D:\\Backups\\Steam', s)
    return s


tabbtns = ''.join(f'<button type="button" role="tab" aria-selected="{"true" if k == 1 else "false"}" class="gpe-btn gpe-tabstrip-btn {"on" if k == 1 else ""}" data-tab="{k}">{t}</button>' for k, t in enumerate(TABS))
panes = ''.join(f'<div class="pane" data-pane="{k}" {"" if k == 1 else "hidden"}>{b}</div>' for k, b in enumerate(BODIES))
setup_dialog = str(setup.select_one('.gpe-setup'))

HTML = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Settings overhaul: foundation (current UI, v0)</title>
<style>
:root {{ --gpe-accent: #df600c; --SystemAccentColor: #df600c; }}
* {{ box-sizing: border-box; }}
html, body {{ margin: 0; height: 100%; background: #0b0b0c; color: #dfe3e8; font: 14px/1.35 "Motiva Sans", "Segoe UI", Arial, sans-serif; }}
/* mock-up chrome (not part of the plugin) */
.mk-bar {{ position: fixed; inset: 0 0 auto 0; height: 44px; z-index: 100; display: flex; align-items: center; gap: 8px; padding: 0 14px; background: #121214; border-bottom: 1px solid #26262a; font-size: 12px; }}
.mk-bar b {{ color: #9aa0a6; font-weight: 600; margin-right: 6px; }}
.mk-bar button {{ background: #1c1c20; color: #cfd3d8; border: 1px solid #2c2c32; border-radius: 6px; padding: 6px 12px; cursor: pointer; font: inherit; }}
.mk-bar button.on {{ border-color: var(--gpe-accent); color: #fff; }}
.mk-bar span {{ margin-left: auto; color: #6b7076; }}
.stage {{ position: fixed; inset: 44px 0 0 0; overflow: hidden; background: radial-gradient(1200px 700px at 30% 20%, #1d1d22, #0d0d0f); }}
.page {{ position: absolute; inset: 0; display: none; }}
.page.on {{ display: block; }}
.bgfake {{ position: absolute; inset: 0; background: repeating-linear-gradient(90deg, #17171a 0 150px, #131316 150px 160px); filter: blur(6px) brightness(.6); }}
/* 1: Millennium stub (draft) */
.mil {{ position: absolute; right: 0; top: 0; bottom: 0; width: 460px; background: #16171a; border-left: 1px solid #25262b; padding: 26px 28px; overflow: auto; }}
.mil h1 {{ font-size: 20px; margin: 0 0 4px; }}
.mil .sub {{ opacity: .6; font-size: 12px; margin-bottom: 22px; }}
.mil .big {{ width: 100%; height: 56px; font-size: 16px; font-weight: 700; border-radius: 8px; }}
.mil dl {{ margin: 22px 0 0; display: grid; grid-template-columns: 140px 1fr; row-gap: 9px; font-size: 13px; }}
.mil dt {{ opacity: .55; }} .mil dd {{ margin: 0; }}
.mil .note {{ margin-top: 26px; padding: 10px 12px; border: 1px dashed #3a3b42; border-radius: 6px; font-size: 12px; opacity: .7; }}
/* 2: settings window */
.win {{ position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(1100px, calc(100% - 60px)); height: calc(100% - 50px); display: flex; flex-direction: column; background: #151517; border: 1px solid #2a2b30; border-radius: 10px; box-shadow: 0 30px 80px rgba(0,0,0,.6); overflow: hidden; }}
.win-top {{ flex: 0 0 auto; display: flex; align-items: center; padding: 14px 18px; border-bottom: 1px solid rgba(255,255,255,.07); font-weight: 700; font-size: 16px; }}
.win-x {{ margin-left: auto; width: 30px; height: 30px; border: 0; background: transparent; color: #aaa; font-size: 18px; cursor: pointer; border-radius: 6px; }}
.win-x:hover {{ background: rgba(255,255,255,.08); color: #fff; }}
.win-head {{ flex: 0 0 auto; padding: 14px 18px 0; }}
.win-body {{ flex: 1 1 auto; overflow: auto; padding: 0 18px 24px; }}
.gpe-settings-root {{ width: auto !important; }}
[hidden] {{ display: none !important; }}
/* 3: the setup dialog opens over the settings window */
.over {{ position: absolute; inset: 0; z-index: 50; display: none; place-items: center; padding: 28px; background: rgba(12,12,12,.55); backdrop-filter: blur(10px) brightness(.7); }}
.over.on {{ display: grid; }}
{css}
</style></head><body>
<div class="mk-bar"><b>Settings overhaul · v0 foundation</b>
 <button data-page="mil">1 · Millennium stub (draft)</button>
 <button data-page="win" class="on">2 · Settings window (today)</button>
 <button data-page="cfg">3 · User Config Panel (today)</button>
 <span>Real captured rows and CSS; switches and tabs click. Nothing here is saved.</span></div>
<div class="stage">
 <div class="page" data-page="mil"><div class="bgfake"></div>
  <div class="mil"><h1>Steam Nativefier</h1><div class="sub">Plugin settings live in the plugin's own window.</div>
   <button type="button" class="gpe-btn primary big" data-open="win">Open Settings</button>
   <dl><dt>Version</dt><dd>1.0.0</dd><dt>Author</dt><dd>John Hudock</dd><dt>Modules</dt><dd>Stylizer: installed · Emulator tools: ready</dd><dt>Cache</dt><dd>214 MB (artwork, covers)</dd><dt>Last backup</dt><dd>Today, 03:12</dd></dl>
   <div class="note">Draft: what belongs here (stats, links, about text) is still open. Values are placeholders.</div></div></div>
 <div class="page on" data-page="win"><div class="bgfake"></div>
  <div class="win"><div class="win-top">Steam Nativefier<button class="win-x" title="Close">×</button></div>
   <div class="win-body"><div class="gpe-settings-root"><div class="win-head" style="padding:14px 0 8px">
     <div style="margin-bottom:8px;max-width:360px">{search}</div>
     <div class="gpe-row" style="margin:0 0 10px;padding:9px 12px;border:1px solid rgba(255,255,255,.1);border-radius:6px;background:rgba(255,255,255,.03);justify-content:space-between;gap:12px"><div><div style="font-weight:600">User Config Panel</div><div style="font-size:12px;opacity:.6;line-height:1.4">The roomy version of the main choices: how much runs by itself, where safe copies go, your name, API keys. The same switches as below.</div></div><button type="button" class="gpe-btn primary" data-open="cfg">Open</button></div>
     <div class="gpe-tabstrip" role="tablist"><span class="gpe-tabstrip-bar"></span>{tabbtns}</div></div>
    {panes}</div></div>
   <div class="over" id="over">{setup_dialog}</div></div></div>
</div>
<script>
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
function page(p) {{ $$('.mk-bar [data-page]').forEach(b => b.classList.toggle('on', b.dataset.page === (p === 'cfg' ? 'cfg' : p))); $$('.page').forEach(x => x.classList.toggle('on', x.dataset.page === (p === 'cfg' ? 'win' : p))); $('#over').classList.toggle('on', p === 'cfg'); }}
$$('.mk-bar [data-page]').forEach(b => b.onclick = () => page(b.dataset.page));
$$('[data-open]').forEach(b => b.onclick = () => page(b.dataset.open));
$('.gpe-setup .gpe-emu-page-x').onclick = () => page('win'); $('#over').onmousedown = e => {{ if (e.target.id === 'over') page('win'); }};
function bar(btn) {{ const b = $('.gpe-tabstrip-bar'); b.style.left = btn.offsetLeft + 'px'; b.style.width = btn.offsetWidth + 'px'; }}
function tab(k) {{ $$('.gpe-tabstrip-btn').forEach(b => {{ const on = +b.dataset.tab === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); if (on) bar(b); }}); $$('.pane').forEach(p => p.hidden = +p.dataset.pane !== k); $('.win-body').scrollTop = 0; }}
$$('.gpe-tabstrip-btn').forEach(b => b.onclick = () => tab(+b.dataset.tab));
document.addEventListener('click', e => {{ const s = e.target.closest('[role=switch]'); if (!s) return; const on = s.getAttribute('aria-checked') !== 'true'; s.setAttribute('aria-checked', on); s.style.background = on ? 'var(--gpe-accent)' : 'rgba(255,255,255,.08)'; s.firstElementChild.style.left = on ? '20px' : '2px'; }});
document.addEventListener('click', e => {{ const r = e.target.closest('.gpe-seg-btn'); if (!r) return; $$('.gpe-seg-btn', r.parentElement).forEach(x => {{ x.classList.toggle('on', x === r); x.setAttribute('aria-checked', x === r); }}); }});
document.addEventListener('keydown', e => {{ if (e.key === 'Escape') page('win'); }});
addEventListener('load', () => setTimeout(() => tab(1), 50));
</script></body></html>"""

HTML = scrub(HTML)
# last pass: long text lists (game titles joined together) and path tooltips are the user's library
_s = BeautifulSoup(HTML, 'html.parser')
for _e in _s.find_all(True):
    if _e.string and len(_e.string) > 800 and _e.name not in ('style', 'script'):
        _e.string = ' · '.join(f'Example Game {k}' for k in range(1, 9))
    _t = _e.get('title')
    if _t and ('(' in _t or '\\' in _t) and 'Example Game' not in _t:
        del _e['title']
_seen_parents = {}
for _a in _s.select('a[style*="cursor: pointer"]'):  # game lists of the health cards: link-like rows holding a title
    _p = _a.parent.parent
    _k = id(_p)
    _seen_parents[_k] = _seen_parents.get(_k, 0) + 1
    if _seen_parents[_k] > 6:
        _a.parent.decompose()
    else:
        _a.string = f'Example Game {_seen_parents[_k]}'
HTML = str(_s)
open(out, 'w', encoding='utf-8').write(HTML)
print('wrote', out, round(len(HTML) / 1024), 'KB')
