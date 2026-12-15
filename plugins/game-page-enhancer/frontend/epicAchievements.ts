import { refreshAchievementsSection } from './libraryLinks';
import { asJson } from './bridge';
import { clearAchievementCache, getOverride, isExcluded, isShortcutApp } from './matchStore';
import { onAppPage } from './pageWatcher';
import { resolveSteamId3 } from './steamUser';

/**
 * Unlocks of Epic games from the signed-in Epic account (backend/epicach.lua). Pages read the copy on disk; this asks Epic for news: when
 * the game's page opens, about once a minute while it runs (so the usual toast comes) and after it closes.
 */

const notEpic = new Set<string>();

/** True when Epic reported something new. `force`: also right after the last look. */
export async function refreshEpicAchievements(resolved: number, shortcut: number, force = false): Promise<boolean> {
	const key = `${shortcut}:${resolved}`;
	if (notEpic.has(key)) return false;
	const sid = (await resolveSteamId3()) ?? '';
	const r = asJson<{ ok: boolean; epic?: boolean; changed?: boolean }>(await backend.epic_achievements(resolved, shortcut, sid, force));
	if (r.epic === false) notEpic.add(key);
	return r.changed === true;
}

export function startEpicAchievements() {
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
