import { getMatchInfo, getOriginalName, isShortcutApp, rememberOriginalName } from './matchStore';
import { getOfficialNameOptOuts, getOfficialNames } from './prefs';

/**
 * Optional: show a matched non-Steam game's official Steam title instead of
 * the name typed into its shortcut (setting, default on; per-game opt-out from
 * the page's gear).
 *
 * Display-only and in-memory: it assigns `display_name` on the app's overview
 * object (the thing the game list and page header render) -- `shortcuts.vdf`
 * is never touched, so a Steam restart or disabling the plugin restores the
 * user's own names. Original names are remembered so searching / link
 * building / un-doing still work. UNVERIFIED live (no CDP access when
 * written): if Steam's overview objects reject the assignment it logs and
 * does nothing.
 */

const applied = new Set<number>();

function overviewOf(appid: number): any {
	return window.appStore?.GetAppOverviewByAppID?.(appid);
}

function wantsOfficial(appid: number): boolean {
	return getOfficialNames() && !getOfficialNameOptOuts().includes(appid);
}

/** Apply (or undo) the official-name swap for one non-Steam app. */
export function syncOfficialName(appid: number) {
	try {
		const overview = overviewOf(appid);
		if (!overview || !isShortcutApp(appid)) return;
		const official = getMatchInfo(appid)?.name?.replace(/[™®©]/g, '').trim();
		if (!applied.has(appid)) rememberOriginalName(appid, overview.display_name);
		if (official && wantsOfficial(appid)) {
			if (overview.display_name !== official) {
				overview.display_name = official;
				applied.add(appid);
			}
		} else if (applied.has(appid)) {
			const original = getOriginalName(appid);
			if (original) overview.display_name = original;
			applied.delete(appid);
		}
	} catch (e) {
		console.warn('[GamePageEnhancer] official-name swap failed for ' + appid + ': ' + String(e));
	}
}

export function syncAllOfficialNames() {
	try {
		const all: any[] = Array.from((window.appStore as any)?.allApps ?? []);
		let count = 0;
		for (const app of all) {
			if (typeof app?.BIsShortcut === 'function' && app.BIsShortcut() && getMatchInfo(app.appid)) {
				syncOfficialName(app.appid);
				count++;
			}
		}
		console.log('[GamePageEnhancer] official names synced for ' + count + ' matched non-Steam game(s), ' + applied.size + ' renamed in memory');
	} catch (e) {
		console.warn('[GamePageEnhancer] syncAllOfficialNames failed: ' + String(e));
	}
}
