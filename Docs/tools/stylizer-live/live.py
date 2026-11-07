"""Live test driver for the Stylizer v2 window (Steam must run with -dev: start `SteamDev.lnk` in the repo root; CDP on 127.0.0.1:8080).
Uses the millennium-plugin-dev skill's cdp_drive.py (real, trusted mouse input in the library window). Every test uses a THROWAWAY non-Steam shortcut.

  python live.py open            # make the throwaway shortcut (id kept in %TEMP%/gpe_live_id.txt), open the studio on Stylize (HELLDIVERS 2 as the picture source)
  python live.py shot NAME       # screenshot of the Steam window -> %TEMP%/gpe_live_NAME.png
  python live.py click SELECTOR [N]   # real click on the centre of the Nth match (library document)
  python live.py key NAME        # trusted key press (Escape, Enter, ArrowRight, Home, ...)
  python live.py ev "js"         # JS (statements, may `return`); `w` = library window, `doc` = its document, `sleep(ms)`
  python live.py close           # close the studio, remove the shortcut, sweep the drafts

Useful selectors: .gv2 .rtabs [data-t="tune"], .gv2 .stk[data-k="wear"|"busy"], .gv2 .stk[data-g="all"|"retail-classic"...], .gv2-ov .fo[data-id="poor"],
.gv2 .btn.gen (Generate), .gv2 .btn.dice (Surprise), .gv2 .acts .btn.pri (Apply), .gst-ogrid .gst-cv (covers).
NOTE: `d.ev` runs in SharedJSContext: its `document` is NOT the library's (use `doc`); a key / click test must go through real input (`key`, `click`).
The first render takes ~30 s after `open` (4 Stylizer processes, 12 covers).
"""
import json, os, sys, tempfile
sys.path.insert(0, os.path.expanduser(r'~\.claude\skills\millennium-plugin-dev\scripts'))
from cdp_drive import Drive

TMP = tempfile.gettempdir()
IDF = os.path.join(TMP, 'gpe_live_id.txt')
d = Drive(out_dir=TMP)
cmd = sys.argv[1] if len(sys.argv) > 1 else 'open'
sid = open(IDF).read().strip() if os.path.exists(IDF) else ''

if cmd == 'open':
    sid = d.ev("return await SteamClient.Apps.AddShortcut('GPE v2 test', 'C:\\\\Windows\\\\System32\\\\notepad.exe', 'C:\\\\Windows\\\\System32', '')")
    open(IDF, 'w').write(str(sid))
    d.ev(f"SteamUIStore.Navigate('/library/app/{sid}'); return 1")
    d.sleep(5)
    d.ev(f"globalThis.__gpeSgdb.open({{appid: {sid}, real: 553850, name: 'HELLDIVERS 2', native: false, slot: 'capsule', mode: 'style'}}); await sleep(3500); return 1")
    print('opened on shortcut', sid)
elif cmd == 'shot':
    d.shot('gpe_live_' + sys.argv[2] + '.png')
    print(os.path.join(TMP, 'gpe_live_' + sys.argv[2] + '.png'))
elif cmd == 'click':
    d.click_el(sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 0)
elif cmd == 'key':
    d.key(sys.argv[2])
elif cmd == 'ev':
    print(json.dumps(d.ev(sys.argv[2]), ensure_ascii=True))
elif cmd == 'close':
    d.ev(f"""
globalThis.__gpeSgdb.close(); await sleep(600);
try {{ const k = 'gpe-stylized-v1'; const o = JSON.parse(localStorage.getItem(k) || '{{}}'); delete o['{sid}']; localStorage.setItem(k, JSON.stringify(o)); }} catch (e) {{}}
if ('{sid}') await SteamClient.Apps.RemoveShortcut({sid});
await Millennium.callServerMethod('dev.hudock.gamepageenhancer', 'vhs_clean', {{ a1: 'c_' }});
return 1;
""")
    if os.path.exists(IDF):
        os.remove(IDF)
    print('closed, shortcut removed')
