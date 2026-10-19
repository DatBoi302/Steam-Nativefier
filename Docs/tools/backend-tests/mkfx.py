import os, shutil, json, re, glob
SP = os.path.dirname(os.path.abspath(__file__))
FX = os.path.join(SP, 'fx')
shutil.rmtree(FX, ignore_errors=True)
os.makedirs(FX)

OTH = r"D:/Games/Over the Hill/over the hill_Data/Plugins/x86_64"
ZERO = r"D:/Games/ZERO Sievert"
SKO = r"E:/Games/Skopje83/Skopje_Data/Plugins/x86_64"
GBE_DLL = OTH + "/steam_api64.dll"
ORIG_DLL = ZERO + "/steam_api64.bak"
RUNE_DLL = SKO + "/steam_api64.dll"
# an older Goldberg DLL: steam_settings string, no gbe_fork
gold = None
for p in glob.glob(r"D:/Games/*/steam_api64.dll") + glob.glob(r"D:/Games/*/*/steam_api64.dll") + glob.glob(r"E:/Games/*/steam_api64.dll"):
    try:
        b = open(p, 'rb').read()
    except Exception:
        continue
    if b'steam_settings' in b and b'gbe_fork' not in b and len(b) > 700 * 1024:
        gold = p
        break
assert gold, 'no old Goldberg DLL found'
print('old goldberg dll from', gold)


def mk(name, dll, settings=True, achievements=True, stats=False, interfaces=False, extra=None, orig_bak=None, leftover_ini=None, cfg_user=None, cfg_main=None, appid='1782120'):
    d = os.path.join(FX, name)
    os.makedirs(d)
    open(os.path.join(d, 'Game.exe'), 'wb').write(b'MZ' + b'\0' * 2000)
    shutil.copy2(dll, os.path.join(d, 'steam_api64.dll'))
    if orig_bak:
        shutil.copy2(orig_bak, os.path.join(d, 'steam_api64.dll.bak'))
    if settings:
        ss = os.path.join(d, 'steam_settings')
        os.makedirs(ss)
        for n in ('configs.app.ini', 'configs.main.ini', 'configs.overlay.ini', 'configs.user.ini'):
            src = ZERO + '/steam_settings/' + n
            if os.path.exists(src):
                shutil.copy2(src, os.path.join(ss, n))
        open(os.path.join(ss, 'steam_appid.txt'), 'w').write(appid)
        if achievements:
            shutil.copy2(ZERO + '/steam_settings/achievements.json', os.path.join(ss, 'achievements.json'))
        if stats:
            shutil.copy2(ZERO + '/steam_settings/stats.json', os.path.join(ss, 'stats.json'))
        if interfaces:
            shutil.copy2(ZERO + '/steam_settings/steam_interfaces.txt', os.path.join(ss, 'steam_interfaces.txt'))
        if cfg_user is not None:
            open(os.path.join(ss, 'configs.user.ini'), 'w').write(cfg_user)
        if cfg_main is not None:
            open(os.path.join(ss, 'configs.main.ini'), 'w').write(cfg_main)
    if leftover_ini:
        shutil.copy2(leftover_ini, os.path.join(d, 'steam_emu.ini'))
    if extra:
        extra(d)
    return d


USER_PLACEHOLDER = "[user::general]\naccount_name=Tester\naccount_steamid=76561197960287777\nlanguage=english\n\n[user::saves]\nlocal_save_path=./path/relative/to/dll\nsaves_folder_name=GSE Saves\n"
MAIN_PLACEHOLDER = "[main::general]\nnew_app_ticket=1\n\n[main::stats]\nallow_unknown_stats=0\n\n[main::misc]\ncrash_printer_location=./path/relative/to/dll/crashes.txt\nsteam_game_stats_reports_dir=./path/relative/to/dll/\n"
USER_LOCAL = "[user::general]\naccount_name=Tester\naccount_steamid=76561197960287777\nlanguage=english\n\n[user::saves]\nlocal_save_path=./saves\n"
MAIN_PLAIN = "[main::general]\nnew_app_ticket=1\n\n[main::stats]\nallow_unknown_stats=0\n"


def save(d, rel, n):
    p = os.path.join(d, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    ach = json.load(open(ZERO + '/steam_settings/achievements.json', encoding='utf-8-sig'))
    data = {a['name']: {'earned': (i < n), 'earned_time': 1790000000 + i} for i, a in enumerate(ach)}
    json.dump(data, open(p, 'w'))


# 1. gbe live + leftover RUNE ini + placeholders + original backup (interfaces fixable) + no stats
mk('fx1', GBE_DLL, orig_bak=ORIG_DLL, leftover_ini=OTH + '/steam_emu.ini', cfg_user=USER_PLACEHOLDER, cfg_main=MAIN_PLACEHOLDER)
# 2. gbe settings left over, RUNE DLL is live
mk('fx2', RUNE_DLL, leftover_ini=SKO + '/steam_emu.ini', cfg_user=USER_LOCAL, cfg_main=MAIN_PLAIN)
# 3. Valve's original DLL in place, gbe settings beside it
mk('fx3', ORIG_DLL, cfg_user=USER_LOCAL, cfg_main=MAIN_PLAIN)
# 4. gbe, no original anywhere
mk('fx4', GBE_DLL, cfg_user=USER_LOCAL, cfg_main=MAIN_PLAIN)
# 5. old Goldberg DLL (default save folder 'Goldberg SteamEmu Saves')
mk('fx5', gold, cfg_user="[user::general]\naccount_name=Tester\n", cfg_main=MAIN_PLAIN, interfaces=True, stats=True)
# 6. saving: local save with 3 unlocks (spoofed play), everything in place
d6 = mk('fx6', GBE_DLL, cfg_user=USER_LOCAL, cfg_main=MAIN_PLAIN, interfaces=True, stats=True)
save(d6, 'saves/1782120/achievements.json', 3)
# 7. waiting: same but nothing written yet
mk('fx7', GBE_DLL, cfg_user=USER_LOCAL, cfg_main=MAIN_PLAIN, interfaces=True, stats=True)
# 8. elsewhere: unlocks sit in <game>/1782120 while the config says ./saves
d8 = mk('fx8', GBE_DLL, cfg_user=USER_LOCAL, cfg_main=MAIN_PLAIN, interfaces=True, stats=True)
save(d8, '1782120/achievements.json', 5)
# 9. everything still to do (the one-click "Set up" panel): old Goldberg DLL (newer one available), template save path, default name,
#    no achievement list / stats / interfaces, an original DLL to make the interfaces from, unlocks of an old CODEX-style ini in the game folder
USER_DEFAULT = "[user::general]\naccount_name=gse orca\naccount_steamid=76561197960287777\nlanguage=english\n\n[user::saves]\nlocal_save_path=./path/relative/to/dll\n"


def old_unlocks(d):
    ach = json.load(open(ZERO + '/steam_settings/achievements.json', encoding='utf-8-sig'))
    open(os.path.join(d, 'achievements.ini'), 'w').write(''.join('[%s]\nAchieved=1\nUnlockTime=%d\n\n' % (a['name'], 1790000000 + k) for k, a in enumerate(ach[:4])))


mk('fx9', gold, achievements=False, orig_bak=ORIG_DLL, cfg_user=USER_DEFAULT, cfg_main=MAIN_PLAIN, extra=old_unlocks)
for n in sorted(os.listdir(FX)):
    print(n, sorted(os.listdir(os.path.join(FX, n))))
print(FX.replace(chr(92), '/'))
