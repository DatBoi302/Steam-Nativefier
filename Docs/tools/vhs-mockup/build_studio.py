"""Builds Docs/mockups/art-studio.html from studio.html + real covers rendered by render_samples.py.
   python Docs/tools/vhs-mockup/build_studio.py <samples_dir> [ARC-screenshot.png]"""
import base64, io, json, os, re, sys
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, '..', '..', 'mockups', 'art-studio.html'))
VHS = r'D:\Code Projects\Steam Plugins\Artworks VHS Stylizer'
GAL = os.path.join(VHS, 'Docs', 'Corpus', 'gallery', 'Hades')
CAPS = os.path.join(VHS, 'Docs', 'Corpus', 'capsules')
SP = os.path.abspath(sys.argv[1])
ARC = sys.argv[2] if len(sys.argv) > 2 else None


def uri(img, w, q=74):
    img = img.convert('RGB')
    img = img.resize((w, round(w * img.height / img.width)), Image.LANCZOS)
    b = io.BytesIO()
    img.save(b, 'JPEG', quality=q, optimize=True)
    return 'data:image/jpeg;base64,' + base64.b64encode(b.getvalue()).decode()


def load(p):
    return Image.open(p)


results = {}
for f in ('results.json',):
    p = os.path.join(SP, f)
    if os.path.exists(p):
        for r in json.load(open(p)):
            results[r['id']] = r.get('style') or {}

A = {'cap': {}, 'th': {}, 'fam': {}, 'sg': [], 'pv': {}}
R, ST = {}, {}
for k in ('own', 'sg1', 'sg2', 'sg3'):
    A[k] = uri(load(os.path.join(SP, f'base_{k}.jpg')), 300 if k == 'own' else 240)
A['cap'][1145360] = A['own']
A['th'][1145360] = uri(load(os.path.join(SP, 'base_own.jpg')), 40, 70)
A['sg'] = [A['sg1'], A['sg2']]

R['hades'], ST['hades'] = {}, {}
for k in ('own', 'sg1', 'sg2', 'sg3'):
    R['hades'][k], ST['hades'][k] = [], []
    for i in range(1, 13):
        if not os.path.exists(os.path.join(SP, f'hades_{k}_v{i}.png')):
            break
        R['hades'][k].append(uri(load(os.path.join(SP, f'hades_{k}_v{i}.png')), 230, 72))
        s = results.get(f'hades_{k}#{i}', {})
        ST['hades'][k].append({x: s.get(x) for x in ('family', 'profile', 'wear', 'spine', 'band', 'grade', 'ground', 'layout', 'spine_style', 'logo_mode', 'lockup', 'stripes', 'labels')})

# diversity: one gallery cover per family (also the preset fans)
seen, extra, extra_st = set(), [], []
for f in sorted(os.listdir(GAL)):
    m = re.match(r'(\d\d)_([a-z0-9]+)\.png$', f.split()[0])
    if not m:
        continue
    fam = m.group(2)
    im = load(os.path.join(GAL, f.split()[0]))
    if fam not in seen:
        seen.add(fam)
        A['fam'][fam] = uri(im, 90, 72)
R['hades']['extra'], ST['hades']['extra'] = extra, extra_st

for d in sorted(os.listdir(SP)):
    m = re.match(r'game(\d+)_v1\.png$', d)
    if not m:
        continue
    appid = int(m.group(1))
    key = f'g{appid}'
    N = [i for i in range(1, 13) if os.path.exists(os.path.join(SP, f'game{appid}_v{i}.png'))]
    R[key] = {'own': [uri(load(os.path.join(SP, f'game{appid}_v{i}.png')), 230, 72) for i in N]}
    ST[key] = {'own': [{x: results.get(f'g{appid}#{i}', {}).get(x) for x in ('family', 'profile', 'wear', 'spine', 'band', 'grade', 'ground', 'layout', 'spine_style', 'logo_mode', 'lockup', 'stripes', 'labels')} for i in N]}
    cp = os.path.join(CAPS, f'{appid}.jpg')
    A['cap'][appid] = uri(load(cp), 300)
    A['th'][appid] = uri(load(cp), 40, 70)

# curated style-vibe covers (three different games per preset stack, the download card fan)
PV = {'hk_horror': 'game367520_v3', 'ce_bars': 'game504230_v12', 'ds3_grid80': 'game374320_v6', 'ds3_noir': 'game374320_v4', 'sv_sunset': 'game413150_v2',
      'ce_rental': 'game504230_v2', 'sv_rental': 'game413150_v10', 'pt_rental': 'game620_v4', 'cl_euro': 'game1313140_v4', 'sv_paper': 'game413150_v3',
      'hk_poster': 'game367520_v2', 'ce_rbas': 'game504230_v4', 'pt_bars': 'game620_v1', 'ce_ribbon': 'game504230_v10', 'ce_wrap': 'game504230_v3',
      'ce_cspine': 'game504230_v1', 'tr_coll': 'game105600_v4', 'hd_coll': 'hades_own_v7', 'sv_over': 'game413150_v4'}
for k, f in PV.items():
    A['pv'][k] = uri(load(os.path.join(SP, f + '.png')), 170, 80)

if ARC and os.path.exists(ARC):  # the user's ARC Raiders screenshot: styled capsule + Steam's own (for the Game Artwork rule example)
    im = load(ARC).convert('RGB')
    A['arcvhs'] = uri(im.crop((50, 84, 297, 453)), 200, 80)
    A['arcoff'] = uri(im.crop((313, 84, 560, 453)), 200, 80)

html = open(os.path.join(HERE, 'studio.html'), encoding='utf-8').read()
html = html.replace('/*DATA*/{}', json.dumps({'A': A, 'R': R, 'ST': ST}))
os.makedirs(os.path.dirname(OUT), exist_ok=True)
open(OUT, 'w', encoding='utf-8').write(html)
print(OUT, round(os.path.getsize(OUT) / 1024), 'KB;', len(R), 'games;', len(A['fam']), 'family thumbs')
