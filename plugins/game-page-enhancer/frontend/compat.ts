/**
 * Compatibility with other authors' plugins that this plugin has since replaced with its own versions:
 *   - "Size on Disk"            -> the Size on disk play bar stat (`playbarSize.ts`)
 *   - "Player Count Badge"      -> the Players play bar stat (`playbarPlayers.ts`)
 *   - "Non-Steam Playtimes"     -> play time tracking (`playtime.ts`)
 *
 * With those plugins disabled the patches below have nothing to talk to, so they are switched off. The code stays in place (statsHarmony.ts: keeps
 * the other Size on Disk box alive and feeds it folders; playbarHost.ts: marks our boxes `data-nsp` so Non-Steam Playtimes does not hide them,
 * and hides a foreign box that shows the same number as ours): to use it again, set this to true.
 */
export const COMPAT_OTHER_PLUGINS = false;
