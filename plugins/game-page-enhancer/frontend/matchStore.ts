import { asJson } from './bridge';
import { breaks } from './diag/breaks';
import { storeFacts } from './webFetch';
import { resolveSteamId3 } from './steamUser';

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

let excluded = new Set<number>();

/** True when the user excluded this non-Steam game from matching (batch-select in settings). */
export function isExcluded(appid: number): boolean {
	return excluded.has(appid);
}

/** Every non-Steam shortcut that has a Steam match: `[shortcut appid, Steam appid]`. */
export function getAllMatches(): Array<[number, number]> {
	const out: Array<[number, number]> = [];
	for (const [k, v] of Object.entries(cache)) if (v && typeof v.appid === 'number' && v.appid > 0) out.push([Number(k), v.appid]);
	return out;
}

const matchListeners = new Set<() => void>();
/** Called after the match cache was reloaded (a match was added / removed / changed). */
export function onMatchesChanged(cb: () => void): () => void {
	matchListeners.add(cb);
	return () => matchListeners.delete(cb);
}

/** Backoff for reloading a cache after the backend was not answering (it restarts for ~10 s after every build and can still be starting when Steam opens). */
const RETRY_MS = [3000, 6000, 12000, 24000, 48000];
export function retryLoad(attempt: () => Promise<boolean>, onRecovered?: () => void, i = 0) {
	if (i >= RETRY_MS.length) return;
	setTimeout(() => {
		attempt()
			.then((ok) => (ok ? onRecovered?.() : retryLoad(attempt, onRecovered, i + 1)))
			.catch(() => retryLoad(attempt, onRecovered, i + 1));
	}, RETRY_MS[i]);
}

/** The saved matches without damaged ones: a name that is no text, or an AppID that is no number, made the page's Links box fail and stay off. Pure. */
export function soundMatches(info: Record<string, MatchInfo>): Record<string, MatchInfo> {
	if (breaks.oddmatch) return info;
	const out: Record<string, MatchInfo> = {};
	for (const [k, v] of Object.entries(info)) {
		if (!v || typeof v !== 'object' || (v.appid !== undefined && v.appid !== null && typeof v.appid !== 'number')) continue;
		out[k] = v.name === undefined || v.name === null || typeof v.name === 'string' ? v : { ...v, name: String(v.name) }; // a game called "1954" arrives as a number
	}
	return out;
}

function loadOverrides(): Promise<boolean> {
	return Promise.all([
		backend
			.get_override_info()
			.then(asJson<Record<string, MatchInfo>>)
			.then((info) => {
				cache = soundMatches(info ?? {});
				console.log('[GamePageEnhancer] match cache loaded: ' + Object.keys(cache).length + ' match(es)');
			}),
		backend
			.get_excluded()
			.then(asJson<{ excluded?: number[] }>)
			.then((r) => {
				excluded = new Set(r.excluded ?? []);
			}),
	])
		.then(() => {
			matchListeners.forEach((cb) => cb());
			return true;
		})
		.catch((e: unknown) => {
			console.error('[GamePageEnhancer] loading matches FAILED: ' + String(e));
			return false;
		});
}

export function refreshOverrideCache(): Promise<void> {
	return loadOverrides().then(() => undefined);
}

/** Start-up load: if the backend does not answer, tries again in the background and calls `onRecovered` once it worked. Always resolves. */
export function loadOverridesWithRetry(onRecovered?: () => void): Promise<void> {
	return loadOverrides().then((ok) => {
		if (!ok) retryLoad(loadOverrides, onRecovered);
	});
}

/** `overview.BIsShortcut()` (confirmed via the installed `steam-librarian` plugin) = "this page is a non-Steam entry". */
export function isShortcutApp(appid: number): boolean {
	const overview: any = window.appStore?.GetAppOverviewByAppID?.(appid);
	return typeof overview?.BIsShortcut === 'function' ? !!overview.BIsShortcut() : false;
}

/**
 * The non-Steam entry a launch / quit notification is about. Steam normally reports a shortcut under its own id, but its process tracker has
 * been seen to report one (Over the Hill, after its emulator was swapped) under only the LOW 24 BITS of that id (3452878809 -> 13549529: the
 * game ran, the library entry never saw it). An id that no overview knows is therefore matched against the shortcuts' low 24 bits; only a
 * single match counts, and Steam's own games (which always have an overview) are never touched. Returns 0 when it is not a non-Steam game.
 *
 * A game that names its own AppID (a steam_appid.txt or an emulator next to it, e.g. Selaco) is reported under that REAL id instead, so an id
 * the library does not know is also looked up among the matches. Several entries of one game (single player, multiplayer): the one Steam
 * started last, as Steam notes the start on the entry itself.
 */
export function shortcutOfLaunch(id: number): number {
	if (isShortcutApp(id)) return id;
	const store: any = window.appStore;
	const entry = store?.GetAppOverviewByAppID?.(id);
	if (!id || id > 0xffffff || (entry && !entry.__gpeStandIn)) return 0; // the stand-in of steamSections.tsx is no game in the library
	const started = (a: number): number => store?.GetAppOverviewByAppID?.(a)?.rt_last_time_played_or_installed ?? 0;
	const matched = getAllMatches()
		.filter(([a, real]) => real === id && isShortcutApp(a))
		.sort(([a], [b]) => started(b) - started(a));
	if (matched.length) return matched[0][0];
	let hit = 0;
	for (const [k, ov] of (store?.m_mapApps as Map<number, any> | undefined) ?? []) {
		if (typeof ov?.BIsShortcut === 'function' && ov.BIsShortcut() && (k & 0xffffff) === id) {
			if (hit) return 0; // two shortcuts share these bits: cannot tell which one it is
			hit = k;
		}
	}
	return hit;
}

export function getDisplayName(appid: number): string | undefined {
	const ov = window.appStore?.GetAppOverviewByAppID?.(appid) as any;
	// the game's real name, also while it is shown under a name of the user's choice (searches and link tokens use the real one)
	return ov?.__gpeOrig ?? ov?.display_name;
}

/** The name the art studio shows for a game: its name, else its Steam AppID, else (no Steam match) the shortcut's id. */
export function gameLabel(appid: number, real: number): string {
	return getDisplayName(appid) ?? (real ? `AppID ${real}` : `Game ${appid}`);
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
	category_ids?: number[];
	has_cards?: boolean;
	has_workshop?: boolean;
	reviews?: { desc: string; positive: number; total: number; percent: number };
	metacritic?: number;
	website?: string;
};

const infoCache = new Map<number, Promise<AppInfo>>();

// The facts of every matched game seen, kept between Steam starts: the store answers in ~1-2 s through the backend (which serves one
// call at a time), so a page used to show its links row and About panel only after that. Now a game seen before shows them at once
// from this copy, and the copy is refreshed quietly in the background (at most once a day per game).
const INFO_KEY = 'gpe-appinfo-v1';
const INFO_MAX = 250;
const INFO_FRESH_MS = 24 * 3600_000;
type Saved = Record<string, { at: number; info: AppInfo }>;
let saved: Saved | undefined;
function savedInfo(): Saved {
	if (saved) return saved;
	try {
		const raw = JSON.parse(localStorage.getItem(INFO_KEY) ?? '{}');
		saved = raw && typeof raw === 'object' ? raw : {};
	} catch {
		saved = {};
	}
	return saved!;
}
let infoSave: ReturnType<typeof setTimeout> | undefined;
function keepInfo(appid: number, info: AppInfo) {
	const all = savedInfo();
	all[String(appid)] = { at: Date.now(), info };
	const keys = Object.keys(all);
	if (keys.length > INFO_MAX) keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - INFO_MAX).forEach((k) => delete all[k]);
	clearTimeout(infoSave);
	infoSave = setTimeout(() => {
		try {
			localStorage.setItem(INFO_KEY, JSON.stringify(all));
		} catch {
			/* a convenience copy */
		}
	}, 1500);
}

/** The page reads the store itself (fast, frees the backend) and the backend adds the review summary; the backend's full call when the page can't. */
async function askInfoWeb(appid: number): Promise<AppInfo | null> {
	const reviews = backend
		.get_app_reviews(appid)
		.then((r) => asJson<{ ok: boolean; reviews?: AppInfo['reviews'] }>(r)?.reviews)
		.catch((): undefined => undefined);
	const facts = await storeFacts(appid);
	if (!facts) return null;
	const out = facts as AppInfo;
	if (out.ok) {
		const r = await reviews;
		if (r) out.reviews = r;
	}
	return out;
}

function askInfo(appid: number): Promise<AppInfo> {
	return askInfoWeb(appid)
		.then((web) => web ?? backend.get_app_info(appid).then(asJson<AppInfo>))
		.catch((e: unknown) => {
			console.warn('[GamePageEnhancer] get_app_info failed: ' + String(e));
			return { ok: false } as AppInfo;
		})
		.then((r) => {
			if (r?.ok) keepInfo(appid, r);
			return r;
		});
}

/** Store-page facts for a real Steam AppID (cached; kept between starts; backend caches too). Never rejects -- `{ ok: false }` on any failure. */
export function getAppInfo(appid: number): Promise<AppInfo> {
	let p = infoCache.get(appid);
	if (!p) {
		const kept = savedInfo()[String(appid)];
		if (kept?.info?.ok) {
			p = Promise.resolve(kept.info);
			if (Date.now() - kept.at > INFO_FRESH_MS) void askInfo(appid); // refreshed for next time; this page keeps what it showed
		} else {
			p = askInfo(appid).then((r) => {
				if (!r.ok) infoCache.delete(appid); // a failure (backend restarting) must not stick for the session
				return r;
			});
		}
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

export type Achievement = {
	id: string;
	name: string;
	desc?: string;
	hidden?: boolean;
	/** unlocked, but no longer in the game's list (removed in an update): Steam's "archived" (counted only because it was unlocked) */
	archived?: boolean;
	icon?: string;
	icongray?: string;
	earned: boolean;
	time?: number;
	/** share of all players who unlocked it, in percent (from Steam's schema) */
	percent?: number;
	/** for achievements that count something ("kill 50 enemies"): how far along, and the goal */
	progress?: { cur: number; max: number };
};
export type AchievementData = {
	ok: boolean;
	found: boolean;
	source?: string;
	path?: string;
	total?: number;
	earned?: number;
	/** no schema and a save that only lists unlocked ids: `total` is not the game's real total */
	partial?: boolean;
	/** the game has no save yet: every achievement is listed as locked */
	pending?: boolean;
	schema?: string;
	list?: Achievement[];
	/** when nothing was found: the folders that were searched, and the custom location (if any) that was tried */
	roots?: string[];
	custom?: string;
};

/** Where a list comes from that brings everything along and needs no Steam page: console games (retro.ts), Xbox games (xboxLive.ts). */
export type ListSource = {
	/** the game belongs here, whether its list is known yet or not */
	mine: (shortcut: number) => boolean;
	/** its list is known */
	link: (shortcut: number) => boolean;
	data: (shortcut: number) => Promise<AchievementData>;
	/** asks for news; true when there are some */
	refresh: (shortcut: number, force?: boolean) => Promise<boolean>;
	/** what is unlocked, for the watcher of a running game */
	digest: (shortcut: number) => Promise<{ ok: boolean; found: boolean; ids: { id: string; time?: number }[] }>;
};
const listSources: ListSource[] = [];
export const addListSource = (s: ListSource): void => void listSources.push(s);
export const sourceOf = (shortcut: number): ListSource | undefined => listSources.find((s) => s.mine(shortcut));
const linkedSource = (shortcut: number): ListSource | undefined => listSources.find((s) => s.link(shortcut));

/** Where a shortcut's achievements come from: its Steam game, 0 for a console or Xbox game (the list brings everything along), undefined for none. */
export const achGame = (shortcut: number): number | undefined => (linkedSource(shortcut) ? 0 : isExcluded(shortcut) ? undefined : getOverride(shortcut) || undefined);

const achievementCache = new Map<string, Promise<AchievementData>>();

/**
 * Achievement progress for a real Steam AppID (read-only, from emulator saves on disk). Cached per session;
 * `shortcutAppid` lets the backend also look in the game's own install folder.
 */
export function getAchievements(appid: number, shortcutAppid?: number, pending = false): Promise<AchievementData> {
	const own = shortcutAppid ? linkedSource(shortcutAppid) : undefined;
	if (own) return own.data(shortcutAppid!);
	const key = `${appid}:${shortcutAppid ?? 0}:${pending ? 'p' : ''}`;
	let p = achievementCache.get(key);
	if (!p) {
		p = resolveSteamId3()
			.then((id3) => backend.get_achievements(appid, shortcutAppid ?? 0, id3 ?? '', pending))
			.then(asJson<AchievementData>)
			.catch((e: unknown) => {
				console.warn('[GamePageEnhancer] get_achievements failed: ' + String(e));
				return { ok: false, found: false } as AchievementData;
			})
			.then((r) => {
				if (!r.ok) achievementCache.delete(key); // a failure must not stick for the session
				return r;
			});
		achievementCache.set(key, p);
	}
	return p;
}

/** Where a game's unlocks were read, as a sentence. */
export const sourceLine = (source: string) => (source === 'Epic Games' || source === 'GOG' || source === 'Xbox' || source === 'RetroAchievements' ? `From your ${source} account.` : `From ${source} save files on this PC.`);

/** Forget cached achievement results (after the save location changed, or to re-read the save files). */
export function clearAchievementCache() {
	achievementCache.clear();
}

// debugging aid (CDP): `await __gpeMatch.set(shortcutAppid, steamAppid, name)` matches a shortcut, `await __gpeMatch.clear(shortcutAppid)` removes the match
// debugging aid (CDP): `await __gpeInfoCheck(appid)` compares the page-built store facts with the backend's (they must be identical)
(globalThis as any).__gpeInfoCheck = async (appid: number) => ({ web: await askInfoWeb(appid), backend: asJson<AppInfo>(await backend.get_app_info(appid)) });
(globalThis as any).__gpeMatch = {
	set: async (shortcut: number, appid: number, name: string) => {
		await backend.set_override(shortcut, appid, name);
		await refreshOverrideCache();
	},
	clear: async (shortcut: number) => {
		await backend.set_override(shortcut, null as unknown as number, "");
		await refreshOverrideCache();
	},
};
