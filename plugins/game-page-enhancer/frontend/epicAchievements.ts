import { refreshAchievementsSection } from './libraryLinks';
import { asJson } from './bridge';
import { clearAchievementCache, getOverride, isExcluded, isShortcutApp } from './matchStore';
import { getGogDirect, setGogDirect } from './prefs';
import { onAppPage } from './pageWatcher';
import { resolveSteamId3 } from './steamUser';

/**
 * Unlocks of Epic and GOG games from the signed-in account (backend/epicach.lua, gogach.lua). Pages read the copy on disk; this asks for news: when
 * the game's page opens, about once a minute while it runs (so the usual toast comes) and after it closes.
 */

const notEpic = new Set<string>();

/** True when Epic reported something new. `force`: also right after the last look. */
export async function refreshEpicAchievements(resolved: number, shortcut: number, force = false): Promise<boolean> {
	const key = `${shortcut}:${resolved}`;
	if (notEpic.has(key)) return false;
	const sid = (await resolveSteamId3()) ?? '';
	let r = asJson<{ ok: boolean; epic?: boolean; changed?: boolean; busy?: boolean }>(await backend.epic_achievements(resolved, shortcut, sid, force));
	for (let n = 0; r.busy && n < 12; n++) {
		await new Promise((x) => setTimeout(x, 800)); // GOG is asked in the background; a late answer is kept for the next look
		r = asJson(await backend.epic_achievements(resolved, shortcut, sid, false));
	}
	if (r.epic === false) notEpic.add(key);
	return r.changed === true;
}

export function startEpicAchievements() {
	setGogDirect(getGogDirect()); // the launcher's file follows the switch, also after settings were restored from a backup
	onAppPage((appid) => {
		if (!isShortcutApp(appid) || isExcluded(appid)) return;
		const resolved = getOverride(appid);
		if (!resolved) return;
		void refreshEpicAchievements(resolved, appid)
			.then((news) => {
				if (!news) return;
				clearAchievementCache();
				refreshAchievementsSection();
			})
			.catch((e): void => console.warn('[GamePageEnhancer] Epic achievements: ' + String(e)));
	});
}

// debugging aid (CDP): `await __gpeEpicAch(steamAppid, shortcutAppid)`
(globalThis as any).__gpeEpicAch = async (resolved: number, shortcut: number) => asJson(await backend.epic_achievements(resolved, shortcut, (await resolveSteamId3()) ?? '', true));
