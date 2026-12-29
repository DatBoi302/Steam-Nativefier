import { openAchievementsOverlay } from './achievementsOverlay';
import { breaks } from './diag/breaks';
import { loadNews, type NewsItem } from './activityFeed';
import { getDisplayName, type Achievement, type AchievementData } from './matchStore';
import { openNativeAchievements } from './nativeAchievements';
import { getFeed, getOwnUnlocks, type FeedKind } from './prefs';

/**
 * The owner's own unlocks as cards in Steam's Activity on a matched non-Steam page.
 *
 * Steam keeps an "activity" object per game (days, each with events) and draws whatever is in it. Ours is a second object of Steam's own class,
 * filled by Steam's own code, so the cards are Steam's. While the section is on screen the store answers with both together, sorted into the same days.
 * Steam's own object is never written to: what it saves and sends stays its own, and nobody else sees these cards. A new place unlocks are read from
 * needs nothing here: whatever `getAchievements` answers with a time is shown.
 *
 * Articles of other sites ("Press") become cards the same way, and what the owner does not want to see (prefs.ts `getFeed`) is left out of the answer.
 *
 * The cards take no votes and comments: those live on Steam's servers under an unlock Steam does not know.
 */

const g = globalThis as any;
const UNLOCKED = 2; // Steam's event types, as its feed has them
const POSTED = 1002;
const UPDATES = [12, 13, 14]; // small, regular and major update
const DAY = 86400;

type Held = { real: number; users: number; feed: FeedKind[]; own: boolean; list: Achievement[]; press: NewsItem[]; view: any; sig: string; last: any[]; made: Map<number, { n: string; day: any }>; wrapped: WeakMap<object, any> };
const held = new Map<number, Held>();
const me = (): string => String(g.App?.m_CurrentUser?.strSteamID ?? '');
/** Some emulators write milliseconds. */
const seconds = (t?: number): number => (!t ? 0 : t > 1e12 ? Math.floor(t / 1000) : t);

function fill(h: Held): void {
	if (!h.view) return;
	const got = h.list.filter((a) => a.earned && seconds(a.time) > DAY).sort((a, b) => seconds(b.time) - seconds(a.time));
	const sig = got.map((a) => a.id + seconds(a.time)).join('|') + '#' + h.press.map((n) => n.gid).join();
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
	for (const n of h.press) {
		const event = { eventtype: () => POSTED, eventtime: () => n.date, event_post_time: () => n.date, event_last_mod_time: () => n.date, steamid_actor: () => me(), gameid: () => String(h.real), clan_announcementid: () => n.gid, toObject: () => ({ press: n.gid }) };
		// what Steam's card draws; `eType` 28 = news, and the word over the title comes from it, so the site's name stands before the text
		const text = n.text.length > 190 ? n.text.slice(0, 190).replace(/\s+\S*$/, '') + '…' : n.text;
		const looks = { gid: n.gid, gidAnnouncement: n.gid, unTimeLastMod: n.date, appid: h.real, clanAccountID: 0, eType: 28, strCategory: n.feed || 'Press', strTitle: n.title, strSummary: n.feed ? `${n.feed} · ${text}` : text, strSubTitle: '', rtPostTime: n.date, rgCapsuleImages: n.thumb ? [n.thumb] : [] };
		Promise.resolve(v.AddUserNewsEvent(event, looks)).catch((e: unknown) => console.warn('[GamePageEnhancer] article not shown: ' + String(e)));
	}
	for (const d of v.m_mapActivityByDay.values()) for (const e of d.allEvents) e.commentThreads.splice(0);
}

/** The articles on screen, by the id their card has. */
const pressUrl = new Map<string, string>();
export const pressLink = (gid: string): string | undefined => pressUrl.get(gid);

const isMine = (e: any): boolean => e.eEventType === UNLOCKED && e.steamIDActor?.ConvertTo64BitString?.() === me();

/** Which check box an event belongs to; the owner's own unlocks have a switch of their own. */
function wanted(h: Held, e: any): boolean {
	if (breaks.feedall) return true;
	if (isMine(e)) return h.own;
	if (e.eEventType !== POSTED) return h.feed.includes('friends');
	if (pressUrl.has(e.announcementGID)) return h.feed.includes('press');
	return h.feed.includes(UPDATES.includes(e.preview?.eType) ? 'updates' : 'news');
}

/** The days as they are shown: Steam's and ours together, without what is switched off. A day that stays as it is stays the same object. */
function days(s: any, h: Held): any[] {
	const theirs: any[] = s.appActivityByDay;
	const ours: Map<number, any> = breaks.ownact || !h.view ? new Map() : h.view.m_mapActivityByDay;
	const his = new Map<number, any>();
	for (const [k, d] of s.m_mapActivityByDay) if (d.BHasEvents()) his.set(Number(k), d);
	// older than what Steam has read so far: shown once "Load More" gets there, or it would stand between news that are not there yet
	const from = s.m_bNoMoreHistoryAvailable || !theirs.length ? 0 : s.GetOldestActivityTime();
	const out: any[] = [];
	const keys = new Set([...his.keys(), ...[...ours.keys()].map(Number).filter((k) => k + DAY > from)]);
	for (const key of [...keys].sort((a, b) => b - a)) {
		const day = his.get(key);
		const all: any[] = day?.allEvents ?? [];
		const known = all.some(isMine); // also owned on Steam: Steam's card of that day is enough
		const mine: any[] = (ours.get(key)?.allEvents ?? []).filter((e: any) => !known || !isMine(e));
		const show = [...all, ...mine].filter((e) => wanted(h, e));
		if (!show.length) continue;
		if (day && !mine.length && show.length === all.length) {
			out.push(day);
			continue;
		}
		const n = show.map((e) => e.unUniqueID).join();
		let made = h.made.get(key);
		if (made?.n !== n) {
			const d = new (day ?? ours.get(key)).constructor();
			for (const e of show) d.AddEvent(e);
			d.SortEvents();
			h.made.set(key, (made = { n, day: d }));
		}
		out.push(made!.day);
	}
	// the same answer for the same days: Steam draws the list again for every new one
	if (out.length !== h.last.length || out.some((d, i) => d !== h.last[i])) h.last = out;
	return h.last;
}

function wrap(s: any, h: Held): any {
	const had = h.wrapped.get(s);
	if (had) return had;
	const p = new Proxy(s, {
		get(t, k) {
			if (k === 'appActivityByDay') return days(t, h);
			if (k === 'BHasEvents') return () => days(t, h).length > 0;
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
	const h: Held = held.get(real) ?? { real, users: 0, feed: [], own: false, list: [], press: [], view: null, sig: '', last: [], made: new Map(), wrapped: new WeakMap() };
	h.users++;
	h.feed = getFeed();
	h.own = getOwnUnlocks();
	if (h.feed.includes('press')) void addPress(h);
	if (patchStore()) held.set(real, h);
	return () => void (!--h.users && held.delete(real));
}

const pressOf = new Map<number, { at: number; items: NewsItem[] }>();
async function addPress(h: Held): Promise<void> {
	try {
		let hit = pressOf.get(h.real);
		if (!hit || Date.now() - hit.at > 30 * 60_000) {
			const got = await loadNews(h.real, 'all', 50);
			if (!got.ok) return;
			// an `eid`, or this name of the feed: the developer's own post, which Steam's list has
			hit = { at: Date.now(), items: (got.items ?? []).filter((n) => n.gid && n.date && !n.eid && n.feed !== 'Community Announcements') };
			pressOf.set(h.real, hit);
		}
		for (const n of hit.items) pressUrl.set(n.gid, n.url);
		h.press = hit.items;
		fill(h);
	} catch (e) {
		console.warn('[GamePageEnhancer] articles for Activity: ' + String(e));
	}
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

/** For Run diagnostics: how many events of each kind are on screen, and what is ticked. */
export const feedStatus = (real: number) => {
	const h = held.get(real);
	const n: Record<FeedKind | 'own', number> = { friends: 0, updates: 0, news: 0, press: 0, own: 0 };
	for (const e of h?.last.flatMap((d) => d.allEvents) ?? []) n[isMine(e) ? 'own' : e.eEventType !== POSTED ? 'friends' : pressUrl.has(e.announcementGID) ? 'press' : UPDATES.includes(e.preview?.eType) ? 'updates' : 'news']++;
	return { held: !!h, ticked: h?.feed ?? [], shown: n, articles: h?.press.length ?? 0 };
};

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
