"""VOICES38's SteamLAN emulator is told apart from SKIDROW by its steam_api.ini (made-up files in a temporary folder)."""
import os, shutil, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *

emu = req('emulators')
LAN = '[Game]\nAppID=480\nLanguage=english\n[User]\nUserName=Player\n[LAN]\nDiscoveryPort=1234\nPort=1235\n'
SKID = '[Settings]\nAppId=480\nPlayerName=Player\n[GameSettings]\nLanguage=english\n'


def scan(text):
    d = tempfile.mkdtemp().replace('\\', '/')
    try:
        open(d + '/steam_api64.dll', 'wb').write(b'MZ')
        open(d + '/steam_api.ini', 'w').write(text)
        row = pyify(emu.scan(to_lua_list([lua.table(key=1, dir=d)])))[0]
        return row['installs'][0] if row.get('installs') else None
    finally:
        shutil.rmtree(d)


a, b = scan(LAN), scan(SKID)
told = lambda i: any('does not save achievements' in x['text'] for x in (i.get('issues') or []))
assert a and a.get('lan') is True and told(a), a
assert b and not b.get('lan') and not told(b), b
print('ok')
