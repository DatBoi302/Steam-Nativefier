"""Builds the small picture set the Stylizer window shows (Wear / Busy / Style cards, option previews) from the engine's delivered preview cards.

  python make_cards.py [--source <...\\VHS-Cover-Generator>] [--out <folder>]

Writes <out>\\vhs\\cards\\ : flat 300 px (200 px for options) JPGs plus `index.json`. pack.ps1 merges this folder into the add-on zip next to the engine,
so the plugin reads them from <plugin>/vhs/cards/ (backend/vhs.lua `cards`). About 3 MB for 141 pictures (the full-size cards are 80 MB and never shipped).
"""
import argparse, io, json, os, re, sys
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ap = argparse.ArgumentParser()
ap.add_argument('--source', default=os.path.normpath(os.path.join(HERE, '..', '..', 'Delivery', 'VHS-Cover-Generator')))
ap.add_argument('--out', default=os.path.join(HERE, 'out'))
a = ap.parse_args()

CARDS = os.path.join(a.source, 'preview-cards')
DEST = os.path.join(a.out, 'vhs', 'cards')
os.makedirs(DEST, exist_ok=True)
for f in os.listdir(DEST):
    os.remove(os.path.join(DEST, f))
GAME = 'Stalker2'  # every family card is the same game + seed, so the only difference is the style

files = {}   # key -> file name
sets = {'look': [], 'options': []}


def put(key, src, w, q, group):
    im = Image.open(src).convert('RGB')
    if im.width != w:
        im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
    name = re.sub(r'[^A-Za-z0-9_.-]', '_', key.replace('/', '__')) + '.jpg'
    im.save(os.path.join(DEST, name), 'JPEG', quality=q, optimize=True)
    files[key] = name
    sets[group].append(key)


for cid in ('pristine', 'average', 'poor', 'all'):
    put('wear/' + cid, os.path.join(CARDS, 'wear', 'poster', cid + '.jpg'), 300, 78, 'look')
for cid in ('clean', 'balanced', 'loaded', 'all'):
    put('busy/' + cid, os.path.join(CARDS, 'busy', cid + '.jpg'), 300, 78, 'look')
for f in sorted(os.listdir(os.path.join(CARDS, 'families'))):
    src = os.path.join(CARDS, 'families', f, GAME + '.jpg')
    if os.path.exists(src):
        put('fam/' + f, src, 300, 78, 'look')

om = json.load(open(os.path.join(CARDS, 'options-manifest.json'), encoding='utf-8'))
optprev = {}
for field, d in om.items():
    optprev[field] = dict(family=d['family'], note=d.get('note', ''), values=list(d['values'].keys()))
    for v, x in d['values'].items():
        put(f'opt/{field}/{v}', os.path.join(CARDS, x['thumb']), 200, 74, 'options')

# which families print which store field (docs/DATA-PER-FAMILY.md, measured by the engine author)
perfam = {}
for line in open(os.path.join(a.source, 'docs', 'DATA-PER-FAMILY.md'), encoding='utf-8'):
    if line.startswith('| ') and '(`' in line:
        cells = [c.strip() for c in line.strip().strip('|').split('|')]
        fam = cells[0].split('(`')[1].split('`)')[0]
        perfam[fam] = [h for h, c in zip(('subtitle', 'developer', 'publisher', 'year', 'tags', 'rating', 'score', 'badge', 'tagline', 'runtime'), cells[1:]) if c == 'x']

opt = json.load(open(os.path.join(a.source, 'docs', 'options.sample.json'), encoding='utf-8'))
index = dict(version=opt['version'], files=files, sets=sets, optprev=optprev, perfam=perfam)
json.dump(index, open(os.path.join(DEST, 'index.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
size = sum(os.path.getsize(os.path.join(DEST, f)) for f in os.listdir(DEST))
print(DEST, len(files), 'pictures', round(size / 1e6, 2), 'MB; engine', opt['version'])
