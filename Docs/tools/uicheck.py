"""Counts what breaks Docs/UI-Rules.md in the plugin's source. The numbers may only go down: `dev.py check` fails when one goes up.
   python Docs/tools/uicheck.py                    the numbers per rule, and how far each area is
   python Docs/tools/uicheck.py AREA|FILE|RULE ... where rules are broken there (first 40; `--n 200` for more)
   python Docs/tools/uicheck.py --areas            which files are in which area
   python Docs/tools/uicheck.py --keep             write lower numbers down as the new limit (a new rule gets its first)
A CSS rule with the comment "native" in it copies one of Steam's own elements and is not counted. The Stylizer's files are another agent's."""
import json, re, sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / 'plugins/game-page-enhancer/frontend'
LIMITS = Path(__file__).with_name('uicheck.json')

TEXTS = {11, 12, 13, 14, 16, 18, 22}
CORNERS = {0, 2, 4, 6, 8, 99, 999}  # 2: thin lines and bars
CHOSEN = r'(?:\.on|\[aria-(?:checked|pressed|selected)=\W?true\W?\])'
NAMES = r'itch\.io|legendary|gogdl|of|x\d'  # keep their own spelling


def meaning(m):
    """Red, green or amber writing as a fixed colour: on a light theme it cannot be read."""
    r, g, b = (int(m[1][i:i + 2], 16) for i in (0, 2, 4))
    top, low = max(r, g, b), min(r, g, b)
    return top - low > 70 and top > 150 and (b == low or r == top)


def slow(m):
    return any(float(x) > .5 for x in re.findall(r'(?<![\w.])(\d*\.?\d+)s\b', m[1]))


CSS = r'\{([^{}]*)\}'
RULES = {
    'drawing': ('a symbol drawn in a page instead of taken from symbols.tsx', r'<path\b(?![^>]*SYMBOLS)|<svg\b(?=[^>]*viewBox)', lambda m: True),
    'press': ('a button painted by hand instead of `look: button | main | chosen`', CSS, lambda m: 'cursor: pointer' in m[1] and re.search(r'background(-color)?:(?!\s*(?:none|transparent|0\b))', m[1]) and 'look:' not in m[1]),
    'field': ('a text field painted by hand instead of `look: field`', r'[\w-]*(?:inp|input|-in)\b(?:\.[\w-]+)?\s*' + CSS, lambda m: 'background' in m[1] and 'look:' not in m[1]),
    'tint': ('a "chosen" look of its own instead of `look: chosen`', CHOSEN + r'[^{},]*\{[^}]*?background[^;}]*color-mix', lambda m: True),
    'meaning': ('red, green or amber writing as a fixed colour instead of var(--gpe-bad | -good | -warn)', r'(?<![-\w])color:\s*#([0-9a-fA-F]{6})\b', meaning),
    'text': ('a text size that is not one of ours', r'font-size:\s*([\d.]+)px', lambda m: float(m[1]) not in TEXTS),
    'corner': ('a corner that is not one of ours', r'border-radius:\s*([\d.]+)px\s*[;}!]', lambda m: float(m[1]) not in CORNERS),
    'slow': ('a change that takes longer than half a second', r'transition:([^;}`]*)', slow),
    'all': ('transition: all', r'transition:\s*all', lambda m: True),
    'title': ('a title or tab that Does Not Start Every Word With A Capital', r"\b(?:title|name): '([^'$]{3,60})'", lambda m: any(w[0].islower() for w in re.sub(NAMES, '', m[1]).split())),
    'close': ('a close X without the shared hover spin (class gpe-x)', r'<button\b(?![^>]*\b(?:gpe-x|gpe-emu-page-x)\b)[^>]*aria-label="Close\b', lambda m: True),
    'replay': ('the whole page is built again for one change', r'\brefreshCurrentPage\b(?!\s*\})', lambda m: True),
}
# where a drawing or a definition belongs, and brand marks
HOME = {'drawing': r'symbols\.tsx|nothing\.tsx|navActs\.ts|[mM]arks?\.|logo|Logo|pictures|storeMark|brand|Glyphs|overlayArt', 'replay': r'pageWatcher|index\.tsx', 'field': r'themeColors|steamLook'}
ONLY = {'title': r'settingsSchema'}
AREAS = [  # first match counts
    ('homebrew', r'^homebrew'),
    ('windows', r'^(itchInstall|installTheme|saveCopies|cloudWindows|gameFiles|gameShell|alsoOn|setupWindow|logoEditor|overlayPicker|sgdbBrowser|storeBrowser|storeSignIn|storeBar|safetyNotice|achievementsOverlay)'),
    ('emulators', r'^(emu|retro|console)'),
    ('pagemenu', r'^(pageMenu|linksSection|matchPanel|artworkPanel|xboxCard|importCard|notOnSteam|launchOptionsPanel)'),
    ('gamepage', r'^(dom|ui|links|link|page|playbar|widget|native|news|about|gameInfo|achievement|activity|infoButton|community|coverFan|saveStatus|post|focusRing)'),
    ('library', r'^(menuItems|libraryList|overlayArt|overlays\.|gameType|friends|notify|cursorMenu)'),
    ('settings', r'.'),
]


def area(p):
    return next(a for a, r in AREAS if re.search(r, p.name))


def files():
    return [p for p in sorted(SRC.rglob('*.ts*')) if not re.search(r'studio|stylizer|/?diag/', p.relative_to(SRC).as_posix(), re.I)]


def look():
    """rule -> [(file, line, what, area)]"""
    found = {k: [] for k in RULES}
    for p in files():
        name, text, where = p.relative_to(SRC).as_posix(), p.read_text(encoding='utf-8'), area(p)
        lines = text.splitlines()
        for rule, (_, pattern, bad) in RULES.items():
            if re.search(HOME.get(rule, r'^$'), name) or not re.search(ONLY.get(rule, ''), name):
                continue
            for m in re.finditer(pattern, text):
                line = text.count('\n', 0, m.start()) + 1
                if not bad(m) or re.match(r'\s*(import|//|\*)', lines[line - 1]):
                    continue
                if 'native' in text[text.rfind('{', 0, m.start()) + 1:m.end()][:600] and rule in ('text', 'corner', 'press', 'field'):
                    continue
                found[rule].append((name, line, ' '.join(m[0].split())[:110], where))
    return found


def kept():
    return json.loads(LIMITS.read_text()) if LIMITS.exists() else {'limits': {}, 'start': {}}


def gate():
    """For dev.py check: (name, ok, what went up)."""
    limits, found = kept()['limits'], look()
    up = [f'{k}: {len(v)}, the limit is {limits[k]} ({RULES[k][0]}). See: uicheck.py {k}' for k, v in found.items() if len(v) > limits.get(k, 10**9)]
    return 'ui rules', not up, '\n'.join(up)


def main(args):
    sys.stdout.reconfigure(encoding='utf-8')
    if args == ['--areas']:
        by = {}
        for p in files():
            by.setdefault(area(p), []).append(p.name)
        return print('\n'.join(f'{a} ({len(l)}): ' + ' '.join(l) for a, l in by.items()))
    found, k = look(), kept()
    n = int(args[args.index('--n') + 1]) if '--n' in args else 40
    want = [a for i, a in enumerate(args) if not a.startswith('--') and args[i - 1] != '--n']
    if want:
        names = {a for a, _ in AREAS}
        hits = [(rule, *x) for rule, l in found.items() for x in l]
        rules, places = [w for w in want if w in RULES], [w for w in want if w not in RULES]
        if bad := [w for w in places if w not in names and not (SRC / w).exists()]:
            sys.exit(f'{bad[0]}: no such rule, area or file')
        hits = [h for h in hits if (not rules or h[0] in rules) and (not places or h[1] in places or h[4] in places)]
        for rule, name, line, what, _ in hits[:n]:
            print(f'{rule:8} frontend/{name}:{line}  {what}')
        return print(f'{len(hits)} in all: ' + ', '.join(f'{r} {c}' for r, c in Counter(h[0] for h in hits).most_common()))
    for rule, v in found.items():
        print(f'{len(v):4} (limit {k["limits"].get(rule, "-")})  {rule}: {RULES[rule][0]}')
    now = Counter(x[3] for v in found.values() for x in v)
    print()
    for a, _ in AREAS:
        start = k['start'].get(a, now[a])
        print(f'{now[a]:4} left of {start:4}  {100 * (start - now[a]) // max(start, 1):3} % done  {a}')
    if '--keep' in args:
        k = {'limits': {r: min(len(v), k['limits'].get(r, 10**9)) for r, v in found.items()}, 'start': {a: max(k['start'].get(a, 0), now[a]) for a, _ in AREAS}}
        LIMITS.write_text(json.dumps(k, indent=1) + '\n')
        print('kept')


if __name__ == '__main__':
    main(sys.argv[1:])
