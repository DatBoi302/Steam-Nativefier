"""Builds Docs/mockups/stylizer-v2-b2.html: the layout-B second pass + the fan-stack prototype, one file with every image inlined.
Reads the delivered preview cards (Docs/Delivery/VHS-Cover-Generator/preview-cards) and the sample covers in Docs/mockups/stylizer-v2/.
  python build_b2.py
"""
import base64, io, json, os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
DOCS = os.path.normpath(os.path.join(HERE, '..', '..'))
CARDS = os.path.join(DOCS, 'Delivery', 'VHS-Cover-Generator', 'preview-cards')
SAMPLES = os.path.join(DOCS, 'mockups', 'stylizer-v2')
OUT = os.path.join(DOCS, 'mockups', 'stylizer-v2-b2.html')
GAME = 'Stalker2'          # every family card uses the same game + seed, so the only difference is the style

man = json.load(open(os.path.join(CARDS, 'manifest.json'), encoding='utf-8'))['cards']
fams = {c['family']: c for c in man if c['kind'] == 'family'}
groups = [c for c in man if c['kind'] == 'group']

imgs = {}
def put(key, path, w=300, q=78):
    im = Image.open(path).convert('RGB')
    if im.width != w:
        im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
    b = io.BytesIO(); im.save(b, 'JPEG', quality=q, subsampling=0 if False else 2, optimize=True)
    imgs[key] = 'data:image/jpeg;base64,' + base64.b64encode(b.getvalue()).decode()

for cid in ('pristine', 'average', 'poor', 'all'):
    put('wear/' + cid, os.path.join(CARDS, 'wear', 'poster', cid + '.jpg'))
for cid in ('clean', 'balanced', 'loaded', 'all'):
    put('busy/' + cid, os.path.join(CARDS, 'busy', cid + '.jpg'))
for f in fams:
    put('fam/' + f, os.path.join(CARDS, 'families', f, GAME + '.jpg'))
for i in range(1, 13):
    put(f'cv{i}', os.path.join(SAMPLES, f'cv{i}.jpg'), q=80)

# pieces: the sample game's logo / key art / capsule (Helldivers 2, from the Styler corpus; only used as thumbnails in the mock-up)
NAMED = 'D:/Code Projects/Steam Plugins/Artworks VHS Stylizer/Docs/Corpus/named/553850'
def put_png(key, path, w):
    im = Image.open(path).convert('RGBA'); im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
    b = io.BytesIO(); im.save(b, 'PNG', optimize=True); imgs[key] = 'data:image/png;base64,' + base64.b64encode(b.getvalue()).decode()
if os.path.exists(NAMED):
    put_png('asset/logo', NAMED + '/logo.png', 300)
    put('asset/hero', NAMED + '/hero.jpg', w=520, q=74)
    put('asset/capsule', NAMED + '/capsule.jpg', w=200, q=76)

opt = json.load(open(os.path.join(CARDS, '..', 'docs', 'options.sample.json'), encoding='utf-8'))
assert opt['version'] >= '2.0.3', 'refresh the Delivery: the mock-up reads the 2.0.2 schema'

# option previews (preview-cards/options/<field>/<value>.jpg): one small card per option value, same game + seed, only the option changes
om = json.load(open(os.path.join(CARDS, 'options-manifest.json'), encoding='utf-8'))
optprev = {}
for f, d in om.items():
    optprev[f] = dict(family=d['family'], note=d.get('note', ''), values=list(d['values'].keys()))
    for v, x in d['values'].items():
        put(f'opt/{f}/{v}', os.path.join(CARDS, x['thumb']), w=200, q=74)

# which families print which store field (docs/DATA-PER-FAMILY.md, measured by the engine agent)
perfam = {}
for line in open(os.path.join(CARDS, '..', 'docs', 'DATA-PER-FAMILY.md'), encoding='utf-8'):
    if line.startswith('| ') and '(`' in line:
        cells = [c.strip() for c in line.strip().strip('|').split('|')]
        fam = cells[0].split('(`')[1].split('`)')[0]
        perfam[fam] = [h for h, c in zip(('subtitle', 'developer', 'publisher', 'year', 'tags', 'rating', 'score', 'badge', 'tagline', 'runtime'), cells[1:]) if c == 'x']

quick = {k: v for k, v in json.load(open(os.path.join(CARDS, '..', 'presets.json'), encoding='utf-8')).items() if not k.startswith('_')}
data = dict(
    groups=[dict(id=g['id'].split('/')[-1], label=g['label'], fams=g['pool']['families']) for g in groups],
    fams={f: c['label'] for f, c in fams.items()},
    imgs=imgs,
    lists={k: opt[k] for k in ('profiles', 'labels', 'grounds', 'stripes')},
    schema=opt['schema'], optprev=optprev, perfam=perfam, quick=quick, version=opt['version'],
)
src = open(os.path.join(HERE, 'b2_template.html'), encoding='utf-8').read()
html = src.replace('/*__DATA__*/null', json.dumps(data, ensure_ascii=False, separators=(',', ':')))
open(OUT, 'w', encoding='utf-8').write(html)
print(OUT, round(len(html) / 1e6, 2), 'MB', len(imgs), 'images')
