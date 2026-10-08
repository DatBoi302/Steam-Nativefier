import { asJson } from './bridge';

/**
 * Non-Steam entry -> Steam AppID matches (module-level cache; read and written
 * through direct imports, never a `window.__global` bridge -- see dev notes on
 * why), plus small helpers for facts about the page's game.
 */

export type MatchInfo = { appid: number; name?: string; source?: string; confidence?: number };

let cache: Record<string, MatchInfo> = {};

export function getMatchInfo(appid: number): MatchInfo | undefined {
	return cache[String(appid)];
}

export function getOverride(appid: number): number | undefined {
	return cache[String(appid)]?.appid;
}

export function refreshOverrideCache(): Promise<void> {
	return backend
		.get_override_info()
		.then(asJson<Record<string, MatchInfo>>)
		.then((info) => {
			cache = info ?? {};
			console.log('[GamePageEnhancer] match cache loaded: ' + Object.keys(cache).length + ' match(es)');
		})
		.catch((e: unknown) => console.error('[GamePageEnhancer] get_override_info FAILED: ' + String(e)));
}

/** `overview.BIsShortcut()` (confirmed via the installed `steam-librarian` plugin) = "this page is a non-Steam entry". */
export function isShortcutApp(appid: number): boolean {
	const overview: any = window.appStore?.GetAppOverviewByAppID?.(appid);
	return typeof overview?.BIsShortcut === 'function' ? !!overview.BIsShortcut() : false;
}

export function getDisplayName(appid: number): string | undefined {
	return window.appStore?.GetAppOverviewByAppID?.(appid)?.display_name;
}

export type AppInfo = {
	ok: boolean;
	name?: string;
	dlc_count?: number;
	short_description?: string;
	developers?: string[];
	publishers?: string[];
	release_date?: string;
	genres?: string[];
	categories?: string[];
	has_cards?: boolean;
	has_workshop?: boolean;
	reviews?: { desc: string; positive: number; total: number; percent: number };
	price?: { text: string; discount: number };
	metacritic?: number;
	website?: string;
};

const infoCache = new Map<number, Promise<AppInfo>>();

/** Store-page facts for a real Steam AppID (cached; backend caches too). Never rejects -- `{ ok: false }` on any failure. */
export function getAppInfo(appid: number): Promise<AppInfo> {
	let p = infoCache.get(appid);
	if (!p) {
		p = backend
			.get_app_info(appid)
			.then(asJson<AppInfo>)
			.catch((e: unknown) => {
				console.warn('[GamePageEnhancer] get_app_info failed: ' + String(e));
				return { ok: false } as AppInfo;
			});
		infoCache.set(appid, p);
	}
	return p;
}

export type GuessCandidate = { appid: number; name: string; confidence: number };
export type GuessOutcome = { done: boolean; candidates: GuessCandidate[] };

/** Result of the automatic first-visit guess, per page appid, so the "find this game" panel can show it. */
export const autoGuessOutcome = new Map<number, GuessOutcome>();

/**
 * The best title to build link URLs from: a matched non-Steam game's official
 * Steam name (what sites like Nexus/PCGamingWiki actually list) beats the
 * user's own shortcut name. Used only for URLs -- nothing displayed is ever
 * renamed. Trademark symbols stripped.
 */
export function getLinkName(appid: number): string | undefined {
	const name = getMatchInfo(appid)?.name || getDisplayName(appid);
	return name ? name.replace(/[™®©]/g, '').trim() : undefined;
}

/**
 * Pulls a Steam AppID out of whatever the user pastes: a store/community/SteamDB
 * URL (`.../app/2067820/RetroSpace/`), a `steam://` URL, `appid=123`, or just
 * the number. null when nothing usable is found.
 */
export function parseAppId(text: string): number | null {
	const t = text.trim();
	if (!t) return null;
	const patterns = [/\/app\/(\d{1,10})(?:[/?#]|$)/i, /[?&]appid=(\d{1,10})/i, /StoreAppPage\/(\d{1,10})/i, /nav\/games\/details\/(\d{1,10})/i, /^(\d{1,10})$/];
	for (const re of patterns) {
		const m = t.match(re);
		if (m) {
			const n = Number(m[1]);
			if (Number.isSafeInteger(n) && n > 0) return n;
		}
	}
	return null;
}

export type Achievement = { id: string; name: string; desc?: string; hidden?: boolean; icon?: string; icongray?: string; earned: boolean; time?: number };
export type AchievementData = { ok: boolean; found: boolean; source?: string; total?: number; earned?: number; list?: Achievement[] };

const achievementCache = new Map<number, Promise<AchievementData>>();

/** Achievement progress for a real Steam AppID (read-only, from emulator saves on disk). Cached per session. */
export function getAchievements(appid: number): Promise<AchievementData> {
	let p = achievementCache.get(appid);
	if (!p) {
		p = backend
			.get_achievements(appid)
			.then(asJson<AchievementData>)
			.catch((e: unknown) => {
				console.warn('[GamePageEnhancer] get_achievements failed: ' + String(e));
				return { ok: false, found: false } as AchievementData;
			});
		achievementCache.set(appid, p);
	}
	return p;
}
