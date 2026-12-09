import { getLibraryDocument } from './dom';
import type { Achievement, AchievementData } from './matchStore';

/**
 * "View My Achievements" for a non-Steam game opens STEAM'S OWN achievements page, not a copy of it.
 *
 * Steam's page reads three entries of its react-query cache (module "achievements" queries, 2026-12):
 *   ['achievements', appid, 'schema']                       { appid, language, groups: [{ id, name, achievements: [...] }], schema_hash, schema_version }
 *   ['achievements', appid, 'globalpercentages']            { percentages: { [internal_key]: percent } }
 *   ['achievements', appid, 'user_achievements', steamid]   { appid, steamid, achievements: { [internal_key]: { unlocked, unlock_time } }, groups, schema_hash }
 * and derives everything else (summary, unlocked / locked split) from them. Filling them for the shortcut's appid and opening the route makes
 * Steam render the page with our data: its header (cover, playtime), blur, toolbar, list and whatever Steam redesigns next, with no copy to maintain.
 *
 * Self-healing: if the cache can't be found, or Steam's page does not show our list within a moment (a future Steam changed the data shape), the
 * caller falls back to our own page (achievementsOverlay.tsx) and this stays off until the next start. Only non-Steam shortcut ids are ever written,
 * so a real game's cache is never touched. Steam refetching an entry (stale, invalidated) would overwrite ours with an empty list: a cache
 * listener puts ours back.
 *
 * Gotcha: `schema.groups` must be an ARRAY (Steam's select calls groups.map). An object makes the page render an empty frame.
 */

type Seeded = { schema: any; global: any; user: any; steamid: string; sig: string };

const MARK = '__gpe';
const SHORTCUT_MIN = 0x80000000; // non-Steam shortcut ids have the top bit set; real appids never do
const seeded = new Map<number, Seeded>();
let qcCache: any;
let broken = '';
let unsub: (() => void) | undefined;
const log: string[] = [];
const note = (s: string) => {
	log.push(new Date().toISOString().slice(11, 19) + ' ' + s);
	if (log.length > 50) log.shift();
};

function queryClient(): any {
	if (qcCache) return qcCache;
	try {
		const api = (window as any).MILLENNIUM_API;
		qcCache = api?.findModuleExport?.((e: any) => e && typeof e.getQueryCache === 'function' && typeof e.setQueryData === 'function' && typeof e.invalidateQueries === 'function');
	} catch (e) {
		note('findModuleExport threw: ' + String(e));
	}
	if (!qcCache) {
		// same search without Millennium's helper
		try {
			let req: any;
			(globalThis as any).webpackChunksteamui?.push([[Symbol('gpe-qc')], {}, (r: any) => (req = r)]);
			for (const id of Object.keys(req?.m ?? {})) {
				let m: any;
				try {
					m = req(id);
				} catch {
					continue;
				}
				for (const v of Object.values<any>(m && typeof m === 'object' ? m : {})) {
					if (v && typeof v.getQueryCache === 'function' && typeof v.setQueryData === 'function') {
						qcCache = v;
						break;
					}
				}
				if (qcCache) break;
			}
		} catch (e) {
			note('webpack search threw: ' + String(e));
		}
	}
	return qcCache;
}

function viewerId(): string {
	const g = globalThis as any;
	return String(g.App?.m_CurrentUser?.strSteamID ?? g.App?.m_CurrentUser?.steamid ?? '');
}

const keys = (appid: number, steamid: string) => ({
	schema: ['achievements', appid, 'schema'],
	global: ['achievements', appid, 'globalpercentages'],
	user: ['achievements', appid, 'user_achievements', steamid],
});

/** What the page shows: unchanged = no new write (each write also starts new derived entries in Steam's cache, keyed by the update time). */
const sigOf = (list: Achievement[]) => list.map((a) => `${a.id}:${a.earned ? 1 : 0}:${a.time ?? 0}:${a.progress?.cur ?? ''}:${a.icon ?? ''}`).join('|');

function build(appid: number, steamid: string, list: Achievement[]): Seeded {
	const rows = list.map((a, i) => ({ a, key: i + 1 }));
	const schema = {
		[MARK]: 1,
		appid,
		language: 'english',
		groups: [
			{
				id: 0,
				name: '',
				archived: false,
				ispublic: true,
				developeronly: false,
				dlcappid: 0,
				order: 0,
				achievements: rows.map(({ a, key }) => ({
					internal_key: key,
					api_name: a.id,
					name: a.name || a.id,
					description: a.desc ?? '',
					hidden: !!a.hidden,
					archived: false,
					icon_achieved: a.icon ?? a.icongray ?? '',
					icon_unachieved: a.icongray || a.icon || '',
					groupid: 0,
				})),
			},
		],
		schema_hash: 1,
		schema_version: 1,
	};
	const percentages: Record<number, number> = {};
	for (const { a, key } of rows) if (typeof a.percent === 'number') percentages[key] = a.percent;
	const achievements: Record<number, any> = {};
	for (const { a, key } of rows)
		achievements[key] = { internal_key: key, unlocked: !!a.earned, unlock_time: a.earned ? Math.floor(a.time ?? 0) : 0, ...(a.progress ? { progress: a.progress.cur } : {}) };
	const done = list.filter((a) => a.earned).length;
	const user = {
		[MARK]: 1,
		appid,
		steamid,
		achievements,
		groups: { 0: { groupid: 0, is_achievable: true, completed_achievements: done, is_completed: done > 0 && done === list.length } },
		schema_hash: 1,
	};
	return { schema, global: { [MARK]: 1, percentages }, user, steamid, sig: sigOf(list) };
}

function write(appid: number, s: Seeded) {
	const qc = queryClient();
	const k = keys(appid, s.steamid);
	const at = Date.now();
	qc.setQueryData(k.schema, s.schema, { updatedAt: at });
	qc.setQueryData(k.global, s.global, { updatedAt: at });
	qc.setQueryData(k.user, s.user, { updatedAt: at });
}

/** Puts ours back when Steam refetches one of our entries (its servers know nothing about a shortcut id). */
function guard() {
	if (unsub) return;
	const cache = queryClient()?.getQueryCache?.();
	if (!cache?.subscribe) return;
	unsub = cache.subscribe((ev: any) => {
		const q = ev?.query;
		const k = q?.queryKey;
		if (ev?.type !== 'updated' || !Array.isArray(k) || k[0] !== 'achievements') return;
		const s = seeded.get(Number(k[1]));
		if (!s) return;
		const mine = k[2] === 'schema' ? s.schema : k[2] === 'globalpercentages' ? s.global : k[2] === 'user_achievements' ? s.user : undefined;
		// our entries carry a marker field (the cache copies data structurally, so identity can't be compared); a refetched one lacks it
		if (mine && q.state?.data?.[MARK] !== 1 && q.state?.fetchStatus === 'idle') {
			note('restored ' + k[2] + ' of ' + k[1] + ' after a refetch');
			setTimeout(() => queryClient().setQueryData(k, mine, { updatedAt: Date.now() }), 0);
		}
	});
}

/** Fills Steam's cache for a shortcut. False when it can't (not a shortcut, no list, no cache, broken earlier). */
export function seedNativeAchievements(appid: number, data: AchievementData): boolean {
	if (broken || appid < SHORTCUT_MIN || !data?.list?.length) return false;
	const steamid = viewerId();
	if (!steamid || !queryClient()) {
		broken = !steamid ? 'no viewer steamid' : 'no query client';
		note(broken);
		return false;
	}
	try {
		const s = build(appid, steamid, data.list);
		const old = seeded.get(appid);
		const q = queryClient().getQueryData(keys(appid, steamid).schema);
		if (old && old.sig === s.sig && old.steamid === steamid && q?.[MARK] === 1) return true; // already there
		seeded.set(appid, s);
		write(appid, s);
		guard();
		return true;
	} catch (e) {
		broken = 'seed threw: ' + String(e);
		note(broken);
		return false;
	}
}

/** Re-fills the cache of a game whose page was opened before when its list changed (a new unlock); unchanged lists write nothing. */
export function refreshNativeAchievements(appid: number, data: AchievementData) {
	if (seeded.has(appid)) seedNativeAchievements(appid, data);
}

const overlayEl = (doc: Document) => doc.querySelector('.AchievementsOverlayContainer') as HTMLElement | null;

/**
 * Seeds the cache, opens Steam's page and checks that our list is on it. Resolves false (and closes what it opened) when anything fails: the
 * caller then opens our own page.
 */
export async function openNativeAchievements(appid: number, data: AchievementData): Promise<boolean> {
	if (!seedNativeAchievements(appid, data)) return false;
	const doc = getLibraryDocument();
	const win = doc.defaultView as any;
	try {
		const nav = (globalThis as any).SteamUIStore?.WindowStore?.GetWindowInstanceFromWindow?.(win)?.Navigator;
		if (typeof nav?.MyAchievements !== 'function') throw new Error('no Navigator.MyAchievements');
		nav.MyAchievements(appid);
	} catch (e) {
		broken = 'open threw: ' + String(e);
		note(broken);
		return false;
	}
	// our first achievement's name on Steam's page = Steam rendered our data
	const probe = (data.list ?? []).map((a) => a.name).find(Boolean) ?? '';
	for (let i = 0; i < 30; i++) {
		await new Promise((r) => setTimeout(r, 100));
		const el = overlayEl(doc);
		if (el && probe && el.innerText.includes(probe)) {
			note('opened ' + appid);
			return true;
		}
	}
	broken = "Steam's page did not show the list";
	note(broken + ' (' + appid + ')');
	try {
		(overlayEl(doc)?.querySelector('[class*="CloseButton"]') as HTMLElement | null)?.click();
	} catch {
		/* gone */
	}
	return false;
}

// debugging aid (CDP): `__gpeNativeAch.status()`, `.log()`, `.reset()` (clears the "broken" flag so the next open tries Steam's page again)
(globalThis as any).__gpeNativeAch = {
	status: () => ({ broken, seeded: [...seeded.keys()], client: !!qcCache, viewer: viewerId() }),
	log: () => log.slice(),
	reset: () => {
		broken = '';
	},
	/** `force('off')` makes the next opens fail the way a future Steam might (tests the fallback to our own page); `force('')` undoes it */
	force: (why: string) => {
		broken = why;
	},
	open: openNativeAchievements,
};
