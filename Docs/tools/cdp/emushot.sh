# usage: emushot.sh <appid> <out.png> — opens the game page + page settings, scrolls the Emulator widget into view, saves a cropped shot
cd ~/.agents/skills/millennium-plugin-dev/scripts
echo "SteamClient.URL.ExecuteSteamURL('steam://nav/library/home');1" | python cdp.py >/dev/null 2>&1; sleep 2
echo "SteamClient.URL.ExecuteSteamURL('steam://nav/games/details/$1');1" | python cdp.py >/dev/null 2>&1; sleep 5
echo "(async()=>{if(!__gpePageSettings.isOpen())__gpePageSettings.open(true);await new Promise(r=>setTimeout(r,1500));const w=[...g_PopupManager.GetPopups()].map(p=>p.m_popup?.document).find(d=>d?.querySelector('[data-gpe-emu]'));const c=w?.querySelector('[data-gpe-emu]');if(!c)return 'no widget';c.scrollIntoView({block:'center'});const b=c.getBoundingClientRect();return [b.x,b.y,b.width,b.height].map(Math.round).join()})()" | python cdp.py 2>&1 | tail -1
sleep 1; python cdp_input.py shot "$2.full.png" >/dev/null 2>&1
python -c "from PIL import Image; Image.open(r'$2.full.png').crop((270,30,1400,640)).save(r'$2')"
