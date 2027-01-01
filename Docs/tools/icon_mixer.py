"""Writes assets/Icon-Mixer.html: every part of the icon (icon.py) to mix, with small sizes and export."""
import base64, gzip, json, os, re
from concurrent.futures import ProcessPoolExecutor
from icon import icon, fade, grid, pattern, CAPS, COLOURS, DEPTH, FADES, PATTERNS, PLATES, SIZE

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'assets', 'Icon-Mixer.html')
CORNERS = {'open': dict(ends='run'), 'opentop': dict(ends='run', only_top=True), 'blend': dict(ends='merge'), 'cut': dict(ends='merge', join='mitre'), 'pixelblend': dict(ends='merge', join='pixel'),
           'even': dict(ends='merge', join='even'), 'evenpixel': dict(ends='merge', join='evenpixel'),
           'loop': dict(ends='loop'), 'loopcut': dict(ends='loop', join='mitre'), 'looppixel': dict(ends='loop', join='pixel'),
           'loopeven': dict(ends='loop', join='even'), 'loopevenpixel': dict(ends='loop', join='evenpixel')}
ENDS = ('edge', 'pixels', *CAPS)
SIZES = {'100': 1, '95': .95, '91': .91, '82': .82}
NAMES = dict(
    corners=dict(open='Open (no merge)', blend='Merge, color blend', cut='Merge, straight cut', pixelblend='Merge, pixel blend', even='Merge, even blend', evenpixel='Merge, even pixel blend',
                 loop='Loop, color blend', loopcut='Loop, straight cut', looppixel='Loop, pixel blend', loopeven='Loop, even blend', loopevenpixel='Loop, even pixel blend'),
    ends=dict(edge='Run off the edge', pixels='Pixel fade', round='Round', flat='Flat', slant='Slanted', bevel='Beveled'),
    count={str(n): f'{n} across' for n in range(3, 8)},
    style=dict(a='Random A', b='Random B', c='Random C', d='Random D', e='Random E', f='Random F', dither='Solid squares, thinning out', shrink='Shrinking squares', bars='Slices'),
    colour=dict(flat='Flat', final='Your Final', alt='Your ALT', deep='Deeper blue', steam='Steam gray and blue', warm='Warm sand', mint='Mint', navy='Navy S (for white)',
                ember='Ember', sunset='Sunset', tape='Tape (pink and cyan)', violet='Violet', forest='Forest', citrus='Citrus', gold='Gold and iron', copper='Copper and patina',
                candy='Candy', pocket='Pocket console', amber='Amber screen', cherry='Cherry', mono='Black and white', lagoon='Lagoon', aurora='Aurora'),
    depth=dict(flat='None', final='Your Final', side='Light from the side', raised='Raised', high='High above', float='Raised and high', thick='Thick letters', groove='Set in a groove'),
    plate=dict(none='None (letter logo)', night='Night (your ALT)', final='Your Final', steam='Steam blue', graphite='Graphite', dusk='Dusk', pine='Pine', plum='Plum', coal='Coal',
               moss='Moss', bronze='Bronze', ink='Ink', cream='Cream', sky='Sky', rose='Rose'),
    pattern=dict(plain='Plain', split='Two tones along the N', band='Bands along the N', pixels='Pixel corner', grid='Blueprint grid', tracks='Echo lines', scan='Scan lines',
                 dots='Growing dots', steps='Stacked sheets', rays='Rays'))


def one(a):
    c, e, dep, sz, pl = a
    return '|'.join((c, e, dep, sz, 'p' if pl else 'n')), icon(depth=dep, plate_='night' if pl else None, size=SIZES[sz], cap=e, **CORNERS[c])


if __name__ == '__main__':
    jobs = []
    for c in CORNERS:
        for e in (('flat',) if c.startswith('loop') else ENDS[1:] if c == 'opentop' else ENDS):
            jobs += [(c, e, dp, sz, pl) for dp in DEPTH for pl in (True, False) for sz in SIZES]
    with ProcessPoolExecutor(6) as ex:
        marks = dict(ex.map(one, jobs, chunksize=8))
    pool, seen = [], {}

    def short(m):
        if m[1] not in seen:
            seen[m[1]] = len(pool); pool.append(m[1])
        return f' d="@{seen[m[1]]}"'
    marks = {k: re.sub(r' d="([^"]+)"', short, v) for k, v in marks.items()}
    fades = {f'{n}|{s}|{z}|{w}': fade(n, (SIZE / SIZES[z] - SIZE) / 2, s, w) for n in range(3, 8) for s in FADES for z in SIZES for w in ('all', 'low', 'high')}
    grids = {f'{n}|{s}|{z}|{w}': grid(n, (SIZE / SIZES[z] - SIZE) / 2, s, w) for n in range(3, 8) for s in FADES for z in SIZES for w in ('all', 'low', 'high')}
    data = dict(marks=marks, pool=pool, fades=fades, grids=grids, plates=PLATES, patterns={p: pattern(p, 'ACCENT') for p in PATTERNS}, colours=COLOURS, names=NAMES)
    for k, have in (('colour', COLOURS), ('depth', DEPTH), ('pattern', PATTERNS), ('style', FADES), ('corners', CORNERS), ('ends', ENDS)):
        assert set(NAMES[k]) == set(have) - {'opentop'}, k
    assert set(NAMES['plate']) - {'none'} == set(PLATES)
    raw = json.dumps(data, separators=(',', ':')).encode()
    page = open(os.path.join(HERE, 'icon_mixer.html'), encoding='utf8').read()
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    open(OUT, 'w', encoding='utf8').write(page.replace('/*MOTION*/', open(os.path.join(HERE, 'icon_motion.js'), encoding='utf8').read()).replace('/*DATA*/', base64.b64encode(gzip.compress(raw, 9)).decode()))
    print(len(marks), 'marks', len(raw) // 1024, 'KB raw,', os.path.getsize(OUT) // 1024, 'KB')
