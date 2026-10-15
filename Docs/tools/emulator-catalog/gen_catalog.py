"""gen_catalog.py CATALOG.json OUT.ts -- turns the library survey of catalog.js into plugins/game-page-enhancer/frontend/emulatorCatalog.ts.

CATALOG.json is the JSON catalog.js leaves in window.__cat, saved to a file (slice it: `window.__cat.slice(0, 7000)`, ...).
Defaults: the most common value of the real files, except identity keys (never copied from somebody else's install), paths (empty),
and switches that fewer than 5 installs hold (written as off). Review the diff of the .ts after regenerating.
"""
import json
import sys

src, dst = sys.argv[1], sys.argv[2]
d = json.load(open(src, encoding='utf-8'))

# keys that belong to the pack / identity, never offered as "not set" rows
SKIP = {'appid', 'api', 'fakeappid', 'realappid', 'appname', 'orgapi', 'orgapi64', 'newappid', 'achievementscount', 'unlockall', 'unlocklisteddlconly', 'autodlc',
        'dir1', 'dir2', 'steam_id_remote_storage', 'account_name', 'account_steamid', 'language'}
DEFAULT_OVERRIDE = {
    'local_save_path': '', 'crash_printer_location': '', 'steam_game_stats_reports_dir': '', 'saves_folder_name': 'GSE Saves', 'listen_port': '47584',
    'installdir': '', 'build_id': '0', 'appbuildid': '0', 'accountid': '', 'gamerootdir': '../../../', 'branch_name': 'public', 'font_override': '',
}
KEEP_IDENTITY = {'configs.user.ini': {'account_name': '', 'account_steamid': '', 'language': 'english'}}
HIDDEN = ('crack', 'hashes', 'depots', 'interfaces', 'dlc', 'app::dlcs', 'app::paths', 'cloudsavefolders', 'app::cloud_save::win', 'app::cloud_save::linux')

out = {}
for fam in ['gbe', 'codex', 'skidrow', 'ali213', 'onlinefix', 'cream']:
    out[fam] = {}
    for f in d.get(fam, {}):
        rows = []
        for sec in d[fam][f]:
            if sec.lower() in HIDDEN:
                continue
            for key, (n, val, _variants) in d[fam][f][sec].items():
                lk = key.lower()
                if lk in SKIP and not (f in KEEP_IDENTITY and key in KEEP_IDENTITY[f]):
                    continue
                if f in KEEP_IDENTITY and key in KEEP_IDENTITY[f]:
                    val = KEEP_IDENTITY[f][key]
                elif lk in DEFAULT_OVERRIDE:
                    val = DEFAULT_OVERRIDE[lk]
                elif val.startswith('./path/relative'):
                    val = ''
                elif n < 5 and val in ('0', '1', 'true', 'false'):
                    val = 'false' if val in ('true', 'false') else '0'
                rows.append((sec, key, val))
        out[fam][f] = rows

lines = ["import type { Family } from './emulators';", '',
         '/**',
         ' * Every setting the emulator files of this library are known to hold (collected from the real emulator files of 150 installs),',
         ' * with the value most of them use. The editor lists the ones a file does not contain yet as "not set", so every setting can be',
         ' * changed even when the pack only shipped a handful; changing one writes it (and creates the file when the install lacks it).',
         ' * Generated from the library with Docs/tools/emulator-catalog (catalog.js + gen_catalog.py); edit by hand when an emulator learns a new key.',
         ' */',
         '',
         'export type CatalogKey = { sec: string; key: string; def: string };',
         '',
         'export const CATALOG: Partial<Record<Family, Record<string, CatalogKey[]>>> = {']
for fam, files in out.items():
    lines.append(f'\t{fam}: {{')
    for f, rows in files.items():
        lines.append(f'\t\t{json.dumps(f)}: [')
        for sec, key, val in rows:
            lines.append(f'\t\t\t{{ sec: {json.dumps(sec)}, key: {json.dumps(key)}, def: {json.dumps(val)} }},')
        lines.append('\t\t],')
    lines.append('\t},')
lines.append('};')
lines.append('')
open(dst, 'w', encoding='utf-8').write('\n'.join(lines))
print({fam: sum(len(r) for r in files.values()) for fam, files in out.items()})
