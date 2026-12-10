import { getLibraryDocument } from './dom';
import { getCurrentAppid } from './pageWatcher';
import { getFriendAchievements, getFriendsGameplayRaw } from './friendsCompare';
import type { Achievement, AchievementData } from './matchStore';
import { TROPHY_IMG } from './achievementParts';
import { greyOf, prepareGrey } from './greyIcons';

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

type Seeded = { schema: any; global: any; user: any; steamid: string; sig: string; list: Achievement[]; real?: number; gameplay?: any; friends: Map<string, any> };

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
const sigOf = (list: Achievement[]) => list.map((a) => `${a.id}:${a.earned ? 1 : 0}:${a.time ?? 0}:${a.progress?.cur ?? ''}:${a.icon ?? ''}:${lockedArt(a) ?? ''}`).join('|');

/** Locked art Steam draws as it is: the developer's grey picture when it really is grey, else a greyscale copy (greyIcons) once ready. */
const lockedSource = (a: Achievement) => a.icongray || a.icon;
const lockedArt = (a: Achievement) => greyOf(lockedSource(a)) ?? lockedSource(a);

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
					archived: !!a.archived, // Steam then labels it "Archived" and counts it only while unlocked, as for its own games
					icon_achieved: a.icon || a.icongray || TROPHY_IMG, // no art (archived ids): our copy's trophy, not Steam's empty box
					icon_unachieved: lockedArt(a) || TROPHY_IMG,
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
	return { schema, global: { [MARK]: 1, percentages }, user, steamid, sig: sigOf(list), list, friends: new Map() };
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
		if (!Array.isArray(k)) return;
		const stale = ev?.type === 'updated' && q.state?.data?.[MARK] !== 1 && q.state?.fetchStatus === 'idle'; // Steam refetched one of ours
		// Steam's Compare picker: friends who played the matched game, and a picked friend's unlocks (both looked up under the shortcut's id)
		if (k[0] === 'FriendsGameplayInfo') {
			const s = seeded.get(Number(k[2]));
			if (s?.gameplay && stale) setTimeout(() => queryClient().setQueryData(k, s.gameplay, { updatedAt: Date.now() }), 0);
			return;
		}
		if (k[0] !== 'achievements') return;
		const s = seeded.get(Number(k[1]));
		if (!s) return;
		if (k[2] === 'user_achievements' && k[3] && String(k[3]) !== s.steamid) {
			const friend = String(k[3]);
			const have = s.friends.get(friend);
			if (!have && s.real && (ev?.type === 'added' || ev?.type === 'updated')) {
				s.friends.set(friend, 'loading');
				void friendUser(s, Number(k[1]), friend).then((u) => {
					s.friends.set(friend, u);
					queryClient().setQueryData(k, u, { updatedAt: Date.now() });
				});
			} else if (have && have !== 'loading' && stale) {
				setTimeout(() => queryClient().setQueryData(k, have, { updatedAt: Date.now() }), 0);
			}
			return;
		}
		if (ev?.type !== 'updated') return;
		const mine = k[2] === 'schema' ? s.schema : k[2] === 'globalpercentages' ? s.global : k[2] === 'user_achievements' ? s.user : undefined;
		// our entries carry a marker field (the cache copies data structurally, so identity can't be compared); a refetched one lacks it
		if (mine && q.state?.data?.[MARK] !== 1 && q.state?.fetchStatus === 'idle') {
			note('restored ' + k[2] + ' of ' + k[1] + ' after a refetch');
			setTimeout(() => queryClient().setQueryData(k, mine, { updatedAt: Date.now() }), 0);
		}
	});
}

/** A friend's unlocks of the matched Steam game, in the shape (and achievement keys) of our seeded list. */
async function friendUser(s: Seeded, appid: number, friend: string) {
	const got = s.real ? await getFriendAchievements(s.real, friend) : new Map();
	const achievements: Record<number, any> = {};
	let done = 0;
	s.list.forEach((a, i) => {
		const f = got.get(String(a.id).toLowerCase());
		if (f?.achieved) done++;
		achievements[i + 1] = { internal_key: i + 1, unlocked: !!f?.achieved, unlock_time: f?.achieved ? f.time : 0, ...(f?.max ? { progress: f.cur } : {}) };
	});
	return { [MARK]: 1, appid, steamid: friend, achievements, groups: { 0: { groupid: 0, is_achievable: true, completed_achievements: done, is_completed: done > 0 && done === s.list.length } }, schema_hash: 1 };
}

/** Friends who played the matched game, under the shortcut's id (what Steam's Compare picker lists). */
async function seedFriends(appid: number, s: Seeded) {
	if (!s.real || s.gameplay) return;
	const raw = await getFriendsGameplayRaw(s.real);
	if (!raw || seeded.get(appid) !== s) return;
	const { your_info: _mine, ...rest } = raw; // "you" stays the shortcut's own
	s.gameplay = { [MARK]: 1, ...rest };
	queryClient().setQueryData(['FriendsGameplayInfo', s.steamid, appid, true], s.gameplay, { updatedAt: Date.now() });
}

/** Fills Steam's cache for a shortcut. False when it can't (not a shortcut, no list, no cache, broken earlier). */
export function seedNativeAchievements(appid: number, data: AchievementData, real?: number): boolean {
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
		s.real = real ?? old?.real;
		if (old?.steamid === steamid) {
			s.gameplay = old.gameplay;
			// friends' unlocks are keyed by position in the list: keep them only while the order is the same
			if (old.list.map((a) => a.id).join('|') === s.list.map((a) => a.id).join('|')) s.friends = old.friends;
		}
		seeded.set(appid, s);
		write(appid, s);
		guard();
		void seedFriends(appid, s).catch(() => undefined);
		// colourful "grey" art: measured / converted in the background, then written again (the signature then differs)
		void prepareGrey(data.list.filter((a) => !a.earned).map(lockedSource))
			.then((news) => news && seeded.get(appid) === s && seedNativeAchievements(appid, data, real))
			.catch(() => undefined);
		return true;
	} catch (e) {
		broken = 'seed threw: ' + String(e);
		note(broken);
		return false;
	}
}

/** How many achievements are seeded for a shortcut (the overlay's buttons and window ask, overlayAchievements.ts). */
export function seededAchievements(appid: number): { total: number; done: number } | null {
	const s = seeded.get(appid);
	return s ? { total: s.list.length, done: s.list.filter((a) => a.earned).length } : null;
}

/** Re-fills the cache of a game whose page was opened before when its list changed (a new unlock); unchanged lists write nothing. */
export function refreshNativeAchievements(appid: number, data: AchievementData, real?: number) {
	if (seeded.has(appid)) seedNativeAchievements(appid, data, real);
}

const overlayEl = (doc: Document) => doc.querySelector('.AchievementsOverlayContainer') as HTMLElement | null;

/**
 * Seeds the cache, opens Steam's page and checks that our list is on it. Resolves false (and closes what it opened) when anything fails: the
 * caller then opens our own page.
 */
export async function openNativeAchievements(appid: number, data: AchievementData, real?: number): Promise<boolean> {
	if (!seedNativeAchievements(appid, data, real)) return false;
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

// ---- Steam's own Achievements SECTION on the game page (and its play bar stat) ----------------------------------------------------------
//
// Steam's play bar stat (`MiniAchievements`) reads the same cache, so seeding alone makes Steam draw it (playbarHost drops ours while Steam's
// shows). The right-column section is drawn only when the page's `GetSections()` (a class method; its name is not minified) lists
// "achievements"; for a shortcut it returns ["nonsteam", "notes", "screenshots"]. The wrapper below adds "achievements" for seeded shortcuts
// whose section the plugin hands to Steam, and the page is re-rendered. Steam then draws the section with its own hover cards, layout and
// theme. If the method is gone or the section does not appear, the wrapper stays inert and our own section is used.

const SECTION = 'achievements';
const sectionWanted = new Set<number>();
const pages = new Map<number, any>(); // the shortcut page component last rendered (one entry)
let sectionBroken = '';

function patchSections(): boolean {
	if (sectionBroken) return false;
	try {
		const api = (window as any).MILLENNIUM_API;
		const Page = api?.findModuleExport?.((e: any) => typeof e?.prototype?.GetSections === 'function' && typeof e.prototype.render === 'function');
		const proto = Page?.prototype;
		if (!proto) {
			sectionBroken = 'no GetSections on the app page';
			note(sectionBroken);
			return false;
		}
		if (proto.__gpeSectionsPatched === 1) return true;
		const orig = proto.__gpeOrigSections ?? proto.GetSections; // a hot reload wraps Steam's own method again, never our previous wrapper
		proto.__gpeOrigSections = orig;
		proto.GetSections = function (overview: any, details: any) {
			const r = orig.call(this, overview, details);
			try {
				const id = Number(overview?.appid);
				if (id >= SHORTCUT_MIN) {
					pages.clear(); // only the page on screen is ever re-rendered; no old page is kept alive
					pages.set(id, this);
				}
				if (!sectionBroken && sectionWanted.has(id) && seeded.has(id) && r instanceof Set && !r.has(SECTION)) {
					// the same Set while nothing changed (Steam memoizes it too; a new Set each render re-renders the columns)
					const memo: Set<string> | undefined = this.__gpeSections;
					if (memo && memo.size === r.size + 1 && [...r].every((x) => memo.has(x))) return memo;
					return (this.__gpeSections = new Set([...r, SECTION]));
				}
			} catch {
				/* Steam's own answer */
			}
			return r;
		};
		proto.__gpeSectionsPatched = 1;
		return true;
	} catch (e) {
		sectionBroken = 'patch threw: ' + String(e);
		note(sectionBroken);
		return false;
	}
}

/** The app page component showing this game: remembered by the wrapper, else found from the page's DOM (a page rendered before the wrapper). */
function pageOf(appid: number): any {
	const known = pages.get(appid);
	if (known) return known;
	const doc = getLibraryDocument();
	for (const el of Array.from(doc.querySelectorAll('[class*="AppDetails"], [class*="PlayBar"]')).slice(0, 40)) {
		const key = Object.keys(el).find((k) => k.startsWith('__reactFiber'));
		let f = key ? (el as any)[key] : null;
		for (let i = 0; f && i < 80; i++, f = f.return) {
			const inst = f.stateNode;
			if (inst && typeof inst.GetSections === 'function' && Number(inst.props?.overview?.appid) === appid) {
				pages.clear();
				pages.set(appid, inst);
				return inst;
			}
		}
	}
	return undefined;
}

function rerender(appid: number) {
	try {
		pageOf(appid)?.forceUpdate?.();
	} catch {
		/* page gone */
	}
}

/** Installs the GetSections wrapper at start, so every game page is known to it from its first render. */
export function startNativeAchievements() {
	patchSections();
}

/** Steam's section for this game: the element around one of our icons drawn outside our own UI (language-free, proves our data is used). */
function nativeSectionEl(doc: Document, data: AchievementData): Element | null {
	const icons = new Set<string>();
	for (const a of data.list ?? []) {
		if (a.icon) icons.add(a.icon);
		if (a.icongray) icons.add(a.icongray);
	}
	for (const img of Array.from(doc.querySelectorAll('img'))) {
		if (!icons.has(img.getAttribute('src') ?? '')) continue;
		if (img.closest('.gpe-ach, [data-gpe-pb], .AchievementsOverlayContainer, [class*="gpe-"]')) continue; // ours (panel, play bar, hover card, overlay)
		return img.closest('[class*="AppDetailsSectionContainer"]') ?? img;
	}
	return null;
}

// ---- the source line under Steam's section ("From gbe_fork save files on this PC."), the one thing Steam's own section can't say ----------

const NOTE = 'gpe-achsrc';
let noteObs: MutationObserver | undefined;
let noteFor: { appid: number; text: string; title: string } | undefined;

function placeNote(doc: Document) {
	if (!noteFor) return;
	const sec = seeded.get(noteFor.appid) ? nativeSectionEl(doc, { ok: true, found: true, list: seeded.get(noteFor.appid)!.list } as AchievementData) : null;
	const body = sec?.querySelector('[class*="Body"]');
	if (!body) return;
	const have = body.querySelector(':scope > .' + NOTE);
	if (have && have.textContent === noteFor.text) return;
	have?.remove();
	const el = doc.createElement('div');
	el.className = NOTE + ' gpe-muted';
	el.style.cssText = 'font-size:12px;line-height:1.4;margin:8px 0 10px;';
	el.textContent = noteFor.text;
	el.title = noteFor.title;
	// above Steam's "View My Achievements" button, where our own section says it
	const btn = Array.from(body.children).find((c) => c.tagName === 'BUTTON' || String(c.className).includes('DialogButton'));
	body.insertBefore(el, btn ?? null);
}

/** Shows (or, with no text, removes) the source line under Steam's section; put back synchronously when Steam re-renders the column. */
function setSourceNote(doc: Document, appid: number, text: string, title: string) {
	noteObs?.disconnect();
	noteObs = undefined;
	doc.querySelectorAll('.' + NOTE).forEach((n) => n.remove());
	noteFor = text ? { appid, text, title } : undefined;
	if (!noteFor) return;
	placeNote(doc);
	const col = doc.querySelector('.RightColumn');
	const View = (doc.defaultView as any)?.MutationObserver as typeof MutationObserver | undefined;
	if (!col || !View) return;
	noteObs = new View(() => {
		if (!noteFor || !doc.contains(col) || getCurrentAppid() !== noteFor.appid) { // another page: stop (it is set again on the next visit)
			noteObs?.disconnect();
			noteObs = undefined;
			return;
		}
		if (!col.querySelector('.' + NOTE)) placeNote(doc);
	});
	noteObs.observe(col, { childList: true, subtree: true });
}

/**
 * Hands the game page's Achievements section to Steam: seeds the cache, lets the page list the section, re-renders it and checks that Steam
 * drew our achievements. False (and nothing left changed) when it can't; the caller then mounts our own section.
 */
export async function showNativeSection(appid: number, data: AchievementData, real?: number): Promise<boolean> {
	if (!seedNativeAchievements(appid, data, real) || !patchSections()) return false;
	const doc = getLibraryDocument();
	const was = sectionWanted.has(appid);
	sectionWanted.add(appid);
	if (!was) rerender(appid);
	for (let i = 0; i < 30; i++) {
		if (nativeSectionEl(doc, data)) {
			const src = data.source && data.source !== 'saved copy' ? `From ${data.source} save files on this PC.` : '';
			setSourceNote(doc, appid, src, data.path ?? '');
			return true;
		}
		await new Promise((r) => setTimeout(r, 100));
	}
	sectionBroken = "Steam's section did not show the list";
	note(sectionBroken + ' (' + appid + ')');
	sectionWanted.delete(appid);
	rerender(appid);
	return false;
}

/** Our own section is used for this game (left column chosen, pending list): Steam's is taken off the page again. */
export function hideNativeSection(appid: number) {
	if (noteFor?.appid === appid) setSourceNote(getLibraryDocument(), appid, '', '');
	if (sectionWanted.delete(appid)) rerender(appid);
}

/** Takes our data out of Steam's cache (achievements switched off): Steam's section and play bar stat go away. */
export function clearNativeAchievements(appid: number) {
	const s = seeded.get(appid);
	hideNativeSection(appid);
	if (!s) return;
	seeded.delete(appid);
	try {
		const k = keys(appid, s.steamid);
		for (const key of [k.schema, k.global, k.user, ['FriendsGameplayInfo', s.steamid, appid, true]]) queryClient()?.removeQueries?.({ queryKey: key, exact: true });
		for (const f of s.friends.keys()) queryClient()?.removeQueries?.({ queryKey: ['achievements', appid, 'user_achievements', f], exact: true });
	} catch {
		/* cache gone */
	}
	rerender(appid);
}

// debugging aid (CDP): `__gpeNativeAch.status()`, `.log()`, `.reset()` (clears the "broken" flag so the next open tries Steam's page again)
(globalThis as any).__gpeNativeAch = {
	status: () => ({ broken, sectionBroken, seeded: [...seeded.keys()], sections: [...sectionWanted], client: !!qcCache, viewer: viewerId() }),
	log: () => log.slice(),
	reset: () => {
		broken = '';
		sectionBroken = '';
	},
	/** `force('off')` makes the next opens fail the way a future Steam might (tests the fallback to our own page); `force('')` undoes it */
	force: (why: string) => {
		broken = why;
	},
	/** `forceSection('off')`: the game page uses our own section from the next visit on, like after a failed check; `forceSection('')` undoes it */
	forceSection: (why: string) => {
		sectionBroken = why;
	},
	showSection: showNativeSection,
	clear: clearNativeAchievements,
	open: openNativeAchievements,
};
