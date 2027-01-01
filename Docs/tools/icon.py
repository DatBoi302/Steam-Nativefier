"""Draws the Steam Nativefier icon as layered SVG: letters, weave, colours, depth, backplate and line ends are separate parts.

    from icon import icon, save
    save('name', out_dir, ends='merge', join='blend', cap='pixels', cells=5, colour='alt', depth='raised', plate_='night')

Only plain shapes and gradients (no filters, no masks), so every layer opens and stays editable in Affinity and Inkscape.
Sizes were measured on the owner's Steam-Nativefier_Final-512.png (now in assets/Deprecated); no file is read."""
import os, random, subprocess
from shapely.geometry import LineString, Point, Polygon, box
from shapely.affinity import scale as _scale, translate
from shapely.ops import unary_union

SIZE, SW, NW = 512, 53, 56                 # canvas, line width of the S, line width of the N
SY, NX = (99, 256, 413), (99, 413)         # the S's three bars, the N's two legs
TIP, FOOT = 38, 474                        # centres of the N's round points
Q = 24

# ---------------------------------------------------------------- letters


def arc(cx, cy, r, side):
    ring = Point(cx, cy).buffer(r + SW / 2, quad_segs=48).difference(Point(cx, cy).buffer(r - SW / 2, quad_segs=48))
    return ring.intersection(box(-99, 0, cx, 512) if side < 0 else box(cx, 0, 999, 512))


def bar(y, a, b):
    return box(a, y - SW / 2, b, y + SW / 2)


def leg(x, a, b):
    return box(x - NW / 2, a, x + NW / 2, b)


CAPS = ('round', 'flat', 'slant', 'bevel')


def tip(kind, x, y, dx, dy, w):
    """The last half width of a line that ends at x, y and runs in direction dx, dy."""
    h = w / 2
    px, py = -dy, dx
    at = lambda along, side: (x - dx * along + px * side, y - dy * along + py * side)
    if kind == 'round':
        return Point(*at(h, 0)).buffer(h, quad_segs=Q)
    if kind == 'slant':
        return Polygon([at(h + 1, -h), at(h, -h), at(0, h), at(h + 1, h)] if h else [])
    if kind == 'bevel':
        c = h * .45
        return Polygon([at(h + 1, -h), at(c, -h), at(0, c - h), at(0, h - c), at(c, h), at(h + 1, h)])
    return Polygon([at(h + 1, -h), at(0, -h), at(0, h), at(h + 1, h)])


def letters(ends, reach=0, cap=None, only_top=False):
    """S, N and the boxes where the S lies on top. ends: run | merge | loop. reach: how far open lines go past the canvas.
    cap: a plain end instead; it stops level with the letters' own outermost points, so all four sides line up.
    only_top: the two lower lines run off the edge all the same."""
    top, low = ends in ('merge', 'loop'), ends == 'loop'
    r = (SY[1] - SY[0]) / 2
    lo, hi = -reach, SIZE + reach
    caps_s, caps_n = [], []
    slo, shi, nlo, nhi = lo, hi, lo, hi
    if cap:
        a, b = 115.5 - r - SW / 2, 396.5 + r + SW / 2
        c, e = TIP - NW / 2, FOOT + NW / 2
        slo, shi, nlo, nhi = a + SW / 2, b - SW / 2, c + NW / 2, e - NW / 2
        if only_top:
            slo, nhi = lo, hi
        if not top:
            caps_s.append(tip(cap, b, SY[0], 1, 0, SW)); caps_n.append(tip(cap, NX[1], c, 0, -1, NW))
        if not low and not only_top:
            caps_s.append(tip(cap, a, SY[2], -1, 0, SW)); caps_n.append(tip(cap, NX[0], e, 0, 1, NW))
    s = [arc(115.5, SY[0] + r, r, -1), arc(396.5, SY[1] + r, r, 1), bar(SY[1], 115, 397),
         bar(SY[0], 115, NX[1] if top else shi), bar(SY[2], NX[0] if low else slo, 397), *caps_s]
    diag = LineString([(NX[0], TIP), (NX[1], FOOT)]).buffer(NW / 2, quad_segs=Q)
    n = [diag, leg(NX[0], TIP, SY[2] if low else nhi), leg(NX[1], SY[0] if top else nlo, FOOT), *caps_n]
    if top:
        n.append(Point(NX[1] + 1.5, SY[0]).buffer(SW / 2, quad_segs=Q).intersection(box(NX[1] - 28, 0, 512, SY[0] + 1)))
        n.append(box(NX[1] - 28, SY[0] - SW / 2, NX[1] + 1.5, SY[0] + 1))
    if low:
        n.append(Point(NX[0] - 1.5, SY[2]).buffer(SW / 2, quad_segs=Q).intersection(box(0, SY[2] - 1, NX[0] + 28, 512)))
        n.append(box(NX[0] - 1.5, SY[2] - 1, NX[0] + 28, SY[2] + SW / 2))
    over = [box(200, SY[1] - 40, 340, SY[1] + 40)]
    if not top:
        over.append(box(NX[1] - 40, SY[0] - 40, NX[1] + 40, SY[0] + 40))
    if not low:
        over.append(box(NX[0] - 40, SY[2] - 40, NX[0] + 40, SY[2] + 40))
    return unary_union(s), unary_union(n), unary_union(over)


def d(g):
    out = []
    for p in getattr(g, 'geoms', [g]):
        if p.geom_type != 'Polygon' or p.area < .4:
            continue
        for ring in [p.exterior, *p.interiors]:
            pts = list(ring.simplify(.04).coords)[:-1]
            out.append('M' + 'L'.join(f'{x:.1f} {y:.1f}' for x, y in pts) + 'Z')
    return ''.join(out)


def path(g, fill, extra='', name=''):
    s = d(g)
    n = f' inkscape:label="{name}"' if name else ''
    return f'<path{n} fill="{fill}" fill-rule="evenodd"{extra} d="{s}"/>' if s else ''


def layer(name, *body, show=True):
    body = ''.join(body)
    ident = name.lower().replace(' ', '-').replace('(', '').replace(')', '').replace(',', '')
    return (f'<g id="{ident}" serif:id="{name}" inkscape:groupmode="layer" inkscape:label="{name}"'
            f'{"" if show else " display=%snone%s" % (chr(34), chr(34))}>\n{body}\n</g>\n') if body else ''


def soft(cast, on, off, spread, n, alpha, colour='#000', ease=1.0):
    """A soft shadow made of n growing shapes: `cast` moved by `off` and grown by `spread`, only where it falls `on`."""
    out = []
    for i in range(1, n + 1):
        t = (i / n) ** ease
        g = translate(cast, off[0] * t, off[1] * t).buffer(spread * t, quad_segs=10)
        out.append(path(g.intersection(on), colour, f' fill-opacity="{alpha:.3f}"'))
    return ''.join(out)


# ---------------------------------------------------------------- colours: S from top to bottom, N from top to bottom
COLOURS = {
    'flat':    (['#f4f1ea'] * 2, ['#66c0f4'] * 2),
    'final':   (['#ffffff', '#d0c9b9'], ['#b8e5ff', '#2878b2']),
    'alt':     (['#ffffff', '#d8d0be'], ['#8fd6ff', '#2f8fd0']),
    'deep':    (['#fffdf8', '#cfc4ad'], ['#7fd0ff', '#1a6fb8']),
    'steam':   (['#ffffff', '#c7d5e0'], ['#66c0f4', '#1a72b8']),
    'warm':    (['#fff4dc', '#e3b778'], ['#86d2ff', '#2a86cc']),
    'mint':    (['#ffffff', '#d5dccf'], ['#8df0dc', '#1b93a8']),
    'navy':    (['#35566f', '#16222e'], ['#7cccff', '#2788cc']),    # for the letter logo on white
    # away from Steam
    'ember':   (['#fff1dc', '#e9c79c'], ['#ff9d5c', '#d8362a']),
    'sunset':  (['#ffd98a', '#ff8a5c'], ['#ff6f91', '#7b3fa8']),
    'tape':    (['#ff7aa8', '#e61f68'], ['#7ff2ff', '#0aa5c9']),
    'violet':  (['#fbf4ff', '#d5c4ea'], ['#b79bff', '#6236d0']),
    'forest':  (['#fbf6e3', '#d9cda4'], ['#9bd67a', '#2f7d4a']),
    'citrus':  (['#fbff9e', '#c7dc2c'], ['#4fd8b8', '#0c7c86']),
    'gold':    (['#fff0c0', '#c8913a'], ['#a3aab5', '#4d525c']),
    'copper':  (['#ffc9a3', '#b4603a'], ['#8fe0cd', '#2b8f86']),
    'candy':   (['#fff3f8', '#ffc3dc'], ['#ff86c0', '#c22f8a']),
    'pocket':  (['#d6e38a', '#a8bf3c'], ['#7fb04c', '#377a45']),
    'amber':   (['#ffe3a0', '#ffb02e'], ['#e8842a', '#9a4510']),
    'cherry':  (['#ffffff', '#dcdcdc'], ['#ff5d5d', '#a80f24']),
    'mono':    (['#ffffff', '#cfcfcf'], ['#9b9fa6', '#55595f']),
    'lagoon':  (['#ffb3a1', '#f2665b'], ['#5fe0e6', '#1267a8']),
    'aurora':  (['#d9b8ff', '#7d6bf0'], ['#8dffc0', '#12a07c']),
}
# ---------------------------------------------------------------- plates: colour (stops, where the middle one sits, pattern colour, rim) and pattern
BLUE_RIM = ['#8fc4e6', '#4aa3d8']
PLATES = {
    'night':    dict(stops=['#04070b', '#12202c', '#2a475e'], mid=.42, accent='#6fb7e6', rim=BLUE_RIM),
    'final':    dict(stops=['#0e141b', '#1c2e3d', '#2a475e'], accent='#6fb7e6', rim=BLUE_RIM),
    'steam':    dict(stops=['#171a21', '#19425d', '#1b6a99'], accent='#8fd6ff', rim=BLUE_RIM),
    'graphite': dict(stops=['#0d0e11', '#1c1f25', '#3a3f49'], mid=.45, accent='#aab4c4', rim=['#aab0ba', '#808894']),
    'dusk':     dict(stops=['#0b0a1c', '#1d1b46', '#4a3a86'], mid=.45, accent='#a997ff', rim=['#a79be0', '#8a76e6']),
    'pine':     dict(stops=['#04100f', '#0b2a2b', '#17585a'], mid=.45, accent='#6fe0d0', rim=['#7fcac4', '#45a8a2']),
    'plum':     dict(stops=['#12040f', '#3a1030', '#7a2558'], mid=.45, accent='#ff8ac4', rim=['#e09ac4', '#d05a9c']),
    'coal':     dict(stops=['#0f0504', '#351210', '#742a1c'], mid=.45, accent='#ff9a6a', rim=['#e0a488', '#d8694a']),
    'moss':     dict(stops=['#070d06', '#18291a', '#34563a'], mid=.45, accent='#a4d88a', rim=['#a4c8a0', '#6ea878']),
    'bronze':   dict(stops=['#0d0903', '#2c2010', '#5e4620'], mid=.45, accent='#ffd27a', rim=['#e0c890', '#c09a4a']),
    'ink':      dict(stops=['#000000', '#0a0a0c', '#17181c'], accent='#c8ccd4', rim=['#8a8d94', '#5a5d64']),
    'cream':    dict(stops=['#fbf8f0', '#ece5d6', '#d3c8b2'], accent='#6a5a3a', rim=['#ffffff', '#a89a7c']),
    'sky':      dict(stops=['#e4f4ff', '#b4dcf6', '#7cbbe6'], accent='#0c4a7a', rim=['#ffffff', '#3a86ba']),
    'rose':     dict(stops=['#fff0f4', '#f8c8d8', '#e694b4'], accent='#8a1f52', rim=['#ffffff', '#c05a86']),
}
PATTERNS = ('plain', 'split', 'band', 'pixels', 'grid', 'tracks', 'scan', 'dots', 'steps', 'rays')
PLATE = box(72, 72, 440, 440).buffer(72, quad_segs=48)


def lin(i, stops, x1, y1, x2, y2, mid=.5):
    at = [0, 1] if len(stops) == 2 else [0, mid, 1]
    body = ''.join(f'<stop offset="{a}" stop-color="{c[:7]}"' + (f' stop-opacity="{int(c[7:9], 16) / 255:.2f}"' if len(c) > 7 else '') + '/>'
                   for a, c in zip(at, stops))
    return f'<linearGradient id="{i}" gradientUnits="userSpaceOnUse" x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}">{body}</linearGradient>'


def pattern(name, accent):
    out = ''
    dx, dy = NX[1] - NX[0], FOOT - TIP
    slope = lambda y: NX[0] + (y - TIP) * dx / dy     # the N's diagonal, drawn on to the edges
    put = lambda g, a, n='': path(PLATE.intersection(g), accent, f' fill-opacity="{a:.2f}"', n)
    if name == 'split':
        out = put(Polygon([(slope(-9), -9), (999, -9), (999, 521), (slope(521), 521)]), .2, 'second tone')
    elif name == 'band':
        for i in range(3):
            out += put(LineString([(slope(-200), -200), (slope(712), 712)]).buffer(190 - i * 56), .05)
    elif name == 'pixels':
        rnd, c, by = random.Random(7), 32, {}
        for gx in range(16):
            for gy in range(16):
                a = round(max(0, (gx + gy) / 30 - .42) * .7 * rnd.random() ** 1.3, 2)
                if a > .02:
                    by.setdefault(a, []).append(box(gx * c, gy * c, gx * c + c, gy * c + c))
        out = ''.join(put(unary_union(g), a) for a, g in sorted(by.items()))
    elif name == 'grid':
        out = put(unary_union([g for k in range(1, 16) for g in (box(k * 32 - .75, 0, k * 32 + .75, 512), box(0, k * 32 - .75, 512, k * 32 + .75))]), .10)
    elif name == 'tracks':
        s, n, _ = letters('run', 60)
        for w in (46, 34, 22):
            g = s.union(n)
            out += put(g.buffer(w, quad_segs=Q).difference(g.buffer(w - 2, quad_segs=Q)), .13)
    elif name == 'scan':                                  # an old screen's lines
        out = put(unary_union([box(0, y, 512, y + 4) for y in range(0, 512, 12)]), .07)
    elif name == 'dots':
        for k in range(1, 7):
            out += put(unary_union([Point(x, y).buffer(1.2 + k * 1.15, quad_segs=5) for x in range(12, 512, 24) for y in range(12, 512, 24) if int((x + y) / 1024 * 7) == k]), .16)
    elif name == 'steps':                                 # stacked sheets, one behind the other
        for k in range(1, 6):
            out += put(PLATE.difference(translate(PLATE, -k * 46, -k * 46)), .06)
    elif name == 'rays':
        import math
        for k in range(0, 18, 2):
            a, b = math.radians(k * 10 + 45), math.radians(k * 10 + 55)
            out += put(unary_union([Polygon([(256, 256), (256 + 900 * math.cos(a + o), 256 + 900 * math.sin(a + o)), (256 + 900 * math.cos(b + o), 256 + 900 * math.sin(b + o))]) for o in (0, math.pi)]), .035)
    return out


def plate(name, pat='plain'):
    p = PLATES[name]
    defs = lin('gPlate', p['stops'], 0, 0, 512, 512, p.get('mid', .5)) + lin('gRim', [p['rim'][0] + '50', p['rim'][1] + '80'], 0, 0, 0, 512)
    return defs, path(PLATE, 'url(#gPlate)', name='plate') + pattern(pat, p['accent'])


# ---------------------------------------------------------------- depth
DEPTH = {
    # weave: (offset, spread, steps, alpha) of the shadow between the lines; lift: the same for the shadow on the plate
    'flat':     dict(weave=((0, 0), 12, 6, .085)),
    'final':    dict(weave=((0, 0), 12, 6, .085), lift=[((0, 3), 10, 6, .07)]),
    'side':     dict(weave=((3, 5), 9, 10, .06), lift=[((5, 8), 9, 10, .055)]),
    'raised':   dict(weave=((3, 5), 9, 10, .06), lift=[((2, 3), 3, 4, .09), ((7, 13), 15, 14, .045)], edge=True, tray=True),
    'high':     dict(weave=((4, 7), 11, 12, .055), lift=[((14, 24), 12, 14, .05)], edge=True, tray=True),
    'float':    dict(weave=((4, 7), 11, 12, .055), lift=[((2, 3), 4, 5, .08), ((13, 23), 14, 14, .042)], edge=True, tray=True),
    'thick':    dict(weave=((3, 5), 9, 10, .06), lift=[((9, 14), 13, 14, .05)], wall=(5, 7), tray=True),
    'groove':   dict(weave=((3, 5), 8, 10, .06), groove=9),
}


ROOM = 65                                  # where an open line stops being solid, measured from the canvas edge
FADES = ('a', 'b', 'c', 'd', 'e', 'f', 'dither', 'shrink', 'bars')
BAYER = ((0, 8, 2, 10), (12, 4, 14, 6), (3, 11, 1, 9), (15, 7, 13, 5))


def fade(cells, reach, style='a', which='all'):
    """The open ends dissolved: `cells` squares across the line. which: all | low | high ends. Returns the layer's body.
    a-f: squares of one size, see-through at random. dither: full squares, fewer and fewer. shrink: squares get smaller. bars: slices get thinner."""
    room, out = ROOM + reach, ''
    rnd = random.Random(f'{style}{cells}')
    for letter, w, line, sign, high in (('S', SW, SY[0], 1, 1), ('S', SW, SY[2], -1, 0), ('N', NW, NX[1], -1, 1), ('N', NW, NX[0], 1, 0)):
        if which == ('low' if high else 'high'):
            continue
        c = w / cells
        n = int(room // c)
        cut = SIZE - ROOM if sign > 0 else ROOM           # end of the solid line
        start = cut + sign * (room - n * c)               # the rest that is no whole square stays solid
        by = {1: []}

        def put(a, p, q, q2, a1=1.0):
            lo, hi = sorted((a, p))
            by.setdefault(a1, []).append(box(lo, q, hi, q2) if letter == 'S' else box(q, lo, q2, hi))
        put(cut - sign * .6, start + sign * .02, line - w / 2, line + w / 2)
        for i in range(n):
            t, p0 = (i + .5) / n, start + sign * i * c    # t: 0 at the solid line, 1 at the end
            if style == 'bars':
                put(p0, p0 + sign * c * max(.12, .92 - t), line - w / 2, line + w / 2)
                continue
            order = list(range(cells)); rnd.shuffle(order)
            for rank, k in enumerate(order):
                q = line - w / 2 + k * c
                if style == 'dither':
                    if t * 1.08 < (BAYER[i % 4][k % 4] + 1) / 16:
                        put(p0, p0 + sign * c, q, q + c)
                elif style == 'shrink':
                    m = c * min(.46, t * .46)
                    put(p0 + sign * m, p0 + sign * (c - m), q + m, q + c - m)
                else:
                    a = max(0, min(1, round((1.28 - t * 1.42 + ((rank + .5) / cells - .5) * .8) * 6) / 6))
                    if a:
                        put(p0, p0 + sign * c, q, q + c, round(a, 2))
        for a in sorted(by):
            out += path(unary_union(by[a]).buffer(.01, join_style=2), f'url(#g{letter})', f' fill-opacity="{a}"' if a < 1 else '')
    return out


def grid(cells, reach, style, which='all'):
    """The same squares as fade(), as digits (6 = solid, 0 = gone), one text per line end: for the animation."""
    out, rnd = [], random.Random(f'{style}{cells}')
    for letter, w, high in (('S', SW, 1), ('S', SW, 0), ('N', NW, 1), ('N', NW, 0)):
        if which == ('low' if high else 'high'):
            continue
        n, t6 = int((ROOM + reach) // (w / cells)), ''
        for i in range(n):
            t, row = (i + .5) / n, [6] * cells
            if style != 'bars':
                order = list(range(cells)); rnd.shuffle(order)
                for rank, k in enumerate(order):
                    if style == 'dither':
                        row[k] = 6 if t * 1.08 < (BAYER[i % 4][k % 4] + 1) / 16 else 0
                    elif style != 'shrink':
                        row[k] = round(max(0, min(1, round((1.28 - t * 1.42 + ((rank + .5) / cells - .5) * .8) * 6) / 6)) * 6)
            t6 += ''.join(map(str, row))
        out.append(t6)
    return out


def icon(ends='run', colour='alt', depth='final', plate_='night', pat='plain', join='blend', cap='edge', swap=False, rim=True, size=1.0,
         cells=4, style='a', only_top=False, title='Steam Nativefier'):
    """One icon as SVG text. ends: run | merge | loop. join (merged corners): blend | mitre | pixel | even | evenpixel. cap (open ends): edge | pixels | one of CAPS.
    plate_=None leaves the backplate out. size shrinks the letters inside the canvas."""
    k = DEPTH[depth]
    pad = (SIZE / size - SIZE) / 2                       # what a smaller mark wins on each side, in its own units
    px = cap == 'pixels' and ends != 'loop'
    only_top = only_top and ends == 'run'
    which = 'high' if only_top else 'all' if ends == 'run' else 'low'
    s, n, over = letters(ends, pad + 40, cap if cap in CAPS else None, only_top)
    if ends in ('merge', 'loop') and join == 'mitre':    # one straight cut through the corner, like a folded ribbon
        a, b, c, h, w = NX[1] - NW / 2, NX[1] + NW / 2, NX[0], SW / 2, NW / 2
        cut = Polygon([(a - 1, SY[0] - h - 1), (b, SY[0] - h - 1), (b, SY[0] - h), (a, SY[0] + h), (a - 1, SY[0] + h)])
        if ends == 'loop':
            cut = cut.union(Polygon([(c + w, SY[2] - h), (c + w + 1, SY[2] - h), (c + w + 1, SY[2] + h + 1), (c - w, SY[2] + h + 1), (c - w, SY[2] + h)]))
        s, n = s.union(n.intersection(cut)), n.difference(cut)
    if px:
        if which != 'high':
            s, n = s.difference(bar(SY[2], -999, ROOM)), n.difference(leg(NX[0], SIZE - ROOM, 999))
        if which != 'low':
            s, n = s.difference(bar(SY[0], SIZE - ROOM, 999)), n.difference(leg(NX[1], -999, ROOM))
    on_top = s.intersection(over)
    S = s.difference(n.difference(over))
    N = n.difference(on_top)
    both = s.union(n)
    defs, out = '', ''
    col = COLOURS[colour][::-1] if swap else COLOURS[colour]
    defs += lin('gS', col[0], 0, 0, 0, 512) + lin('gN', col[1], 0, 0, 0, 512)
    clip = PLATE if plate_ else box(-999, -999, 1999, 1999)
    if size != 1:                                        # the clip in the letters' own units
        clip = _scale(clip, 1 / size, 1 / size, origin=(256, 256))
    if plate_:
        pd, po = plate(plate_, pat)
        defs += pd
        out += layer('Backplate', po)
        if k.get('tray'):
            ring = PLATE.buffer(30).difference(PLATE)
            out += layer('Backplate inner shadow', soft(ring, PLATE, (3, 7), 26, 14, .034, ease=2.0))
    if plate_ and rim:
        out += layer('Rim', path(PLATE.difference(PLATE.buffer(-3)), 'url(#gRim)'))
    body = ''
    if k.get('groove') and plate_:
        g = both.buffer(k['groove'], quad_segs=Q).intersection(clip)
        body += layer('Groove', path(g, '#000', ' fill-opacity=".42"'), soft(clip.buffer(60).difference(g), g, (4, 7), 5, 8, .06),
                      path(g.difference(translate(g, -1.6, -2.2)), '#9fd6f8', ' fill-opacity=".22"'))
    if k.get('lift') and plate_:
        solid = both
        body += layer('Shadow on the backplate', *[soft(solid, clip, *a, ease=1.35) for a in k['lift']])
    if k.get('wall'):
        wx, wy = k['wall']
        steps = range(1, 15)
        side = lambda g: unary_union([translate(g, wx * i / 14, wy * i / 14) for i in steps]).difference(both).intersection(clip)
        body += layer('Side walls', *[path(side(g), f'url(#g{l})', name=f'{l} side') + path(side(g), '#000', f' fill-opacity="{a}"', f'{l} side shade') for g, l, a in ((S, 'S', .42), (N, 'N', .52))])
    body += layer('Letters', path(S.buffer(.5, join_style=2).intersection(both).intersection(clip), 'url(#gS)', name='S'), path(N.intersection(clip), 'url(#gN)', name='N'))
    if ends in ('merge', 'loop') and join == 'blend':
        # the S turns into the N on its way into the corner: the N's colour below, the S's colour fading out above it
        def turn(i, y, x1, x2, lo, hi, name):
            c = mix(col[0], y / 512)
            part = lambda more: S.buffer(.6, join_style=2).intersection(both).intersection(box(lo - more, y - SW / 2 - 1, hi + more, y + SW / 2 + 1))
            return lin(i, [c + 'ff', c + '00'], x1, 0, x2, 0), path(part(0), 'url(#gN)', name=name) + path(part(3), f'url(#{i})', name=name + ' fade')
        dj, j = turn('gJoinTop', SY[0], 226, 384, 227, NX[1], 'top right')
        defs += dj
        if ends == 'loop':
            dj, jj = turn('gJoinLow', SY[2], 288, 128, NX[0], 287, 'bottom left')
            defs, j = defs + dj, j + jj
        body += layer('Colour blend at the join', j)
    if ends in ('merge', 'loop') and join in ('even', 'evenpixel'):
        # both colours give way: the middle of the change sits on the corner itself, half on the S's bar and half on the N's leg
        j, L, hs, hn = '', 125, SW / 2, NW / 2
        for i, (x, y, sg) in enumerate(((NX[1], SY[0], 1), (NX[0], SY[2], -1))[:1 if ends == 'merge' else 2]):
            c, gid = mix(col[0], y / 512), ('gJoinTop', 'gJoinLow')[i]
            line = S.intersection(box(*sorted((x - sg * L, x))[:1], y - hs - 1, max(x - sg * L, x), y + hs + 1))
            turn = N.intersection(box(x - hn - 2, min(y - sg * (hs + 2), y + sg * L), x + hn + 2, max(y - sg * (hs + 2), y + sg * L)))
            if join == 'even':
                defs += lin(gid, [c + 'ff', c + '00'], x - sg * L / 2, y - sg * L / 2, x + sg * L / 2, y + sg * L / 2)
                j += path(line, 'url(#gN)') + path(line.buffer(.6, join_style=2).intersection(both).union(turn), f'url(#{gid})')
                continue
            defs += lin(gid, [c + 'ff', c + 'ff'], 0, 0, 1, 0)
            rnd, by = random.Random(5 + i), {}
            cx, cy = NW / 4, SW / 4
            for a in range(-6, 13):                       # a: steps along the line, 0-3 lie in the corner itself
                order = list(range(4)); rnd.shuffle(order)
                for rank, q in enumerate(order):
                    spots = []
                    if a < 4:                             # on the bar and in the corner: a runs along x
                        spots.append((x - sg * hn + sg * a * cx, y - sg * hs + sg * q * cy, a + q if a >= 0 else a + 1.5))
                    if a >= 4:
                        spots.append((x - sg * hn + sg * q * cx, y - sg * hs + sg * a * cy, a + 1.5))
                    for px0, py0, at in spots:
                        v = 1 - (at + 6) / 18             # how much S is left here
                        v = max(0, min(1, round((v * 1.42 - .21 + ((rank + .5) / 4 - .5) * .7) * 6) / 6))
                        g = box(min(px0, px0 + sg * cx), min(py0, py0 + sg * cy), max(px0, px0 + sg * cx), max(py0, py0 + sg * cy))
                        if a < 0:
                            by.setdefault(('gN', round(1 - v, 2)), []).append(g)
                        else:
                            by.setdefault((gid, round(v, 2)), []).append(g)
            for (f, a), g in sorted(by.items()):
                if a:
                    j += path(unary_union(g).buffer(.01, join_style=2).intersection(S if f == 'gN' else N), f'url(#{f})', f' fill-opacity="{a}"' if a < 1 else '')
        body += layer('Even blend at the join', j)
    if ends in ('merge', 'loop') and join == 'pixel':    # the S breaks up into squares of the N's colour
        c, j, rnd = SW / 4, '', random.Random(5)
        for y, x0, x1, sign in ((SY[0], 226, NX[1] - NW / 2, 1), (SY[2], 286, NX[0] + NW / 2, -1))[:1 if ends == 'merge' else 2]:
            m, by = int(abs(x1 - x0) // c), {}
            for i in range(m):
                t, a0 = (i + .5) / m, x1 - sign * (m - i) * c
                order = list(range(4)); rnd.shuffle(order)
                for rank, q in enumerate(order):
                    a = max(0, min(1, round((t * 1.42 - .28 + ((rank + .5) / 4 - .5) * .8) * 6) / 6))
                    if a:
                        by.setdefault(round(a, 2), []).append(box(*sorted((a0, a0 + sign * c))[:1], y - SW / 2 + q * c, max(a0, a0 + sign * c), y - SW / 2 + q * c + c))
            for a in sorted(by):
                j += path(unary_union(by[a]).buffer(.01, join_style=2).intersection(S), 'url(#gN)', f' fill-opacity="{a}"' if a < 1 else '')
        body += layer('Pixel blend at the join', j)
    if px:
        body += layer('Pixel ends', fade(cells, pad, style, which))
    # shadows between the lines
    off, spread, steps, alpha = k['weave']
    steps, alpha = 16, alpha * steps / 16                # finer steps, the same strength
    grow = over.buffer(spread + max(off) + 2, join_style=2)
    corner_piece = Polygon()
    if ends in ('merge', 'loop'):
        corner_piece = box(NX[1] - 60, 0, 600, SY[0] + SW / 2 + 40)
        if ends == 'loop':
            corner_piece = corner_piece.union(box(-60, SY[2] - SW / 2 - 40, NX[0] + 60, 600))
    cast_n = n.difference(grow).difference(corner_piece)
    if ends == 'loop' or ends == 'merge':
        cast_n = cast_n.union(n.intersection(leg(NX[1], SY[1] - 60, FOOT))).difference(grow.intersection(box(150, 0, 372, 512)))
    body += layer('Weave shadow', soft(cast_n, S.intersection(clip), off, spread, steps, alpha),
                  soft(on_top.intersection(over), N.intersection(clip), off, spread, steps, alpha))
    if k.get('edge'):
        inner = Polygon()                                # no edge line where two lines have become one
        if ends in ('merge', 'loop'):
            h = SW / 2 - 2.6
            inner = box(NX[1] - 32, SY[0] - h, NX[1] + 25, SY[0] + h)
            if ends == 'loop':
                inner = inner.union(box(NX[0] - 25, SY[2] - h, NX[0] + 32, SY[2] + h))
        lit = lambda g: g.difference(translate(g, 1.1, 2.0))
        dim = lambda g: g.difference(translate(g, -1.1, -2.0))
        lit = lambda g: g.difference(translate(g, 1.1, 2.0))
        dim = lambda g: g.difference(translate(g, -1.1, -2.0))
        real = lambda e, g: e.intersection(both.difference(both.buffer(-2.6)).union(on_top.buffer(.1)).union(n.difference(over))).intersection(clip).difference(inner)
        # where a line dissolves or changes colour its edge fades with it: zone, where the edge is at full strength, where it is weakest, how much is left
        zones, tags = [], ''
        if px:
            lo, hi = (71, 125), (SIZE - 71, SIZE - 125)
            if which != 'high':
                zones += [('S', box(-999, SY[2] - 40, lo[1], SY[2] + 40), (lo[1], 0, ROOM, 0), 0), ('N', box(NX[0] - 40, hi[1], NX[0] + 40, 999), (0, hi[1], 0, SIZE - ROOM), 0)]
            if which != 'low':
                zones += [('S', box(hi[1], SY[0] - 40, 999, SY[0] + 40), (hi[1], 0, SIZE - ROOM, 0), 0), ('N', box(NX[1] - 40, -999, NX[1] + 40, lo[1]), (0, lo[1], 0, ROOM), 0)]
        if ends in ('merge', 'loop') and join != 'mitre':
            a = 300 if join.startswith('even') else 226
            zones.append(('S', box(a, SY[0] - 40, NX[1] - NW / 2 + .5, SY[0] + 40), (a, 0, NX[1] - NW / 2, 0), .6))
            if ends == 'loop':
                a = 212 if join.startswith('even') else 288
                zones.append(('S', box(NX[0] + NW / 2 - .5, SY[2] - 40, a, SY[2] + 40), (a, 0, NX[0] + NW / 2, 0), .6))
        for i, (l, g, line, left) in enumerate(zones):
            for tag, c, a in (('l', '#ffffff', .75 if l == 'S' else .45), ('d', '#000000', .16 if l == 'S' else .24)):
                h = lambda v: f'{c}{round(v * 255):02x}'
                tags += lin(f'gE{tag}{i}', [h(a), h(a * left)], *line)
        defs += tags

        def edge(l, tag, e, own, colour, a, label):
            mine = [(i, z) for i, z in enumerate(zones) if z[0] == l]
            g = real(e, None).intersection(own)
            rest = g.difference(unary_union([z[1] for _, z in mine])) if mine else g
            return path(rest, colour, f' fill-opacity="{a}"', label) + ''.join(path(g.intersection(z[1]), f'url(#gE{tag}{i})') for i, z in mine)
        body += layer('Edges', edge('S', 'l', lit(s), S, '#fff', .75, 'S light'), edge('N', 'l', lit(n), N, '#fff', .45, 'N light'),
                      edge('S', 'd', dim(s), S, '#000', .16, 'S dark'), edge('N', 'd', dim(n), N, '#000', .24, 'N dark'))
    if size != 1:
        o = 256 * (1 - size)
        body = f'<g id="mark" transform="translate({o:.2f} {o:.2f}) scale({size})">{body}</g>'
    out += body
    return (f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:serif="http://www.serif.com/" '
            f'width="512" height="512" viewBox="0 0 512 512">\n<title>{title}</title>\n<defs>{defs}</defs>\n{out}</svg>\n')


def mix(stops, t):
    a, b = [[int(c[i:i + 2], 16) for i in (1, 3, 5)] for c in (stops[0], stops[-1])]
    return '#' + ''.join(f'{round(x + (y - x) * t):02x}' for x, y in zip(a, b))


def save(name, where, png=512, **o):
    os.makedirs(where, exist_ok=True)
    f = os.path.join(where, name)
    with open(f + '.svg', 'w', encoding='utf8', newline='\n') as h:
        h.write(icon(**o))
    if png:
        subprocess.run(['resvg', '-w', str(png), f + '.svg', f + '.png'], check=True)
    return f + '.png'
