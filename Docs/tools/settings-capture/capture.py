"""Capture the plugin's CURRENT settings page (Millennium panel) as the foundation for the settings overhaul.

Opens the page over CDP, walks every tab with real clicks, writes per tab: screenshots (top + scrolled), and a row inventory
(section title, row label, help text, controls, Steam/Non-Steam scope switch) into <out>/inventory.json.
Needs Steam running with Millennium -dev (CDP :8080) and `pip install websockets`.

    python capture.py [out_dir]        default out_dir = ../../mockups/settings-v1/capture
"""
import json, os, sys
sys.path.insert(0, os.path.expanduser(r'~\.claude\skills\millennium-plugin-dev\scripts'))
from cdp_drive import Drive
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from scrub import scrub

PLUGIN = 'dev.hudock.gamepageenhancer'
out = sys.argv[1] if len(sys.argv) > 1 else os.path.normpath(os.path.join(os.path.dirname(__file__), '..', '..', 'mockups', 'settings-v1', 'capture'))
os.makedirs(out, exist_ok=True)
d = Drive(out_dir=out)

# the Millennium plugin page is an overlay: open it from SharedJSContext
d.ev(f"window.MILLENNIUM_API.openQuickAccess({{plugin: '{PLUGIN}'}}); await sleep(2500); return 1")
tabs = d.ev("return [...doc.querySelectorAll('.gpe-settings-root .gpe-tabstrip-btn')].map(e => e.textContent.trim())")
print('tabs', tabs)

ROWS_JS = """
const root = doc.querySelector('.gpe-settings-root');
const rows = [];
let section = '';
root.querySelectorAll('.gpe-sect, .gpe-setrow').forEach(n => {
  if (n.classList.contains('gpe-sect')) { section = n.textContent.trim(); return; }
  const lines = n.innerText.split('\\n').map(s => s.trim()).filter(Boolean);
  const ctl = [];
  n.querySelectorAll('input, select, textarea, [role=switch], [role=slider], button').forEach(c => {
    ctl.push((c.getAttribute('role') || c.tagName.toLowerCase()) + (c.type ? ':' + c.type : '') + (c.textContent && c.tagName === 'BUTTON' ? '=' + c.textContent.trim().slice(0, 24) : ''));
  });
  rows.push({section, label: lines[0] || '', text: lines.slice(1).join(' | ').slice(0, 300), help: (n.getAttribute('data-help') || '').slice(0, 300), controls: ctl});
});
return rows;
"""
SCROLLER = """
let e = doc.querySelector('.gpe-settings-root'); while (e && !(e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY))) e = e.parentElement;
return e;
"""

inv = {}
for i, t in enumerate(tabs):
    d.ev(f"const b = [...doc.querySelectorAll('.gpe-settings-root .gpe-tabstrip-btn')][{i}]; b.scrollIntoView({{block:'nearest'}}); return 1")
    d.click_el('.gpe-settings-root .gpe-tabstrip-btn', i, wait=1.2)
    d.sleep(1.5)
    safe = ''.join(c if c.isalnum() else '_' for c in t)
    d.shot(f'{i:02d}_{safe}_top.png')
    rows = d.ev(ROWS_JS)
    open(os.path.join(out, f'tab_{i}.html'), 'w', encoding='utf-8').write(scrub(d.ev("return doc.querySelector('.gpe-settings-root').outerHTML")))
    inv[t] = rows
    # scrolled shots (the page scrolls inside an overlay)
    n = d.ev("let e = (() => {" + SCROLLER + "})(); if (!e) return 0; e.scrollTop = 0; return Math.ceil(e.scrollHeight / Math.max(1, e.clientHeight))")
    for k in range(1, min(int(n or 1), 6)):
        d.ev("let e = (() => {" + SCROLLER + "})(); e.scrollTop = e.clientHeight * %d * 0.9; return 1" % k)
        d.sleep(0.5)
        d.shot(f'{i:02d}_{safe}_{k}.png')
    d.ev("let e = (() => {" + SCROLLER + "})(); if (e) e.scrollTop = 0; return 1")
    print(t, len(rows), 'rows,', n, 'screens')

json.dump(inv, open(os.path.join(out, 'inventory.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
print('wrote', os.path.join(out, 'inventory.json'))
