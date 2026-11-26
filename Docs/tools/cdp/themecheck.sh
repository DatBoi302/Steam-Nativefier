# usage: themecheck.sh <theme folder name> <out dir>
# Switches Millennium's theme, brings the library window back the safe way (a plugin rebuild, never a reload of the
# SP Desktop popup: that leaves it about:blank), then on a Steam and a non-Steam game page prints our DOM counts and saves
# half-size screenshots. Aborts when the counts are all 0 (the probe is broken, not the theme).
# Always finish with: themecheck.sh Minimal-Dark-for-Steam <dir>
T="$1"; OUT="$2"; mkdir -p "$OUT"
PLUGIN="D:/Code Projects/Steam Plugins/Game Page Enhancer/plugins/game-page-enhancer"
cd ~/.agents/skills/millennium-plugin-dev/scripts
STEAM_APP=${STEAM_APP:-1245620}; SHORTCUT_APP=${SHORTCUT_APP:-2160501775}
echo "(async()=>{await Millennium.callServerMethod('core','Core_ChangeActiveTheme',{theme_name:'$T'});setTimeout(()=>location.reload(),200);return 'ok'})()" | python cdp.py >/dev/null 2>&1
sleep 15
(cd "$PLUGIN" && bun run build >/dev/null 2>&1); sleep 10
for A in $STEAM_APP $SHORTCUT_APP; do
  echo "SteamClient.URL.ExecuteSteamURL('steam://nav/games/details/$A');1" | python cdp.py >/dev/null 2>&1; sleep 6
  R=$(echo "(()=>{const d=g_PopupManager.GetExistingPopup('SP Desktop_uid0')?.m_popup?.document;if(!d)return 'no window';const q=s=>d.querySelectorAll(s).length;return JSON.stringify({theme:'$T',app:$A,text:d.body.innerText.length,hosts:q('.gpe-host'),shown:[...d.querySelectorAll('.gpe-host')].filter(h=>h.getBoundingClientRect().height>0).length,pb:q('[data-gpe-pb]'),burger:q('[data-gpe-burger]'),chev:q('.gpe-chev')})})()" | python cdp.py 2>&1 | tail -1)
  echo "$R"
  python cdp_input.py shot "$OUT/$T-$A.png" >/dev/null 2>&1
  python -c "from PIL import Image; im=Image.open(r'$OUT/$T-$A.png'); im.thumbnail((960,560)); im.save(r'$OUT/$T-$A.png')"
  case "$R" in *'"text":0'*|*'no window'*) echo "ABORT: library window empty; run a plugin build, check Minimal Dark first"; exit 1;; esac
done
