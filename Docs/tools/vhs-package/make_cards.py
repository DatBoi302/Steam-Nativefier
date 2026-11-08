"""Builds the small picture set the Stylizer window shows (Wear / Busy / Style cards, option previews) from the engine's delivered preview cards.

  python make_cards.py [--source <...\\VHS-Cover-Generator>] [--out <folder>] [--keep <scratch folder for the 600x900 renders + contact sheets>]

Writes <out>\\vhs\\cards\\ : flat 300 px (200 px for options) JPGs plus `index.json`. pack.ps1 merges this folder into the add-on zip next to the engine,
so the plugin reads them from <plugin>/vhs/cards/ (backend/vhs.lua `cards`). About 3 MB for 141 pictures (the full-size cards are 80 MB and never shipped).

Option cards (opt/<field>/<value>.jpg):
  * most come straight from the engine author's delivered options/<field>/<value>.thumb.jpg (HellDivers 2, Collector / Poster ...), unchanged;
  * the controls listed in CASES are RENDERED here with the engine (<source>\\vhs\\vhs_sidecar.exe --batch) because the delivered cards of those controls
    looked (nearly) identical: wrong family, too small a change on the card, or a needed input (hero / tagline / studio / coloured logo) missing. Each case
    picks a family / game / base pins that DOES show the control and can crop (zoom) to the area the control changes, so the 200x300 card shows it.
    The result is deterministic for the same engine version (2.0.3). `crop` = (x, y, w) on the 600x900 render (h = 1.5 w), 'tiles' = stacked details, 'diff' = per value
    a zoom on what that value adds (stickers). The frontend needs nothing: the crop is baked into the picture.
"""
import argparse, io, json, os, re, shutil, subprocess, sys, tempfile
import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
ap = argparse.ArgumentParser()
ap.add_argument('--source', default=os.path.normpath(os.path.join(HERE, '..', '..', 'Delivery', 'VHS-Cover-Generator')))
ap.add_argument('--out', default=os.path.join(HERE, 'out'))
ap.add_argument('--keep', default='', help='folder to keep the 600x900 renders and a contact sheet per rendered control (review only)')
ap.add_argument('--only', nargs='*', help='render only these CASES (review only; the index is still written)')
a = ap.parse_args()

CARDS = os.path.join(a.source, 'preview-cards')
DEST = os.path.join(a.out, 'vhs', 'cards')
EXE = os.path.join(a.source, 'vhs', 'vhs_sidecar.exe')
os.makedirs(DEST, exist_ok=True)
for f in os.listdir(DEST):
    os.remove(os.path.join(DEST, f))
GAME = 'Stalker2'  # every family card is the same game + seed, so the only difference is the style

files = {}   # key -> file name
sets = {'look': [], 'options': []}


def save(key, im, w, q, group):
    im = im.convert('RGB')
    if im.width != w:
        im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
    name = re.sub(r'[^A-Za-z0-9_.-]', '_', key.replace('/', '__')) + '.jpg'
    im.save(os.path.join(DEST, name), 'JPEG', quality=q, optimize=True)
    files[key] = name
    sets[group].append(key)


def put(key, src, w, q, group):
    save(key, Image.open(src), w, q, group)


# ---------------------------------------------------------------------------------------------------------------------------------------------------------
# rendered option cards
# ---------------------------------------------------------------------------------------------------------------------------------------------------------
BASE = dict(profile='mint', wear=.3, tear=False, cutout='none', labels=[], busy=0.)   # what every delivered option card pins (mint 0.3, no stickers)
NAMED = os.path.join(a.source, 'docs', 'Corpus', 'named', '553850')
EXA = os.path.join(a.source, 'examples', 'assets')
OPT = os.path.join(CARDS, 'options')
LABELS_META = dict(rating='PEGI 16', score='89|CRITIC SCORE', badge='4 PLAYERS', year='2025')


def tmpdir():
    d = a.keep or tempfile.mkdtemp(prefix='vhs_cards_')
    os.makedirs(d, exist_ok=True)
    return d


WORK = None


def prepare_assets():
    """HellDivers 2 inputs: the corpus capsule / hero / logo, the community icon cut out of the delivered 'icon' card (the Steam client's own icon is a different 32 px picture),
    and a blue-tinted copy of the logo (stand-in for a coloured logo, so logo_mode shows what it recolours)."""
    d = os.path.join(WORK, 'assets'); os.makedirs(d, exist_ok=True)
    hd = {}
    hd['capsule'] = os.path.join(NAMED, 'capsule.jpg')
    hero = os.path.join(d, 'hero.jpg'); Image.open(os.path.join(NAMED, 'hero.jpg')).convert('RGB').resize((1920, 620), Image.LANCZOS).save(hero, quality=90); hd['hero'] = hero
    hd['logo'] = os.path.join(NAMED, 'logo.png')
    c = Image.open(os.path.join(OPT, 'emblem_src', 'icon.jpg')).convert('RGB').crop((28, 26, 92, 90)).resize((256, 256), Image.LANCZOS)
    m = Image.new('L', (256, 256), 0); ImageDraw.Draw(m).ellipse((8, 8, 248, 248), fill=255)
    bg = Image.new('RGB', (256, 256), (10, 10, 10)); bg.paste(c, (0, 0), m)
    icon = os.path.join(d, 'icon.jpg'); bg.resize((184, 184), Image.LANCZOS).save(icon, quality=92); hd['icon'] = icon
    lg = np.asarray(Image.open(hd['logo']).convert('RGBA')).astype(float)
    lum = (lg[..., :3].mean(-1) / 255)[..., None]
    lg[..., :3] = np.clip(np.array([60, 150, 235.])[None, None, :] * lum, 0, 255)
    ylogo = os.path.join(d, 'logo_blue.png'); Image.fromarray(lg.astype('uint8'), 'RGBA').save(ylogo); hd['logo_blue'] = ylogo
    hd['meta'] = dict(title='HELLDIVERS 2', dev='Arrowhead Game Studios', publisher='PlayStation Publishing LLC', year='2024',
                      tags=['Third-Person Shooter', 'Online Co-Op', 'PvE', 'Multiplayer', 'Shooter'], badge='', slogan='', rating='', emblem='', subtitle='', score='',
                      catno='HD-3850', runtime='125 MIN', appid=553850,
                      all_tags=json.load(open(os.path.join(a.source, 'docs', 'Corpus', 'named', 'meta', '553850_tags.json'), encoding='utf-8')))
    games = {'HD2': hd}
    for g in ('Palia', 'TheFinals'):
        p = os.path.join(EXA, g)
        games[g] = dict(capsule=os.path.join(p, 'capsule.png'), hero=os.path.join(p, 'hero.jpg'), logo=os.path.join(p, 'logo.png'), icon=os.path.join(p, 'icon.jpg'),
                        meta=json.load(open(os.path.join(p, 'meta.json'), encoding='utf-8')))
    return games


# field -> dict(game, family, base (pins applied to every value of the control), meta (store-data overrides), logo (asset key), seed (added to the game's appid),
#               pin (value -> pins; default {field: value}), crop, note)
TF = lambda v: v == 'on'
CASES = {
    # --- collector: needs the hero picture (grade, lockup), a coloured logo (logo_mode), an icon (emblem_src) ...
    'grade': dict(game='Palia', family='collector', base=dict(art_source='hero'), crop=(130, 180, 420),
                  note='shown on Palia (a game with a hero picture and strong colours); the grade only works with the wide hero art (art_source = hero); zoomed on the artwork'),
    'spine_hue': dict(game='Palia', family='collector', base=dict(spine_style='art'), crop=(0, 360, 300),
                      note='shown on Palia with spine_style = art (the control only does anything then on collector); zoomed on the spine'),
    'logo_mode': dict(game='HD2', family='collector', logo='logo_blue', crop=(150, 10, 300),
                      note='a coloured (blue) logo stands in for the real one so the recolouring shows; zoomed on the logo. Auto lets the engine pick'),
    'lockup': dict(game='HD2', family='collector', base=dict(art_source='hero'), meta=dict(slogan='For Super Earth', dev='Arrowhead'), crop=(190, 0, 320),
                   note='needs the hero art; the card game has a short tagline and studio name; zoomed under the logo'),
    'emblem_src': dict(game='HD2', family='collector', crop=(10, 10, 150),
                       note='zoomed on the round emblem at the top of the spine; Auto picks the game icon whenever one exists, so it is the same picture as Icon'),
    'frame_style': dict(game='HD2', family='collector', crop=(120, 0, 110), note='zoomed on the top-left corner of the frame round the key art'),
    'spine_thumb': dict(game='HD2', family='collector', crop=(0, 150, 360), note='zoomed on the spine'),
    'cutout': dict(game='HD2', family='collector', crop='tiles', tiles=[(360, 450, 240, 180), (0, 780, 160, 120)],
                   note='two details: the notch in the front edge (top) and the arch at the bottom of the spine (bottom)'),
    # --- poster
    'spine': dict(game='HD2', family='poster', crop=(0, 30, 300), note='zoomed on the spine'),
    'tear': dict(game='HD2', family='poster', base=dict(profile='basement', wear=2.3), seed=1, crop=(450, 480, 150),
                 note='basement wear 2.3; a tear is a small bite at an edge, so the card is a zoom on the edge where this seed tears'),
    # --- other families
    'labels': dict(game='HD2', family='noir', base=dict(profile='rental', wear=.5), meta=LABELS_META, crop='diff', pin=lambda v: dict(labels=[v]),
                   note='one sticker type per card, zoomed on that sticker; shown on Noir because Poster draws no Tape sticker'),
    'profile': dict(game='HD2', family='noir', base=dict(wear=1.5), note='wear amount fixed at 1.5; only the wear style changes'),
    'spine_match': dict(game='HD2', family='frostlabel', note='shown on Frost Label, where the spine colour follows the face or stands apart very visibly'),
    'strip': dict(game='HD2', family='overprint', crop=(0, 480, 200), note='zoomed on the strip behind the vertical title'),
    'round_window': dict(game='HD2', family='rental', crop=(390, 450, 200), pin=lambda v: dict(round_window=TF(v)), note='zoomed on a corner of the picture window'),
    'art_fx': dict(game='HD2', family='overprint', note='shown on Overprint, where the art fills the front'),
    'logo_title': dict(game='HD2', family='overprint', pin=lambda v: dict(logo_title=TF(v)), note='shown on Overprint: real logo or the typeset title'),
    'ground': dict(game='HD2', family='sleeve', note='shown on Sleeve'),
}
for _f in ('spine_thumb',):
    CASES[_f]['pin'] = lambda v: dict(spine_thumb=TF(v))
CASES['tear']['pin'] = lambda v: dict(tear=TF(v))


def render_cases(om, only=None):
    games = prepare_assets()
    jobs, plan = [], {}
    for field, c in CASES.items():
        if only and field not in only:
            continue
        g = games[c['game']]
        meta = {**g['meta'], **c.get('meta', {})}
        assets = {k: g[k] for k in ('hero', 'icon') if g.get(k)}
        assets['logo'] = g[c.get('logo', 'logo')]
        pin = c.get('pin') or (lambda v, f=field: {f: v})
        for v in om[field]['values']:
            st = {'family': c['family'], 'pin': True, **BASE, **c.get('base', {}), **pin(v)}
            jobs.append(dict(id=f'{field}__{v}', capsule=g['capsule'], out=os.path.join(WORK, 'r', f'{field}__{v}.png'), seed=int(meta['appid']) + c.get('seed', 0), meta=meta, assets=assets, style=st))
        if c.get('crop') == 'diff':   # the reference: same card with no sticker at all
            st = {'family': c['family'], 'pin': True, **BASE, **c.get('base', {}), 'labels': []}
            jobs.append(dict(id=f'{field}__ref', capsule=g['capsule'], out=os.path.join(WORK, 'r', f'{field}__ref.png'), seed=int(meta['appid']) + c.get('seed', 0), meta=meta, assets=assets, style=st))
    os.makedirs(os.path.join(WORK, 'r'), exist_ok=True)
    jp, rp = os.path.join(WORK, 'jobs.json'), os.path.join(WORK, 'res.json')
    json.dump(jobs, open(jp, 'w', encoding='utf-8'))
    subprocess.run([EXE, '--batch', jp, '--result', rp, '--workers', '4'], check=True, capture_output=True)
    bad = [x for x in json.load(open(rp, encoding='utf-8')) if not x['ok']]
    if bad:
        raise SystemExit('engine failed: ' + json.dumps(bad)[:600])


def crop_at(im, x, y, w):
    return im.crop((x, y, x + w, y + int(round(w * 1.5)))).resize((200, 300), Image.LANCZOS)


def card_for(field, v, c):
    im = Image.open(os.path.join(WORK, 'r', f'{field}__{v}.png')).convert('RGB')
    cr = c.get('crop')
    if cr is None:
        return im.resize((200, 300), Image.LANCZOS)
    if cr == 'tiles':
        out = Image.new('RGB', (200, 300), (255, 255, 255))
        for i, (x, y, w, h) in enumerate(c['tiles']):
            out.paste(im.crop((x, y, x + w, y + h)).resize((200, 148), Image.LANCZOS), (0, i * 152))
        return out
    if cr == 'diff':
        ref = Image.open(os.path.join(WORK, 'r', f'{field}__ref.png')).convert('RGB')
        d = np.abs(np.asarray(im, float) - np.asarray(ref, float)).max(-1) > 25
        ys, xs = np.where(d)
        if not len(xs):
            return im.resize((200, 300), Image.LANCZOS)
        w = int(min(600, max(130, (xs.max() - xs.min()) * 1.7, (ys.max() - ys.min()) * 1.7)))
        x = int(min(max((xs.min() + xs.max()) / 2 - w / 2, 0), 600 - w)); y = int(min(max((ys.min() + ys.max()) / 2 - w * .75, 0), 900 - int(w * 1.5)))
        return crop_at(im, x, y, w)
    return crop_at(im, *cr)


def mad(x, y):
    f = lambda im: np.asarray(im.convert('RGB').resize((100, 150), Image.LANCZOS), dtype=np.float32)
    return float(np.abs(f(x) - f(y)).mean())


# ---------------------------------------------------------------------------------------------------------------------------------------------------------
for cid in ('pristine', 'average', 'poor', 'all'):
    put('wear/' + cid, os.path.join(CARDS, 'wear', 'poster', cid + '.jpg'), 300, 78, 'look')
for cid in ('clean', 'balanced', 'loaded', 'all'):
    put('busy/' + cid, os.path.join(CARDS, 'busy', cid + '.jpg'), 300, 78, 'look')
for f in sorted(os.listdir(os.path.join(CARDS, 'families'))):
    src = os.path.join(CARDS, 'families', f, GAME + '.jpg')
    if os.path.exists(src):
        put('fam/' + f, src, 300, 78, 'look')

om = json.load(open(os.path.join(CARDS, 'options-manifest.json'), encoding='utf-8'))
WORK = tmpdir()
render_cases(om, a.only)
optprev = {}
for field, d in om.items():
    c = CASES.get(field)
    if c and (not a.only or field in a.only):
        optprev[field] = dict(family=c['family'], note=c['note'], values=list(d['values'].keys()))
        cards = {v: card_for(field, v, c) for v in d['values']}
        full = {v: Image.open(os.path.join(WORK, 'r', f'{field}__{v}.png')) for v in d['values']}
        if 'auto' in cards:       # Auto is by definition one of the explicit values on this card; say which, so the window can mark it
            twin = [v for v in cards if v != 'auto' and mad(full['auto'], full[v]) < 2]
            if twin:
                optprev[field]['auto_is'] = twin[0]
        for v, im in cards.items():
            save(f'opt/{field}/{v}', im, 200, 74, 'options')
        if a.keep:
            S = Image.new('RGB', (200 * len(cards), 300), 'white')
            for i, im in enumerate(cards.values()):
                S.paste(im, (200 * i, 0))
            S.save(os.path.join(a.keep, f'sheet_{field}.png'))
    else:
        optprev[field] = dict(family=d['family'], note=d.get('note', ''), values=list(d['values'].keys()))
        for v, x in d['values'].items():
            put(f'opt/{field}/{v}', os.path.join(CARDS, x['thumb']), 200, 74, 'options')
if not a.keep:
    shutil.rmtree(WORK, ignore_errors=True)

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
