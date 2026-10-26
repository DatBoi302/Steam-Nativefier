"""Showcase recorder: films the live Steam window (compositor frames over CDP) while a scenario runs, then writes MP4 / WebM / GIF with ffmpeg.

    from record import Recorder
    with Recorder('art-studio-morph') as rec:       # starts filming
        ...drive Steam (real mouse input, see the millennium-plugin-dev skill: scripts/cdp_drive.py)...
    # leaving the block stops, then writes <out>/<name>.mp4 and <name>.gif

Frames carry their own timestamps, so a slow scenario step does not speed the film up. Needs Steam running with Millennium -dev (CDP on 127.0.0.1:8080)
and ffmpeg on PATH. The clips are throwaway drafts: nothing here touches the user's data.
"""
import asyncio, base64, json, os, shutil, subprocess, tempfile, threading, time, urllib.request

import websockets


class Recorder:
    def __init__(self, name, out=None, fps=30, scale=1280, quality=82, gif=True, webm=False):
        self.name, self.fps, self.scale, self.quality, self.gif, self.webm = name, fps, scale, quality, gif, webm
        self.out = out or os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
        os.makedirs(self.out, exist_ok=True)
        self.tmp = tempfile.mkdtemp(prefix='gpe-rec-')
        self.frames = []  # (timestamp, path)
        self._stop = threading.Event()

    # ---- filming (own thread, own connection) -------------------------------------------------------
    def _run(self):
        asyncio.run(self._film())

    async def _film(self):
        t = json.load(urllib.request.urlopen('http://127.0.0.1:8080/json', timeout=10))
        page = next(x for x in t if x['title'] == 'Steam' and x['type'] == 'page')
        async with websockets.connect(page['webSocketDebuggerUrl'], max_size=100_000_000) as ws:
            await ws.send(json.dumps({'id': 1, 'method': 'Page.startScreencast', 'params': {'format': 'jpeg', 'quality': self.quality, 'everyNthFrame': 1}}))
            self._ready.set()
            n = 0
            while not self._stop.is_set():
                try:
                    msg = json.loads(await asyncio.wait_for(ws.recv(), 0.25))
                except asyncio.TimeoutError:
                    continue
                if msg.get('method') != 'Page.screencastFrame':
                    continue
                p = msg['params']
                await ws.send(json.dumps({'id': 1000 + n, 'method': 'Page.screencastFrameAck', 'params': {'sessionId': p['sessionId']}}))
                path = os.path.join(self.tmp, f'{n:06d}.jpg')
                with open(path, 'wb') as f:
                    f.write(base64.b64decode(p['data']))
                self.frames.append((p['metadata']['timestamp'], path))
                n += 1
            await ws.send(json.dumps({'id': 2, 'method': 'Page.stopScreencast'}))

    def __enter__(self):
        self._ready = threading.Event()
        self._th = threading.Thread(target=self._run, daemon=True)
        self._th.start()
        self._ready.wait(10)
        time.sleep(0.4)
        return self

    def __exit__(self, *exc):
        time.sleep(0.5)
        self._stop.set()
        self._th.join(5)
        try:
            if exc[0] is None:
                self.encode()
        finally:
            shutil.rmtree(self.tmp, ignore_errors=True)

    # ---- encoding ------------------------------------------------------------------------------------
    def encode(self):
        if len(self.frames) < 2:
            raise RuntimeError('no frames were captured')
        lst = os.path.join(self.tmp, 'frames.txt')
        with open(lst, 'w') as f:
            for i, (ts, p) in enumerate(self.frames):
                dur = (self.frames[i + 1][0] - ts) if i + 1 < len(self.frames) else 0.04
                f.write(f"file '{p.replace(chr(92), '/')}'\nduration {max(0.001, dur):.4f}\n")
            f.write(f"file '{self.frames[-1][1].replace(chr(92), '/')}'\n")
        vf = f'fps={self.fps},scale={self.scale}:-2:flags=lanczos'
        base = os.path.join(self.out, self.name)
        run = lambda a: subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', *a], check=True)
        run(['-f', 'concat', '-safe', '0', '-i', lst, '-vf', vf + ',format=yuv420p', '-c:v', 'libx264', '-crf', '23', '-preset', 'medium', '-movflags', '+faststart', base + '.mp4'])
        if self.webm:
            run(['-i', base + '.mp4', '-c:v', 'libvpx-vp9', '-crf', '34', '-b:v', '0', base + '.webm'])
        if self.gif:
            pal = os.path.join(self.tmp, 'pal.png')
            gv = f'fps=15,scale={min(self.scale, 900)}:-2:flags=lanczos'
            run(['-i', base + '.mp4', '-vf', gv + ',palettegen=stats_mode=diff', pal])
            run(['-i', base + '.mp4', '-i', pal, '-lavfi', gv + '[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=4', base + '.gif'])
        secs = self.frames[-1][0] - self.frames[0][0]
        print(f'{self.name}: {len(self.frames)} frames, {secs:.1f}s -> {base}.mp4' + (' + .gif' if self.gif else ''))
