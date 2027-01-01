"""The icon mixer with its Deploy button: python Docs/tools/icon_server.py (or double-click "assets/Icon Mixer.cmd").

Only this PC can reach it, and only the page it hands out can deploy (a random word in the page is checked)."""
import json, os, secrets, subprocess, sys, threading, webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import icon_deploy as dep

PORT = int(os.environ.get('ICON_PORT', 8791))
PAGE = os.path.join(dep.ROOT, 'assets', 'Icon-Mixer.html')
PARTS = [os.path.join(dep.HERE, f) for f in ('icon.py', 'icon_mixer.py', 'icon_mixer.html', 'icon_motion.js')]
KEY, busy = secrets.token_urlsafe(24), threading.Lock()


def state():
    have = dep.book()
    return dict(places=[dict(id=p, name=n, what=w, plugin=i, code=have.get(p, {}).get('code'), before=have.get(p, {}).get('before')) for p, (n, w, i, _) in dep.PLACES.items()])


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, body, kind='application/json'):
        body = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def ours(self):
        return self.headers.get('Host') in (f'127.0.0.1:{PORT}', f'localhost:{PORT}')

    def do_GET(self):
        if not self.ours():
            return self.send(403, {})
        path = self.path.split('?')[0]
        if path == '/':
            return self.send(200, open(PAGE, encoding='utf8').read().replace('/*KEY*/', KEY).encode(), 'text/html; charset=utf-8')
        name = path[len('/place/'):-len('.svg')] if path.startswith('/place/') and path.endswith('.svg') else None
        if name in dep.PLACES and os.path.exists(os.path.join(dep.OUT, name + '.svg')):
            return self.send(200, dep.read(name).encode(), 'image/svg+xml')
        self.send(200, state()) if path == '/state' else self.send(404, {})

    def do_POST(self):
        if not self.ours() or self.headers.get('X-Key') != KEY:
            return self.send(403, dict(error='Open the page again: it belongs to an older start of the mixer.'))
        size = int(self.headers.get('Content-Length') or 0)
        if size > 8_000_000:
            return self.send(413, dict(error='too big'))
        body = json.loads(self.rfile.read(size) or b'{}')
        if not busy.acquire(blocking=False):
            return self.send(409, dict(error='Still busy with the last one.'))
        try:
            if self.path == '/deploy':
                dep.deploy(body['places'], body['code'], body['svg'], body['small'], body['live'])
                print('deployed', ', '.join(body['places']), '|', body['code'], flush=True)
                self.send(200, state())
            elif self.path == '/reload':
                r = subprocess.run([sys.executable, os.path.join(dep.HERE, 'dev.py'), 'live'], cwd=dep.ROOT, capture_output=True, text=True, encoding='utf8', errors='replace')
                print('build and reload:', 'ok' if r.returncode == 0 else 'failed', flush=True)
                self.send(200 if r.returncode == 0 else 500, dict(ok=True) if r.returncode == 0 else dict(error=(r.stdout + r.stderr).strip()[-600:]))
            else:
                self.send(404, dict(error='unknown'))
        except subprocess.CalledProcessError as e:
            self.send(500, dict(error=((e.stderr or b'').decode('utf8', 'replace') if isinstance(e.stderr, bytes) else str(e))[-600:]))
        except Exception as e:
            self.send(500, dict(error=f'{type(e).__name__}: {e}'))
        finally:
            busy.release()


if __name__ == '__main__':
    if not os.path.exists(PAGE) or max(map(os.path.getmtime, PARTS)) > os.path.getmtime(PAGE):
        print('Building the mixer, about 20 seconds...', flush=True)
        subprocess.run([sys.executable, PARTS[1]], check=True)
    url = f'http://127.0.0.1:{PORT}/'
    try:
        server = ThreadingHTTPServer(('127.0.0.1', PORT), Handler)
    except OSError:
        print('The mixer is already running.')
        webbrowser.open(url)
        sys.exit()
    print(f'Icon mixer: {url}\nClose this window to stop it.', flush=True)
    if '--quiet' not in sys.argv:
        webbrowser.open(url)
    server.serve_forever()
