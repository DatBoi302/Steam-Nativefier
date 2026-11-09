"""Capture the User Config Panel (the Setup window, its own popup) and export the plugin's injected CSS.

Writes into <out> (default ../../mockups/settings-v1/capture): setup_<n>.png, setup.html (DOM), gpe.css (every `.gpe-` / `.gsu`-style rule
found in the library window's stylesheets: the design tokens the settings page uses today).
"""
import asyncio, base64, json, os, sys, urllib.request
import websockets
sys.path.insert(0, os.path.expanduser(r'~\.claude\skills\millennium-plugin-dev\scripts'))
from cdp_drive import Drive
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from scrub import scrub

out = sys.argv[1] if len(sys.argv) > 1 else os.path.normpath(os.path.join(os.path.dirname(__file__), '..', '..', 'mockups', 'settings-v1', 'capture'))
os.makedirs(out, exist_ok=True)
d = Drive(out_dir=out)

# 1) the CSS the settings page uses today, from the library window
css = d.ev("""
const out = [];
for (const sh of doc.styleSheets) {
  let rules; try { rules = sh.cssRules; } catch (e) { continue; }
  for (const r of rules) { const t = r.cssText; if (/\\.gpe-/.test(t) && !/\\.gst-|\\.gv2/.test(t)) out.push(t); }
}
return out.join('\\n');
""")
open(os.path.join(out, 'gpe.css'), 'w', encoding='utf-8').write(css or '')
print('gpe.css', len(css or ''), 'bytes')

# 2) the Setup window: an overlay host inside the library window (not a popup)
d.click(300, 600, wait=1.0)  # dismiss the Millennium plugin page if it is still open
d.ev("window.__gpeSetup.open(); await sleep(2500); return 1")
if not d.ev("return !!doc.querySelector('.gpe-setup-host')"):
    sys.exit('setup window did not open')
d.shot('setup_0.png')
open(os.path.join(out, 'setup.html'), 'w', encoding='utf-8').write(scrub(d.ev("return doc.querySelector('.gpe-setup-host').outerHTML")))
for k in range(1, 4):
    d.ev("const h = doc.querySelector('.gpe-setup-host'); for (const e of h.querySelectorAll('*')) if (e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY)) e.scrollTop = e.clientHeight * %d * 0.9; return 1" % k)
    d.sleep(0.5)
    d.shot(f'setup_{k}.png')
d.ev("window.__gpeSetup.close(); return 1")
print('done')
