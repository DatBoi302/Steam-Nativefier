"""Puts a mix of the icon mixer where the icon is used. Every place keeps its own mix in assets/icon/places.json, its drawing next to it.

The mixer's Deploy button calls deploy(); `python Docs/tools/icon_deploy.py` writes everything again from what is stored
(after a change to icon_motion.js, for example)."""
import base64, io, json, os, re, subprocess, sys
from PIL import Image
from icon import NX, SY, SW, NW, letters, d, box, unary_union

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(ROOT, 'assets', 'icon')
FRONT = os.path.join(ROOT, 'plugins', 'game-page-enhancer', 'frontend')
BOOK = os.path.join(OUT, 'places.json')
# place: (name, what it shows, is it part of the plugin, can it move there)
PLACES = {
    'about': ('About page', 'plays the intro, then moves on clicks', True, True),
    'modules': ('Overview, modules entry', 'still; plays the intro once after an update', True, True),
    'settings': ('Settings, top left corner', 'still; the letters lift while the mouse is on it', True, True),
    'other': ('Millennium card and emulator window', 'still', True, False),
    'readme': ('README', 'the intro as a moving picture', False, False),
    'installer': ('Installer and .exe icon', 'still, a plainer drawing in the smallest sizes', False, False),
}


def book():
    return json.load(open(BOOK, encoding='utf8')) if os.path.exists(BOOK) else {}


def read(name):
    return open(os.path.join(OUT, name + '.svg'), encoding='utf8').read()


def picture(name, px):
    r = subprocess.run(['resvg', '-w', str(px), os.path.join(OUT, name + '.svg'), '-c'], check=True, capture_output=True)
    return Image.open(io.BytesIO(r.stdout)).convert('RGBA')


def webp(name, px):
    b = io.BytesIO()
    picture(name, px).save(b, 'WEBP', quality=92, method=6)
    return 'data:image/webp;base64,' + base64.b64encode(b.getvalue()).decode()


def lean(svg):
    """The drawing without what only drawing programs read."""
    svg = re.sub(r' (inkscape:\w+|serif:\w+|xmlns:\w+)="[^"]*"', '', svg)
    return re.sub(r'<title>.*?</title>|\n', '', svg)


def glyph():
    """The one-colour sign for small places: plain letters with a gap where one line passes under the other."""
    s, n, over = letters('run', 0, 'round')
    gap, on_top = 15, s.intersection(over)
    s2 = s.difference(n.difference(over).buffer(gap, join_style=2))
    n2 = n.difference(on_top.buffer(gap, join_style=2))
    return d(unary_union([s2, on_top])) + d(n2)


def plugin():
    have, names, lines = book(), {}, []

    def const(value):
        if value not in names:
            names[value] = f'p{len(names)}'
            lines.append(f'const {names[value]} = {json.dumps(value)};')
        return names[value]
    still, live = [], []
    for place, (_, _, inside, moves) in PLACES.items():
        if not inside or place not in have:
            continue
        still.append(f'	{place}: {const(webp(place, 160))},')
        if moves:
            live.append(f'	{place}: {{ ...{json.dumps(have[place]["live"], separators=(",", ":"))}, svg: {const(lean(read(place)))} }},')
    head = '/** Written by Docs/tools/icon_deploy.py (the Deploy button of the icon mixer). Do not edit: the next deploy replaces it. */\n'
    with open(os.path.join(FRONT, 'brandIcons.ts'), 'w', encoding='utf8', newline='\n') as h:
        h.write(head + '\n'.join(lines) + '\n\n/** A picture for each place. */\nexport const STILL: Record<string, string> = {\n' + '\n'.join(still)
                + '\n};\n\n/** What brandMotion.ts needs to move the icon there. */\nexport const LIVE: Record<string, any> = {\n' + '\n'.join(live)
                + f'\n}};\n\n/** One colour, 0 0 512 512. */\nexport const GLYPH = {json.dumps(glyph())};\n')
    js = open(os.path.join(HERE, 'icon_motion.js'), encoding='utf8').read()
    with open(os.path.join(FRONT, 'brandMotion.ts'), 'w', encoding='utf8', newline='\n') as h:
        h.write('// @ts-nocheck\n' + head.replace('Written by', 'A copy of Docs/tools/icon_motion.js, written by') + js + '\nexport { iconPlayer, motion };\n')


def readme():
    code = book()['readme']['code']
    subprocess.run([sys.executable, os.path.join(HERE, 'icon_film.py'), 'readme', code, 'intro', '--size', '256', '--clear', '--out', OUT, '--hold', '9000'], check=True, capture_output=True)
    f = os.path.join(ROOT, 'README.md')
    t = open(f, encoding='utf8', newline='').read()
    new = re.sub(r'<img src="assets/[^"]*" width="\d+"', '<img src="assets/icon/readme.webp" width="128"', t, count=1)
    if new != t:
        open(f, 'w', encoding='utf8', newline='').write(new)


def installer():
    small = [16, 20, 24, 32]
    ims = [picture('installer-small' if s in small else 'installer', s) for s in (256, 128, 64, 48, 40, *small[::-1])]
    ims[0].save(os.path.join(ROOT, 'installer', 'steam-nativefier.ico'), sizes=[i.size for i in ims], append_images=ims[1:])
    picture('installer', 512).save(os.path.join(OUT, 'installer.png'), optimize=True)
    subprocess.run([sys.executable, os.path.join(ROOT, 'installer', 'art', 'make_art.py')], check=True, capture_output=True)


def deploy(places, code, svg, small, live):
    """Returns the files' groups that were written. Raises when a place is unknown or the drawing is none."""
    if not places or set(places) - set(PLACES):
        raise ValueError('unknown place')
    if not (svg.startswith('<svg') and small.startswith('<svg')) or re.search(r'<script|\son\w+=|href=', svg + small):
        raise ValueError('not a drawing of the mixer')
    os.makedirs(OUT, exist_ok=True)
    have = book()
    for p in places:
        for name, text in ((p, svg), *([(p + '-small', small)] if p == 'installer' else [])):
            with open(os.path.join(OUT, name + '.svg'), 'w', encoding='utf8', newline='\n') as h:
                h.write(text)
        old = have.get(p, {}).get('code')
        have[p] = dict(code=code, before=old if old and old != code else have.get(p, {}).get('before'), live=live)
    with open(BOOK, 'w', encoding='utf8', newline='\n') as h:
        json.dump({p: have[p] for p in PLACES if p in have}, h, indent=1)
    write(places)


def write(places):
    if any(PLACES[p][2] for p in places):
        plugin()
    if 'readme' in places:
        readme()
    if 'installer' in places:
        installer()


if __name__ == '__main__':
    write(list(book()))
    print('written again:', ', '.join(book()))
