# Backend tests (offline, no Steam needed)

Runs the plugin's Lua backend (`emulators.lua`, `achievements.lua`, `steamapi.lua`) under `lupa` (Lua 5.5 inside Python) with stub `fs` / `http` / `logger` / `millennium` modules. Nothing touches Steam's data: the stores (`emulator_backups.json` ...) go to `fakesteam/` next to the scripts, game folders are only ever READ (`mkfx.py` copies real DLLs / configs into `fx/`, the tests write only there).

```
python -m venv ~/.cache/lupa-venv && ~/.cache/lupa-venv/Scripts/python -m pip install lupa
python mkfx.py                                   # builds fx/fx1..fx8 (live + leftover, RUNE DLL, original DLL, no original, old Goldberg, saving / waiting / elsewhere)
~/.cache/lupa-venv/Scripts/python t_offline1.py  # scan + save status of every fixture
~/.cache/lupa-venv/Scripts/python t_offline2.py  # fixes, interfaces / stats vs the real files, Undo, refusals (needs a Steam Web API key file, see the script)
~/.cache/lupa-venv/Scripts/python t_offline4.py  # carry-over of an old emulator's unlocks + the inside-the-game-folder status (after mkfx.py)
~/.cache/lupa-venv/Scripts/python t_offline5.py  # free games (the real store), engine detection, settings backup folder (write / prune / refusals)
~/.cache/lupa-venv/Scripts/python t_copies.py    # two copies of one game keep their unlocks apart (made-up saves in a temp folder)
~/.cache/lupa-venv/Scripts/python t_offline3.py  # read-only scan of the whole library (counts of fixes / leftovers)
```
Paths inside (`D:/Games/...`, `F:/API Tokens/...`) are this PC's: adjust them. Re-run `mkfx.py` before `t_offline2.py` (it modifies the fixtures).
