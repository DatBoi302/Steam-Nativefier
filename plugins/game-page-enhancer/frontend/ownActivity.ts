import { openAchievementsOverlay } from './achievementsOverlay';
import { breaks } from './diag/breaks';
import { getDisplayName, type Achievement, type AchievementData } from './matchStore';
import { openNativeAchievements } from './nativeAchievements';

/**
 * The owner's own unlocks as cards in Steam's Activity on a matched non-Steam page.
 *
 * Steam keeps an "activity" object per game (days, each with events) and draws whatever is in it. Ours is a second object of Steam's own class,
 * filled by Steam's own code, so the cards are Steam's. While the section is on screen the store answers with both together, sorted into the same days.
 * Steam's own object is never written to: what it saves and sends stays its own, and nobody else sees these cards. A new place unlocks are read from
 * needs nothing here: whatever `getAchievements` answers with a time is shown.
 *
 * The cards take no votes and comments: those live on Steam's servers under an unlock Steam does not know.
 */

const g = globalThis as any;
const UNLOCKED = 2; // Steam's event types, as its feed has them
const POSTED = 1002;
const DAY = 86400;

type Held = { real: number; users: number; list: Achievement[]; view: any; sig: string; last: any[]; both: WeakMap<object, { n: string; day: any }>; wrapped: WeakMap<object, any> };
const held = new Map<number, Held>();
const me = (): string => String(g.App?.m_CurrentUser?.strSteamID ?? '');
/** Some emulators write milliseconds. */
const seconds = (t?: number): number => (!t ? 0 : t > 1e12 ? Math.floor(t / 1000) : t);

function fill(h: Held): void {
	if (!h.view) return;
	const got = h.list.filter((a) => a.earned && seconds(a.time) > DAY).sort((a, b) => seconds(b.time) - seconds(a.time));
	const sig = got.map((a) => a.id + seconds(a.time)).join('|');
	if (sig === h.sig) return;
	h.sig = sig;
	const v = h.view;
	v.m_mapActivityByDay.clear();
	const known = new Map(got.map((a) => [a.id, { strID: a.id, strName: a.name, strDescription: a.desc ?? '', strImage: a.icon ?? '', flAchieved: a.percent, bHidden: false }]));
	v.m_AchievementMap.set(h.real, known);
	for (const a of got) {
		const event = { eventtype: () => UNLOCKED, eventtime: () => seconds(a.time), steamid_actor: () => me(), gameid: () => String(h.real), achievement_names: () => [a.id], toObject: () => ({ own: a.id }) };
		// asynchronous by name only: an unlock is in its day when the call returns
		Promise.resolve(v.AddUserNewsEvent(event)).catch((e: unknown) => console.warn('[GamePageEnhancer] own unlock not shown: ' + String(e)));
	}
	for (const d of v.m_mapActivityByDay.values()) for (const e of d.allEvents) e.commentThreads.splice(0);
}

const isMine = (e: any): boolean => e.eEventType === UNLOCKED && e.steamIDActor?.ConvertTo64BitString?.() === me();

function days(s: any, h: Held): any[] {
	const theirs: any[] = s.appActivityByDay;
	if (breaks.ownact || !h.view.m_mapActivityByDay.size) return theirs;
	const all = new Map<number, any>();
	for (const [k, d] of s.m_mapActivityByDay) if (d.BHasEvents()) all.set(Number(k), d);
	// older than what Steam has read so far: shown once "Load More" gets there, or it would stand between news that are not there yet
	const from = s.m_bNoMoreHistoryAvailable || !theirs.length ? 0 : s.GetOldestActivityTime();
	for (const [k, d] of h.view.m_mapActivityByDay) {
		const key = Number(k);
		if (key + DAY <= from) continue;
		const his = all.get(key);
		if (!his) all.set(key, d);
		else if (!his.allEvents.some(isMine)) all.set(key, together(h, his, d)); // also owned on Steam: Steam's card of that day is enough
	}
	const out = [...all].sort((a, b) => b[0] - a[0]).map(([, d]) => d);
	// the same answer for the same days: Steam draws the list again for every new one
	if (out.length !== h.last.length || out.some((d, i) => d !== h.last[i])) h.last = out;
	return h.last;
}

function together(h: Held, a: any, b: any): any {
	const n = `${h.sig.length}:${a.allEvents.length}:${b.allEvents.length}`;
	const had = h.both.get(a);
	if (had?.n === n) return had.day;
	const day = new a.constructor();
	for (const e of [...a.allEvents, ...b.allEvents]) day.AddEvent(e);
	day.SortEvents();
	h.both.set(a, { n, day });
	return day;
}

function wrap(s: any, h: Held): any {
	const had = h.wrapped.get(s);
	if (had) return had;
	const p = new Proxy(s, {
		get(t, k) {
			if (k === 'appActivityByDay') return days(t, h);
			if (k === 'lastAddedEventType') return days(t, h)[0]?.events[0]?.eEventType ?? 0;
			if (k === 'lastAddedPartnerEvent') return days(t, h).flatMap((d) => d.events).find((e) => e.eEventType === POSTED) ?? null;
			const v = t[k];
			return typeof v === 'function' ? v.bind(t) : v;
		},
		set(t, k, v) {
			t[k] = v;
			return true;
		},
	});
	h.wrapped.set(s, p);
	return p;
}

function patchStore(): boolean {
	const store = g.appActivityStore;
	if (typeof store?.GetAppActivity !== 'function') return false;
	if (store.GetAppActivity.__gpeOwn === held) return true;
	const orig = store.GetAppActivity.__gpeOrig ?? store.GetAppActivity; // after a hot reload: Steam's own, never our last one
	const ask: any = (id: number) => {
		const s = orig.call(store, id);
		const h = s && held.get(Number(id));
		if (!h) return s;
		try {
			if (!h.view) {
				h.view = new s.constructor(h.real);
				fill(h);
			}
			return wrap(s, h);
		} catch (e) {
			console.warn('[GamePageEnhancer] own unlocks in Activity: ' + String(e));
			held.delete(Number(id)); // Steam's list as it is
			return s;
		}
	};
	ask.__gpeOwn = held;
	ask.__gpeOrig = orig;
	store.GetAppActivity = ask;
	return true;
}

/** While a page's Activity is on screen: call before its first render, and what comes back when it leaves. */
export function holdOwnActivity(real: number): () => void {
	const h: Held = held.get(real) ?? { real, users: 0, list: [], view: null, sig: '', last: [], both: new WeakMap(), wrapped: new WeakMap() };
	h.users++;
	if (patchStore()) held.set(real, h);
	return () => void (!--h.users && held.delete(real));
}

/** The unlocks of the game on screen, at first and after every new one. Nothing happens when its Activity is not shown. */
export function setOwnActivity(real: number, data: AchievementData): void {
	const h = held.get(real);
	if (!h || !data.ok || !data.list) return;
	h.list = data.list;
	try {
		fill(h);
	} catch (e) {
		console.warn('[GamePageEnhancer] own unlocks in Activity: ' + String(e));
	}
}

/** A click on one's own card opens the list of the game on this page. */
export async function openOwnList(appid: number, real: number, data: AchievementData): Promise<void> {
	if (!(await openNativeAchievements(appid, data, real))) openAchievementsOverlay({ data, resolved: real, shortcutAppid: appid, gameName: getDisplayName(appid) ?? '' });
}
/** Is this inside the achievements of one of the owner's own cards? Read off what Steam drew it with. */
export function onOwnCard(e: Element | null): boolean {
	const key = e && Object.keys(e).find((k) => k.startsWith('__reactFiber'));
	let f = key ? (e as any)[key] : null;
	for (let i = 0; f && i < 40; i++, f = f.return) if (f.memoizedProps?.maxshown && f.memoizedProps.event) return isMine(f.memoizedProps.event);
	return false;
}

/** For Run diagnostics. */
export const ownActivityStatus = (real: number) => {
	const h = held.get(real);
	const earned = h?.list.filter((a) => a.earned) ?? [];
	const orig = g.appActivityStore?.GetAppActivity?.__gpeOrig?.call(g.appActivityStore, real);
	return {
		held: !!h,
		unlocked: earned.length,
		with_time: earned.filter((a) => seconds(a.time) > DAY).length,
		cards: h?.view ? [...h.view.m_mapActivityByDay.values()].reduce((n: number, d: any) => n + d.allEvents.length, 0) : 0,
		shown: h?.last.flatMap((d) => d.allEvents).filter(isMine).length ?? 0,
		/** must stay 0: ours in the object Steam saves */
		in_steams: orig ? orig.appActivityByDay.flatMap((d: any) => [...d.allEvents]).filter((e: any) => h?.view && [...h.view.m_mapActivityByDay.values()].some((d: any) => d.allEvents.includes(e))).length : 0,
	};
};
