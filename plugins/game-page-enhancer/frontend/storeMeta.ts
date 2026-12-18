import { getAllMatches, onMatchesChanged } from './matchStore';
import { registered } from './steamParts';
import { getStoreMetaEnabled } from './prefs';

/**
 * Steam tags + feature categories for matched non-Steam games.
 *
 * A real game's library overview carries `store_tag` (tag ids) and
 * `store_category` (category ids: Single-player, Co-op, Controller support,
 * Steam Cloud ...). Steam's own filters, Dynamic Collections and the "Tags" /
 * "Features" filter menus read exactly those, but a shortcut's are empty. For a
 * shortcut with a Steam match this module fetches the match's tag / category
 * ids (Steam's key-less `IStoreBrowseService/GetItems`, in batches, cached for
 * 30 days in localStorage) and writes them with the overview's own
 * `SetStoreTags` / `SetStoreCategories`, so the game takes part in every native
 * filter. A game's top-20 tag list often lacks its genres (RetroSpace is "Indie" on its store page, but
 * tag 492 isn't among its 20 tags), so each game's store genres (`appdetails?filters=genres`, one request
 * per game, paced) are mapped to their tag ids and added -- the "Indie" / "Action" ... filters then match
 * what the store page says. Re-applied whenever Steam reports overview changes (it may reset
 * them), a match changes, or the setting is switched on. Nothing is stored for
 * games without a match. Switching the setting off puts the empty sets back.
 */

type Meta = { t: number; tags: number[]; cats: number[]; /** 1 = the store genres were merged into `tags` */ g?: number };

const CACHE_KEY = 'gpe-store-meta-v1';
const TTL = 30 * 24 * 3600 * 1000;
const BATCH = 20;
const GENRE_PAUSE = 1300; // appdetails allows ~200 requests per 5 minutes

/** Store genre -> the tag id Steam's library filters know it by (names are the same on both sides). */
const GENRE_TAGS: Record<string, number> = {
	action: 19, adventure: 21, indie: 492, rpg: 122, simulation: 599, strategy: 9, casual: 597, racing: 699, sports: 701,
	'massively multiplayer': 128, 'free to play': 113, 'early access': 493, utilities: 87, 'animation & modeling': 872,
	'video production': 784, education: 1036, 'photo editing': 809, 'software training': 1445, 'audio production': 1027,
	'design & illustration': 84, 'game development': 13906, violent: 4667, gore: 4345, nudity: 6650, 'sexual content': 12095,
};

let meta: Record<string, Meta> = {};
let loaded = false;
let running: Promise<void> | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
const applied = new Set<number>(); // shortcut appids we wrote tags to (so "off" can undo them)

function load() {
	if (loaded) return;
	loaded = true;
	try {
		const raw = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null');
		if (raw && typeof raw === 'object') meta = raw;
	} catch {
		/* start empty */
	}
}

function save() {
	try {
		localStorage.setItem(CACHE_KEY, JSON.stringify(meta));
	} catch {
		/* a pure cache */
	}
}

const sameSet = (a: Iterable<number>, b: number[]) => {
	const sa = new Set(a);
	return sa.size === b.length && b.every((x) => sa.has(x));
};

/** Writes the cached tags / categories onto every matched shortcut's overview (cheap: only touches ones that differ). */
function apply() {
	const store = (globalThis as any).appStore;
	if (!store?.GetAppOverviewByAppID) return;
	if (getStoreMetaEnabled()) {
		for (const [shortcut, steam] of getAllMatches()) {
			const m = meta[String(steam)];
			const ov = store.GetAppOverviewByAppID(shortcut);
			if (!m || !ov || !('m_setStoreTags' in ov) || !('m_setStoreCategories' in ov)) continue;
			// what the overview's SetStoreTags / SetStoreCategories do (they take a protobuf message, which we don't have)
			if (!sameSet(ov.m_setStoreTags ?? [], m.tags)) ov.m_setStoreTags = new Set(m.tags);
			if (!sameSet(ov.m_setStoreCategories ?? [], m.cats)) ov.m_setStoreCategories = new Set(m.cats);
			applied.add(shortcut);
		}
		return;
	}
	for (const shortcut of Array.from(applied)) {
		const ov = store.GetAppOverviewByAppID(shortcut);
		if (ov && 'm_setStoreTags' in ov) {
			ov.m_setStoreTags = new Set();
			ov.m_setStoreCategories = new Set();
		}
		applied.delete(shortcut);
	}
}

async function fetchBatch(ids: number[]) {
	const input = {
		ids: ids.map((appid) => ({ appid })),
		context: { language: 'english', country_code: 'US' },
		data_request: { include_tag_count: 40 },
	};
	const res = await fetch('https://api.steampowered.com/IStoreBrowseService/GetItems/v1?input_json=' + encodeURIComponent(JSON.stringify(input)), { signal: AbortSignal.timeout(20_000) });
	if (!res.ok) throw new Error('HTTP ' + res.status);
	const json = await res.json();
	const now = Date.now();
	for (const it of json?.response?.store_items ?? []) {
		if (!it?.appid || it.success !== 1) continue;
		const c = it.categories ?? {};
		const cats: number[] = [...(c.supported_player_categoryids ?? []), ...(c.feature_categoryids ?? []), ...(c.controller_categoryids ?? [])];
		meta[String(it.appid)] = { t: now, tags: (it.tagids ?? []).slice(), cats: Array.from(new Set(cats)) };
	}
}

/** Adds a game's store genres to its tag list. Returns false when Steam asked us to slow down. */
async function mergeGenres(appid: number): Promise<boolean> {
	const m = meta[String(appid)];
	if (!m) return true;
	const res = await fetch(`https://store.steampowered.com/api/appdetails?appids=${appid}&filters=genres&l=english`, { signal: AbortSignal.timeout(20_000) });
	if (res.status === 429 || res.status === 403) return false;
	if (!res.ok) throw new Error('HTTP ' + res.status);
	const json = await res.json();
	const genres: Array<{ description?: string }> = json?.[String(appid)]?.data?.genres ?? [];
	const tags = new Set(m.tags);
	for (const g of genres) {
		const id = GENRE_TAGS[String(g.description ?? '').toLowerCase()];
		if (id) tags.add(id);
	}
	m.tags = Array.from(tags);
	m.g = 1; // also when the store has nothing (delisted / region-locked): don't ask again for 30 days
	return true;
}

/** Fetches what the cache lacks (or has stale), a few Steam apps per request with a pause between, then applies. */
export function syncStoreMeta(): Promise<void> {
	load();
	if (!getStoreMetaEnabled()) {
		apply();
		return Promise.resolve();
	}
	if (running) return running;
	running = (async () => {
		apply(); // whatever is cached goes on right away
		const now = Date.now();
		const wanted = Array.from(new Set(getAllMatches().map(([, steam]) => steam))).filter((id) => !meta[String(id)] || now - meta[String(id)].t > TTL);
		for (let i = 0; i < wanted.length; i += BATCH) {
			try {
				await fetchBatch(wanted.slice(i, i + BATCH));
			} catch (e) {
				console.warn('[GamePageEnhancer] store tag lookup failed: ' + String(e));
				break;
			}
			save();
			apply();
			await new Promise((r) => setTimeout(r, 600));
		}
		// genres, one game at a time (cached for good once merged)
		const needGenres = Array.from(new Set(getAllMatches().map(([, steam]) => steam))).filter((id) => meta[String(id)] && !meta[String(id)].g);
		let done = 0;
		for (const id of needGenres) {
			try {
				if (!(await mergeGenres(id))) {
					schedule(5 * 60_000); // rate-limited: try again later
					break;
				}
			} catch (e) {
				console.warn('[GamePageEnhancer] store genre lookup failed: ' + String(e));
				break;
			}
			if (++done % 6 === 0) {
				save();
				apply();
			}
			await new Promise((r) => setTimeout(r, GENRE_PAUSE));
		}
		if (done) {
			save();
			apply();
		}
	})().finally(() => {
		running = undefined;
	});
	return running;
}

function schedule(delay = 600) {
	clearTimeout(timer);
	timer = setTimeout((): void => {
		void syncStoreMeta();
	}, delay);
}

/** Re-applies when Steam reports overview changes (it can reset the sets), and when matches change. */
export function startStoreMeta() {
	onMatchesChanged(() => schedule(300));
	try {
		const g = globalThis as any;
		g.__gpeStoreReg?.unregister?.();
		g.__gpeStoreReg = registered(
			'store tags: app overview changes',
			g.SteamClient?.Apps,
			'RegisterForAppOverviewChanges',
			() => {
				load();
				if (getStoreMetaEnabled()) schedule(800);
			},
		);
	} catch (e) {
		console.warn('[GamePageEnhancer] could not watch app overview changes (tags): ' + String(e));
	}
	schedule(5000);
}

// debugging aid (CDP): `__gpeStoreMeta()` fetches + applies now; `__gpeStoreMeta.cache()` shows what is cached
(globalThis as any).__gpeStoreMeta = Object.assign(() => syncStoreMeta(), { cache: () => meta });
