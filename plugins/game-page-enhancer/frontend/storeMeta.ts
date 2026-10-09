import { getAllMatches, onMatchesChanged } from './matchStore';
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
 * filter. Re-applied whenever Steam reports overview changes (it may reset
 * them), a match changes, or the setting is switched on. Nothing is stored for
 * games without a match. Switching the setting off puts the empty sets back.
 */

type Meta = { t: number; tags: number[]; cats: number[] };

const CACHE_KEY = 'gpe-store-meta-v1';
const TTL = 30 * 24 * 3600 * 1000;
const BATCH = 20;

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
	const res = await fetch('https://api.steampowered.com/IStoreBrowseService/GetItems/v1?input_json=' + encodeURIComponent(JSON.stringify(input)));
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
		g.__gpeStoreReg = g.SteamClient?.Apps?.RegisterForAppOverviewChanges?.(() => {
			load();
			if (getStoreMetaEnabled()) schedule(800);
		});
	} catch (e) {
		console.warn('[GamePageEnhancer] could not watch app overview changes (tags): ' + String(e));
	}
	schedule(5000);
}

// debugging aid (CDP): `__gpeStoreMeta()` fetches + applies now; `__gpeStoreMeta.cache()` shows what is cached
(globalThis as any).__gpeStoreMeta = Object.assign(() => syncStoreMeta(), { cache: () => meta });
