"""Renders the real sample covers the Art Studio mock-up shows, with the delivered sidecar (needs the VHS package on this PC).
Output: <out>/<base>_vN.png  -> consumed by build.py.   python render_samples.py <out_dir>"""
import json, os, subprocess, sys
from PIL import Image, ImageEnhance, ImageOps

VHS = r'D:\Code Projects\Steam Plugins\Artworks VHS Stylizer'
PKG = os.path.join(VHS, 'Delivery', 'VHS-Cover-Generator', 'vhs')
CORP = os.path.join(VHS, 'Docs', 'Corpus')
out = os.path.abspath(sys.argv[1])
os.makedirs(out, exist_ok=True)

cap = Image.open(os.path.join(CORP, 'capsules', '1145360.jpg')).convert('RGB')
w, h = cap.size
bases = {'own': cap}
bases['sg1'] = cap.crop((int(w * .06), int(h * .03), int(w * .94), int(h * .9))).resize((600, 900), Image.LANCZOS)
r, g, b = cap.split()
bases['sg2'] = Image.merge('RGB', (b, g, r))
bases['sg3'] = ImageEnhance.Contrast(ImageEnhance.Color(cap).enhance(.2)).enhance(1.3)
for k, im in bases.items():
    im.save(os.path.join(out, f'base_{k}.jpg'), quality=90)

hades_meta = dict(title='Hades', dev='Supergiant Games', publisher='Supergiant Games', year='2020', tags=['Action Roguelike', 'Roguelite'],
                  all_tags=['Action Roguelike', 'Roguelite', 'Indie', 'Hack and Slash'], rating='13+', score='93|CRITIC SCORE', appid=1145360)
assets = {}
for kind, f in (('logo', 'Hades_logo.png'), ('hero', 'Hades_hero.jpg')):
    p = os.path.join(CORP, 'ref55', f)
    if os.path.exists(p):
        assets[kind] = p

jobs = []
for k in bases:
    jobs.append(dict(id='hades_' + k, capsule=os.path.join(out, f'base_{k}.jpg'), out=os.path.join(out, f'hades_{k}.png'), seed=1145360, meta=hades_meta, assets=assets, variants=12))
GAMES = ((504230, 'Celeste', '2018', 'Maddy Makes Games'), (367520, 'Hollow Knight', '2017', 'Team Cherry'), (1313140, 'Cult of the Lamb', '2022', 'Massive Monster'),
         (374320, 'Dark Souls III', '2016', 'FromSoftware'), (413150, 'Stardew Valley', '2016', 'ConcernedApe'), (620, 'Portal 2', '2011', 'Valve'), (105600, 'Terraria', '2011', 'Re-Logic'))
only = set(sys.argv[2].split(',')) if len(sys.argv) > 2 else None
if only:
    jobs = []
for appid, name, year, dev in GAMES:
    if only is not None and str(appid) not in only:
        continue
    jobs.append(dict(id=f'g{appid}', capsule=os.path.join(CORP, 'capsules', f'{appid}.jpg'), out=os.path.join(out, f'game{appid}.png'), seed=appid,
                     meta=dict(title=name, dev=dev, publisher=dev, year=year, tags=['Indie', 'Action'], all_tags=['Indie', 'Action'], appid=appid), variants=12))
jf = os.path.join(out, 'jobs.json')
json.dump(jobs, open(jf, 'w'))
exe = os.path.join(PKG, 'vhs_sidecar.exe')
print(subprocess.run([exe, '--batch', jf, '--result', os.path.join(out, 'results.json'), '--progress', os.path.join(out, 'progress.json')], capture_output=True, text=True, creationflags=0x08000000))
res = json.load(open(os.path.join(out, 'results.json')))
print([(r.get('id'), r.get('ok'), r.get('error')) for r in res])
