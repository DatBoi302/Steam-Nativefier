import { hookProps } from '../../propsHook';
import { healAddress, withPlaytime } from '../../bigPicture';
import { appidFromPath, bigPath, inBigPicture } from '../../pageWatcher';
import { getLibraryDocument } from '../../dom';
import { getAppInfo, getAchievements, getAllMatches, getOverride, isShortcutApp, type AchievementData } from '../../matchStore';
import { refreshSocial } from '../../libraryLinks';
import { feedStatus, onOwnCard, ownActivityStatus } from '../../ownActivity';
import { isLabel } from '../../steamText';
import { getCurrentAppid, goQuietly } from '../../pageWatcher';
import { getCardsBox, getNonSteamWidgets, getOwnUnlocks, getPlaybarHidden, getReviewBox, inScope, getFeed, getWorkshopBox, setFeed, type FeedKind } from '../../prefs';
import { isStandIn, NAMES, sectionStatus } from '../../steamSections';
import { getFriendsGameplayRaw } from '../../friendsCompare';
import { register } from '../runner';
import { F, P, S } from '../types';

/** Steam's own Activity, Friends who play, Trading cards and My review on the open page of a matched non-Steam game. */

const g = globalThis as any;
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const host = (mark: string): HTMLElement | null => getLibraryDocument().querySelector<HTMLElement>(`[data-gpe-${mark}]`);
const openPage = (): { appid: number; real: number } | null => {
	const appid = getCurrentAppid();
	const real = appid && isShortcutApp(appid) ? getOverride(appid) : 0;
	return appid && real ? { appid, real } : null;
};
/** The open page when it is one, else the first matched game of the library is opened. */
const matchedPage = async (): Promise<{ appid: number; real: number } | null> => {
	const now = openPage();
	if (now) return now;
	const first = getAllMatches().find(([a, r]) => r > 0 && isShortcutApp(a) && g.appStore?.GetAppOverviewByAppID?.(a));
	if (!first) return null;
	goQuietly('/library/app/' + first[0]);
	for (let i = 0; i < 40 && getCurrentAppid() !== first[0]; i++) await wait(100);
	await wait(600);
	return openPage();
};

/** Reads only. Break: `steamsec`. */
register({
	id: 'steam.sections',
	group: 'game page',
	title: 'Steam still has the sections we borrow (Featured, Activity, Friends who play, Trading cards, Workshop, My review)',
	run: () => {
		const s = sectionStatus();
		return s.found.length === NAMES.length ? P(s.found.join(', '), s) : F(`${s.problem}; found: ${s.found.join(', ') || 'none'}. Pages show our news list instead`, 'frontend/steamSections.tsx pageLayout, read', s);
	},
});

/** Break: `steamsec` or `standin` (reload the page after it). */
register({
	id: 'page.social',
	group: 'game page',
	title: 'Steam draws its own Activity and Friends who play on a matched page',
	limitMs: 15_000,
	run: async () => {
		const page = await matchedPage();
		if (!page) return S('not covered on this PC: no non-Steam game is matched');
		if (!getNonSteamWidgets()) return S('widgets on non-Steam pages are switched off');
		const want: string[] = [];
		if (inScope('activity', true, page.appid)) want.push('activity');
		if (inScope('friends', true, page.appid)) want.push('friends');
		if (getCardsBox()) want.push('cards');
		if (getReviewBox()) want.push('review');
		if (!want.length) return S('all of them are switched off, or the plugin’s news list is chosen');
		const answer = want.includes('friends') ? await getFriendsGameplayRaw(page.real) : null;
		const friends = answer ? ['in_game', 'played_recently', 'played_ever', 'in_wishlist'].reduce((n, k) => n + (answer[k]?.length ?? 0), 0) : -1;
		const text = (n: string): number => (host(n === 'activity' ? 'news' : n)?.innerText ?? '').trim().length;
		for (let i = 0; i < 30 && (want.some((n) => (sectionStatus().shown as any)[n]?.appid !== page.appid) || (want.includes('activity') && !text('activity')) || (friends > 0 && !text('friends'))); i++) await wait(200);
		const s = sectionStatus();
		const owned = !isStandIn(g.appStore?.GetAppOverviewByAppID?.(page.real));
		const data = { real: page.real, in_library: owned, friends_answer: friends, letters: Object.fromEntries(want.map((n) => [n, text(n)])), ...s };
		const ours = want.map((n) => [n, (s.shown as any)[n]] as const).filter(([, x]) => x?.appid !== page.appid || x.by !== 'steam');
		if (ours.length) return F(ours.map(([n, x]) => `${n}: ${x?.why || 'not put on the page'}`).join('; '), 'frontend/steamSections.tsx SteamSection, libraryLinks.tsx injectSocial', data);
		if (want.includes('activity') && !text('activity')) return F('Activity is empty, not even Steam’s “no activity” line', 'frontend/steamSections.tsx', data);
		const box = want.includes('activity') ? host('news')! : null;
		const short = box ? Math.round(box.parentElement!.getBoundingClientRect().width - box.getBoundingClientRect().width) : 0;
		if (short > 40) return F(`Activity has ${short} px less room than on a Steam game’s page`, 'frontend/dom.ts .gpe-host:has(> .gpe-steamsec)', data);
		const bare = want.filter((n) => !text(n) && (host(n === 'activity' ? 'news' : n)?.getBoundingClientRect().height ?? 0) > 1);
		if (bare.length) return F(`an empty box takes room: ${bare.join(', ')}`, 'frontend/dom.ts .gpe-steamsec:empty', data);
		if (friends > 0 && !text('friends')) return F(`Steam names ${friends} friends, the box is empty`, 'frontend/steamSections.tsx', data);
		return P(`${want.join(', ')} by Steam; ${friends < 0 ? 'friends not asked' : friends + ' friends'}`, data);
	},
});

/** Clicks a post and closes it again. Break: `postnav` (reload the page after it). */
register({
	id: 'page.post',
	group: 'game page',
	title: 'A post in Activity opens on the page of the game',
	limitMs: 15_000,
	run: async () => {
		const page = await matchedPage();
		if (!page) return S('not covered on this PC: no non-Steam game is matched');
		if (sectionStatus().shown.activity?.by !== 'steam') return S('Steam’s Activity is not on this page');
		const mgr = g.MainWindowBrowserManager;
		const at = (): string => mgr?.m_lastLocation?.pathname ?? '';
		const start = at();
		const picture = (): HTMLElement | undefined => [...(host('news')?.querySelectorAll<HTMLElement>('img') ?? [])].find((e) => e.getBoundingClientRect().width > 100);
		for (let i = 0; i < 30 && !picture(); i++) await wait(200); // the news come after the friends
		const post = picture();
		if (!post) return S('no post with a picture here');
		post.click();
		for (let i = 0; i < 25 && !mgr?.m_lastLocation?.state?.event_to_show && at() === start; i++) await wait(100);
		const now = at();
		const shown = mgr?.m_lastLocation?.state?.event_to_show;
		if (shown || now !== start) mgr.m_history.goBack();
		await wait(400);
		const data = { start, now, shown };
		if (now !== start) return F('the click left the page', 'frontend/steamSections.tsx navigatorFor', data);
		return shown ? P('opens over the page', data) : F('the click did nothing', 'frontend/steamSections.tsx navigatorFor, activityFeed.tsx openEventPopover', data);
	},
});

/** A matched game with an unlock that has a date: the open page's, else the first of the library (reads only what is saved, at most 80 games). */
const withUnlock = async (): Promise<{ appid: number; real: number; data: AchievementData } | null> => {
	const now = openPage();
	const all = getAllMatches().filter(([a, r]) => r > 0 && isShortcutApp(a) && g.appStore?.GetAppOverviewByAppID?.(a)).map(([appid, real]) => ({ appid, real }));
	const recent = (x: { appid: number }): number => g.appStore.GetAppOverviewByAppID(x.appid)?.rt_last_time_played ?? 0;
	for (const x of [...(now ? [now] : []), ...all.sort((a, b) => recent(b) - recent(a)).slice(0, 80)]) {
		const data = await getAchievements(x.real, x.appid);
		if (data.ok && data.found && data.list?.some((a) => a.earned && a.time)) return { ...x, data };
	}
	return null;
};

/** Opens one card and comes back. Break: `ownact`. */
register({
	id: 'page.own',
	group: 'game page',
	title: 'Your own unlocks stand in Activity, and never in what Steam saves',
	limitMs: 25_000,
	run: async () => {
		if (!getNonSteamWidgets() || !getOwnUnlocks()) return S('switched off');
		const it = await withUnlock();
		if (!it) return S('not covered on this PC: no matched game has an unlock with a date');
		if (getCurrentAppid() !== it.appid) goQuietly('/library/app/' + it.appid);
		if (!inScope('activity', true, it.appid)) return S('Activity is switched off for this game');
		let s = ownActivityStatus(it.real);
		for (let i = 0; i < 50 && !s.shown; i++) {
			await wait(200);
			s = ownActivityStatus(it.real);
		}
		const data = { appid: it.appid, real: it.real, source: it.data.source, ...s };
		if (s.in_steams) return F(`${s.in_steams} of our cards are in Steam’s own list, which it saves`, 'frontend/ownActivity.ts', data);
		if (!s.held || !s.cards) return F('the unlocks did not become cards', 'frontend/ownActivity.ts fill, patchStore', data);
		if (!s.shown) {
			const act = g.appActivityStore.GetAppActivity(it.real);
			const newest = Math.max(...it.data.list!.filter((a) => a.earned && a.time).map((a) => (a.time! > 1e12 ? a.time! / 1000 : a.time!)));
			return act && !act.m_bNoMoreHistoryAvailable && newest < act.GetOldestActivityTime() ? S('the unlocks are older than what Steam has read: they come with “Load More”') : F('no card of ours is in the list', 'frontend/ownActivity.ts days', data);
		}
		// a click on one opens this game's list, not the empty one of a copy that is not owned
		const mgr = g.MainWindowBrowserManager;
		const at = (): string => mgr?.m_lastLocation?.pathname ?? '';
		const start = at();
		const names = new Set(it.data.list!.filter((a) => a.earned).map((a) => a.name));
		const card = [...(host('news')?.querySelectorAll<HTMLElement>('[role=link]') ?? [])].find((e) => [...e.querySelectorAll('div')].some((d) => !d.childElementCount && names.has(d.textContent ?? '')) && onOwnCard(e));
		if (card && isStandIn(g.appStore?.GetAppOverviewByAppID?.(it.real))) {
			card.click();
			for (let i = 0; i < 25 && at() === start; i++) await wait(100);
			const now = at();
			await wait(300);
			if (now !== start) mgr.m_history.goBack();
			await wait(500);
			if (!now.includes(String(it.appid)) || (now === start && !g.__gpeAchOverlay?.isOpen?.())) return F(`a click on your card opens ${now}`, 'frontend/steamSections.tsx click, ownActivity.ts onOwnCard', data);
			if (now === start) g.__gpeAchOverlay.close();
		}
		return P(`${s.shown} day${s.shown > 1 ? 's' : ''} with your unlocks (${s.with_time} of ${s.unlocked} have a date)`, data);
	},
});

/** Ticks each kind alone for a moment and puts the choice back. Break: `feedall`. */
register({
	id: 'page.feed',
	group: 'game page',
	title: 'Activity shows the kinds of news that are ticked, and no others',
	limitMs: 25_000,
	run: async () => {
		const page = await matchedPage();
		if (!page) return S('not covered on this PC: no non-Steam game is matched');
		if (!getNonSteamWidgets() || !inScope('activity', true, page.appid)) return S('Activity is switched off');
		const was = localStorage.getItem('gpe-activity-shows');
		const seen: Record<string, number> = {};
		const bad: string[] = [];
		const kinds: FeedKind[] = ['friends', 'updates', 'news', 'press'];
		try {
			for (const only of kinds) {
				for (const k of kinds) if (getFeed().includes(k) !== (k === only)) setFeed(k, k === only);
				refreshSocial();
				let s = feedStatus(page.real);
				for (let i = 0; i < (only === 'press' ? 40 : 15) && !s.shown[only]; i++) await wait(100), (s = feedStatus(page.real));
				seen[only] = s.shown[only];
				const other = kinds.filter((k) => k !== only && s.shown[k]);
				if (other.length) bad.push(`with only ${only} ticked it shows ${other.join(', ')}`);
				if (only === 'press' && s.articles && !s.shown.press) {
					const act = g.appActivityStore.GetAppActivity(page.real);
					if (act?.m_bNoMoreHistoryAvailable) bad.push(`${s.articles} articles, none shown`);
				}
			}
			if (bad.length) return F(bad.join('; '), 'frontend/ownActivity.ts wanted, days', seen);
			return Object.values(seen).some(Boolean) ? P(kinds.map((k) => `${k} ${seen[k]}`).join(', '), seen) : S('this game has no activity');
		} finally {
			if (was === null) localStorage.removeItem('gpe-activity-shows');
			else localStorage.setItem('gpe-activity-shows', was);
			refreshSocial();
		}
	},
});

/** Reads the store's facts of up to 40 matched games to find one with a Workshop. Break: `steamsec`. */
register({
	id: 'page.workshop',
	group: 'game page',
	title: 'Steam’s Workshop box stands on the page of a game that has one',
	limitMs: 40_000,
	run: async () => {
		if (!getNonSteamWidgets() || !getWorkshopBox()) return S('switched off');
		const now = openPage();
		const all = getAllMatches().filter(([a, r]) => r > 0 && isShortcutApp(a) && g.appStore?.GetAppOverviewByAppID?.(a)).map(([appid, real]) => ({ appid, real }));
		const recent = (x: { appid: number }): number => g.appStore.GetAppOverviewByAppID(x.appid)?.rt_last_time_played ?? 0;
		let it: { appid: number; real: number } | undefined;
		for (const x of [...(now ? [now] : []), ...all.sort((a, b) => recent(b) - recent(a)).slice(0, 40)]) if ((await getAppInfo(x.real).catch(() => null))?.has_workshop) { it = x; break; }
		if (!it) return S('not covered: none of the last 40 matched games has a Workshop');
		if (getCurrentAppid() !== it.appid) goQuietly('/library/app/' + it.appid);
		const box = (): HTMLElement | null => (getCurrentAppid() === it!.appid ? host('workshop') : null);
		for (let i = 0; i < 40 && !box()?.innerText?.trim(); i++) await wait(200);
		const s = (sectionStatus().shown as any).workshop;
		const data = { ...it, letters: box()?.innerText?.trim().length ?? 0, ...s };
		if (!box()) return F('it was not put on the page', 'frontend/libraryLinks.tsx injectSocial', data);
		return s?.by === 'steam' && data.letters ? P(`${data.letters} letters`, data) : F(s?.why || 'the box is empty', 'frontend/steamSections.tsx SteamSection details', data);
	},
});

/** Break: `featfold`. */
register({
	id: 'page.featured',
	group: 'game page',
	title: 'Featured folds down to its coloured bar',
	run: async () => {
		const doc = getLibraryDocument();
		const bar = [...doc.querySelectorAll<HTMLElement>('div')].find((e) => /^[^]+$/.test(e.textContent ?? '') && e.childElementCount <= 1 && e.nextElementSibling && isLabel(e, 'featured'));
		if (!bar) return S('not covered: Steam features nothing on the open page');
		if (!inScope('fold', isShortcutApp(getCurrentAppid() ?? 0), getCurrentAppid() ?? 0)) return S('folding is switched off');
		const fold = g.__gpeFold;
		const sec = bar.closest<HTMLElement>('[data-gpe-coll]');
		if (!sec || !bar.querySelector('.gpe-chev')) return F('Featured has no arrow', 'frontend/widgetCollapse.ts featuredBar, decorate');
		const was = sec.hasAttribute('data-gpe-collapsed');
		if (was) return P('folded by you');
		bar.scrollIntoView({ block: 'center' });
		await wait(200);
		const open = sec.offsetHeight;
		fold.set('featured', true);
		await wait(900);
		const shut = sec.offsetHeight;
		const seen = bar.getBoundingClientRect();
		const there = doc.elementFromPoint(seen.left + 20, seen.top + seen.height / 2);
		const view = seen.top > 0 && seen.bottom < doc.defaultView!.innerHeight;
		fold.set('featured', false);
		await wait(900);
		const data = { open, shut, bar: Math.round(seen.height), again: sec.offsetHeight };
		if (view && !bar.contains(there)) return F('folded, its bar is gone too', 'frontend/widgetCollapse.ts KEEP_CLIP', data);
		if (shut > seen.height + 24 || seen.height < 10) return F(`folded it is ${shut} px high, its bar ${Math.round(seen.height)}`, 'frontend/widgetCollapse.ts setFolded keep', data);
		return Math.abs(sec.offsetHeight - open) > 2 ? F('it does not open to its old height', 'frontend/widgetCollapse.ts setFolded', data) : P(`${open} px open, ${shut} px folded`, data);
	},
});

/** NEVER opens Big Picture (it takes the screen and the keyboard; the owner, 2026-12-29): made-up pages and a made-up window store. Breaks: `bigpage`, `bigaddress`, `bigtime`. */
register({
	id: 'page.big',
	group: 'game page',
	title: 'Big Picture: game pages are noticed, and Steam can reload afterwards',
	run: () => {
		const store = Object.getPrototypeOf((globalThis as any).SteamUIStore?.WindowStore ?? {});
		if (!('GamepadUIMainWindowInstance' in store)) return F('Steam’s window store has no Big Picture window any more', 'frontend/pageWatcher.ts bigPath');
		const ui = { MainInstanceUIMode: 4, WindowStore: { GamepadUIMainWindowInstance: { m_history: { location: { pathname: '/library/app/123/tab/GameInfo' } } } } };
		if (appidFromPath(bigPath(ui) ?? '') !== 123) return F('a game page in Big Picture is not noticed', 'frontend/pageWatcher.ts bigPath');
		if (bigPath({ ...ui, MainInstanceUIMode: 7 }) !== null) return F('the desktop is taken for Big Picture', 'frontend/pageWatcher.ts bigPath');
		const home = 'https://steamloopback.host/index.html?A=1';
		let now = '';
		const page = (pathname: string): any => ({
			location: { pathname, origin: 'https://steamloopback.host' },
			performance: { getEntriesByType: () => [{ name: home }] },
			history: { replaceState: (_a: unknown, _b: string, url: string) => (now = url) },
		});
		healAddress(page('/index.html'));
		if (now) return F('the address is changed when nothing is wrong with it', 'frontend/bigPicture.ts healAddress');
		healAddress(page('/routes/library/app/123/tab/GameInfo'));
		if (now !== home) return F('the address Big Picture leaves behind stays: the next reload opens a Save As window', 'frontend/bigPicture.ts healAddress');
		if (!inBigPicture() && location.pathname.startsWith('/routes/')) return F('Steam’s page has a Big Picture address right now', 'frontend/bigPicture.ts healAddress');
		const bar = (appid: number): any => withPlaytime({ overview: { appid, minutes_playtime_forever: 90, rt_last_time_played: 1.7e9 }, details: { nPlaytimeForever: 0, rtLastTimePlayed: 0 } })?.details;
		const pages = getPlaybarHidden('nonsteam');
		if (!pages.includes('playtime') && bar(3e9)?.nPlaytimeForever !== 90) return F('the play bar does not get the play time', 'frontend/bigPicture.ts withPlaytime');
		if (!pages.includes('lastplayed') && bar(3e9)?.rtLastTimePlayed !== 1.7e9) return F('the play bar does not get last played', 'frontend/bigPicture.ts withPlaytime');
		if (bar(620)) return F('a Steam game’s numbers are touched', 'frontend/bigPicture.ts withPlaytime');
		const seen: unknown[] = [];
		class Probe {
			props: any;
			componentDidUpdate(before: any) {
				seen.push(before.appid, this.props.appid);
			}
		}
		hookProps(Probe, (props) => (props.appid === 1 ? { appid: 2 } : null));
		const probe: any = Object.create(Probe.prototype);
		probe.props = { appid: 1 };
		probe.componentDidUpdate({ appid: 1 });
		if (seen.join() !== '2,2') return F(`a component of Steam gets game ${seen[1]}, and ${seen[0]} as the one before`, 'frontend/propsHook.ts');
		return P('pages noticed, play time given, address put back');
	},
});
