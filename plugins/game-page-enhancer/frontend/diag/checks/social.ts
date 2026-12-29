import { getLibraryDocument } from '../../dom';
import { getAllMatches, getOverride, isShortcutApp } from '../../matchStore';
import { getCurrentAppid, goQuietly } from '../../pageWatcher';
import { getCardsBox, getNewsMode, getNonSteamWidgets, getReviewBox, inScope } from '../../prefs';
import { isStandIn, sectionStatus } from '../../steamSections';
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
	title: 'Steam still has the sections we borrow (Activity, Friends who play, Trading cards, My review)',
	run: () => {
		const s = sectionStatus();
		return s.found.length === 4 ? P(s.found.join(', '), s) : F(`${s.problem}; found: ${s.found.join(', ') || 'none'}. Pages show our news list instead`, 'frontend/steamSections.tsx pageLayout, read', s);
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
		if (inScope('activity', true, page.appid) && getNewsMode() === 'steam') want.push('activity');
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
