#!/usr/bin/env python3
"""README screenshots of the live Steam client, rerunnable whenever the UI changes.

    python Docs/tools/readme-shots/shoot.py            every shot in shots.json
    python Docs/tools/readme-shots/shoot.py game-page  only the named shots

Steam must run in dev mode (SteamDev.lnk: CDP on 127.0.0.1:8080) with its main window visible.

Each shot in shots.json:
    name     output file name (Docs/Images/readme/<name>.png)
    popup    g_PopupManager popup name of the window to shoot (default "SP Desktop_uid0", the library);
             a name ending in "*" matches the first popup whose name starts with the rest
    route    library route to open first (optional), e.g. /library/app/2425724265
    setup    JS run in SharedJSContext before the shot (optional); `d` is the window's document
    wait     seconds to wait after route + setup (default 2)
    clip     {"selector": css} (box of the first match), {"rect": [x, y, w, h]} in CSS px, or omitted (whole window)
    pad      extra CSS px around a selector clip (default 0)
    width    downscale the saved PNG to this width (default 1400)
    scale    render scale of the capture (default 1; 2 gives a sharp image of a small window such as a toast)
    mouse    [x, y]: move the pointer there before the shot (hover cards follow the pointer)
    cleanup  JS run after the shot (optional), same scope as setup

Before every shot the scrub (scrub.js) hides what must never appear in a public image: emulator brand names,
download-site link buttons, save paths with a Windows user name. Then every visible text node inside the clip is
checked against BANNED; a hit refuses to save and the shot fails.
"""
import asyncio
import base64
import io
import json
import re
import sys
import urllib.request
from pathlib import Path

import websockets
from PIL import Image

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[1] / "Images" / "readme"
CDP = "http://127.0.0.1:8080/json"
BANNED = r"gbe|goldberg|\bgse\b|codex|\brune\b|onlinefix|online-fix|ali213|skidrow|creamapi|cs\.rin|steamrip|igggames|1337x|fitgirl|dodi|users\\[^\\]+\\"


async def connect(title_pred):
    for t in json.load(urllib.request.urlopen(CDP, timeout=10)):
        if t["type"] == "page" and title_pred(t["title"]):
            return await websockets.connect(t["webSocketDebuggerUrl"], max_size=200_000_000)
    raise SystemExit("CDP target not found")


class Conn:
    def __init__(self, ws):
        self.ws, self.n = ws, 0

    async def call(self, method, params=None):
        self.n += 1
        i = self.n
        await self.ws.send(json.dumps({"id": i, "method": method, "params": params or {}}))
        while True:
            msg = json.loads(await asyncio.wait_for(self.ws.recv(), 30))
            if msg.get("id") == i:
                if "error" in msg:
                    raise RuntimeError(msg["error"])
                return msg["result"]

    async def js(self, expr):
        r = await self.call("Runtime.evaluate", {"expression": expr, "awaitPromise": True, "returnByValue": True})
        if r.get("exceptionDetails"):
            raise RuntimeError(r["exceptionDetails"].get("exception", {}).get("description", r["exceptionDetails"]))
        return r["result"].get("value")


def popup_expr(popup):
    """JS that resolves the shot's popup window into `w` / `d`."""
    if popup.endswith("*"):
        pre = json.dumps(popup[:-1])
        find = f"[...g_PopupManager.m_mapPopups].find(([k]) => k.startsWith({pre}))?.[1]"
    else:
        find = f"g_PopupManager.GetExistingPopup({json.dumps(popup)})"
    return f"const P = {find}; if (!P) throw new Error('popup not open: {popup}'); const w = P.window, d = w.document;"


async def shoot(shared, shot, scrub):
    name = shot["name"]
    popup = shot.get("popup", "SP Desktop_uid0")
    if shot.get("route"):
        await shared.js(f"SteamUIStore.Navigate({json.dumps(shot['route'])})")
        await asyncio.sleep(shot.get("routeWait", 9))
    if shot.get("setup"):
        # the popup may only exist after setup (a toast window): setup sees w / d as undefined then
        lazy = popup_expr(popup).replace("const P", "let P").replace("const w = P.window, d = w.document;", "let w = P?.window, d = w?.document;").replace("if (!P) throw", "if (false) throw")
        await shared.js(f"(async () => {{ {lazy} {shot['setup']} }})()")
    await asyncio.sleep(shot.get("wait", 2))
    pre = popup_expr(popup)
    title = await shared.js(f"(() => {{ {pre} return d.title; }})()")
    await shared.js(f"(() => {{ {pre} {scrub} }})()")
    clip = shot.get("clip") or {}
    rect = await shared.js(f"""(() => {{ {pre}
        const c = {json.dumps(clip)}, pad = {shot.get('pad', 0)};
        if (c.rect) return c.rect;
        if (c.selector) {{ const e = d.querySelector(c.selector); if (!e) return null; const r = e.getBoundingClientRect();
            return [Math.max(0, r.x - pad), Math.max(0, r.y - pad), Math.min(w.innerWidth, r.width + 2 * pad), Math.min(w.innerHeight, r.height + 2 * pad)]; }}
        return [0, 0, w.innerWidth, w.innerHeight]; }})()""")
    if not rect:
        raise RuntimeError(f"{name}: clip selector matched nothing")
    hits = await shared.js(f"""(() => {{ {pre}
        const re = new RegExp({json.dumps(BANNED)}, 'i'), [x, y, cw, ch] = {json.dumps(rect)}, out = [];
        const tw = d.createTreeWalker(d.body, NodeFilter.SHOW_TEXT);
        for (let n; (n = tw.nextNode()); ) {{
            if (!re.test(n.nodeValue)) continue;
            const el = n.parentElement, cs = el && w.getComputedStyle(el);
            if (!el || cs.visibility === 'hidden' || cs.opacity === '0') continue;
            const rng = d.createRange(); rng.selectNodeContents(n);
            for (const r of rng.getClientRects())
                if (r.width && r.height && r.right > x && r.left < x + cw && r.bottom > y && r.top < y + ch) {{ out.push(n.nodeValue.trim().slice(0, 80)); break; }}
        }}
        return out; }})()""")
    if hits:
        print(f"  REFUSED {name}: banned text visible: {hits}")
        return False
    ws = await connect(lambda t: t == title)
    async with ws:
        page = Conn(ws)
        if shot.get("mouse"):  # park the pointer (hover cards follow it)
            await page.call("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": shot["mouse"][0], "y": shot["mouse"][1]})
            await asyncio.sleep(0.6)
        r = await page.call("Page.captureScreenshot", {"format": "png", "captureBeyondViewport": False,
                                                      "clip": {"x": rect[0], "y": rect[1], "width": rect[2], "height": rect[3], "scale": shot.get("scale", 1)}})
    im = Image.open(io.BytesIO(base64.b64decode(r["data"])))
    width = shot.get("width", 1400)
    if im.width > width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f"{name}.png"
    im.save(path, optimize=True)
    print(f"  saved {path.relative_to(HERE.parents[2])} {im.width}x{im.height}")
    if shot.get("cleanup"):
        await shared.js(f"(async () => {{ {pre} {shot['cleanup']} }})()")
    return True


async def main(only):
    shots = json.loads((HERE / "shots.json").read_text(encoding="utf-8"))
    scrub = (HERE / "scrub.js").read_text(encoding="utf-8")
    ws = await connect(lambda t: t == "SharedJSContext")
    ok = True
    async with ws:
        shared = Conn(ws)
        for shot in shots:
            if only and shot["name"] not in only:
                continue
            print(shot["name"])
            try:
                ok &= await shoot(shared, shot, scrub)
            except Exception as e:  # one broken shot must not stop the rest
                print(f"  FAILED: {e}")
                ok = False
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    asyncio.run(main(set(sys.argv[1:])))
