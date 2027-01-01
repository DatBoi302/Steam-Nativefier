import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { ContextBridge } from '../../contextBridge';
import { hookProps } from '../../propsHook';
import { healAddress, withPlaytime } from '../../bigPicture';
import { appidFromPath, bigPath, inBigPicture } from '../../pageWatcher';
import { getLibraryDocument, sweepDetached } from '../../dom';
import { getAppInfo, getAchievements, getAllMatches, getOverride, isShortcutApp, type AchievementData } from '../../matchStore';
import { refreshDlc, refreshSocial } from '../../libraryLinks';
import { pretendDlc } from '../../dlc';
import { steamWord } from '../../steamWords';
import { closeItchInstall } from '../../itchInstall';
import { closeCursorMenu } from '../../cursorMenu';
import { openGameWindow } from '../../gameWindowOpen';
import { pagesOf } from '../../gameShell';
import { moveTime } from '../../moves';
import { postAt } from '../../nativeLinkMenu';
import { isOurs } from '../../tooltip';
import { callsOf } from '../../attention';
import { importRecords } from '../../importer';
import { keeper } from '../../storeUpdates';
import { STORE_MARKER } from '../../storeButton';
import { feedStatus, onOwnCard, ownActivityStatus } from '../../ownActivity';
import { isLabel } from '../../steamText';
import { getCurrentAppid, goQuietly, refreshCurrentPage } from '../../pageWatcher';
import { getCardsBox, getDlcBox, getNonSteamWidgets, getOwnUnlocks, getPlaybarHidden, getReviewBox, inScope, getFeed, getFriendStores, getWorkshopBox, setFeed, type FeedKind } from '../../prefs';
import { isStandIn, NAMES, sectionStatus } from '../../steamSections';
import { getFriendsGameplayRaw } from '../../friendsCompare';
import { readParts, setFriendsMock, storeFriendsStatus } from '../../storeFriends';
import { merge } from '../../ownedOn';
import { intoColumns } from '../../playbarHost';
import { breaks } from '../breaks';
import { asJson } from '../../bridge';
import { isAboutOpen, setAboutOpen } from '../../aboutStore';
import { steamSel } from '../../steamSelectors';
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

/** A made-up list on the open page; nothing is asked or installed. Break: `dlcnav`, `steamsec`. */
register({
	id: 'page.dlc',
	group: 'game page',
	title: 'Steam draws its own DLC box for a store game, with the store’s pictures, and "Manage" opens our window',
	limitMs: 15_000,
	run: async () => {
		const page = await matchedPage();
		if (!page) return S('not covered on this PC: no non-Steam game is matched');
		if (!getNonSteamWidgets() || !getDlcBox()) return S('the DLC box is switched off');
		const doc = getLibraryDocument();
		if (doc.querySelector('.gi')) return S('a window is open');
		const pic = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
		pretendDlc(page.appid, [1, 2, 3, 4, 5, 6, 7].map((n) => ({ app: `diag${n}`, title: `Diagnostic ${n}`, pic, added: 1700000000 + n, have: n === 1 })));
		try {
			refreshDlc();
			const box = (): HTMLElement | null => host('dlc');
			for (let i = 0; i < 40 && !box()?.innerText.trim(); i++) await wait(100);
			await wait(300);
			const text = box()?.innerText ?? '';
			const all = [...(box()?.querySelectorAll<HTMLElement>('*') ?? [])];
			const facts = { ...(sectionStatus().shown as any).dlc, text: text.replace(/\s+/g, ' ').slice(0, 120), pics: box()?.querySelectorAll(`img[src="${pic}"]`).length ?? 0 };
			if (!text) return F(`no box: ${facts.why || 'not put on the page'}`, 'frontend/dlcBox.tsx DlcSection, libraryLinks.tsx injectDlc', facts);
			if (facts.pics !== 5 || !text.includes('7')) return F(`${facts.pics} pictures instead of 5 and "+2"; Steam draws its box from other facts now`, 'frontend/dlcBox.tsx steamDlc, patchUrls', facts);
			const manage = all.reverse().find((e) => /\b7\b/.test(e.textContent ?? '') && !e.childElementCount);
			if (!all.some((e) => !e.childElementCount && e.textContent === steamWord('View DLC In Store'))) return F('no way to the store', 'frontend/dlcBox.tsx, steamWords.ts', facts);
			manage?.click();
			for (let i = 0; i < 20 && !doc.querySelector('.gd'); i++) await wait(100);
			const rows = doc.querySelectorAll('.gd .gd-n').length;
			closeItchInstall(undefined, true);
			return rows === 7 ? P('Steam’s box with the store’s pictures; "Manage" opens the list', facts) : F('"Manage" does not open the DLC list', 'frontend/dlcBox.tsx nav', { ...facts, rows });
		} finally {
			pretendDlc(page.appid);
			refreshDlc();
		}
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

/** Opens About on one Steam game, goes to a second, and watches its panel. Both are put back. Break: `aboutclick`. */
register({
	id: 'page.about',
	group: 'game page',
	title: 'About, open on one Steam game, does not open and shut on the next',
	limitMs: 20_000,
	run: async () => {
		const back = getCurrentAppid();
		const two = (g.appStore?.allApps ?? []).filter((a: any) => a.app_type === 1 && a.installed && !isShortcutApp(a.appid)).slice(0, 2).map((a: any) => a.appid as number);
		if (two.length < 2) return S('fewer than two Steam games installed');
		const [a, b] = two;
		const was = two.map((x: number) => isAboutOpen(x));
		const height = (): number => Math.max(0, ...[...getLibraryDocument().querySelectorAll(`${steamSel('gameInfoOuter', 'AppGameInfoContainer')}:not([data-gpe-about])`)].map((e) => e.getBoundingClientRect().height));
		const go = async (x: number): Promise<number[]> => {
			goQuietly('/library/app/' + x);
			const seen: number[] = [];
			for (let i = 0; i < 40; i++) {
				await wait(50);
				if (getCurrentAppid() === x) seen.push(Math.round(height()));
			}
			return seen;
		};
		try {
			setAboutOpen(a, true);
			setAboutOpen(b, false);
			const first = await go(a);
			const next = await go(b);
			const data = { first: first[first.length - 1], next: next.filter((h, i) => h !== next[i - 1]).slice(0, 8) };
			if (!data.first) return F('About does not open on the first game', 'frontend/nativeAbout.ts align', data);
			if (next[next.length - 1]) return F('About stays open on the next game', 'frontend/nativeAbout.ts align', data);
			const long = next.filter((h) => h > 0).length;
			return long > 3 ? F(`About stood open on the next game for ${long * 50} ms`, 'frontend/nativeAbout.ts align, pageOf', data) : P('open on the first, shut on the next', data);
		} finally {
			setAboutOpen(a, was[0]);
			setAboutOpen(b, was[1]);
			if (back) goQuietly('/library/app/' + back);
			else goQuietly('/library/home');
		}
	},
});

/** Takes one of our boxes off the open page the way Steam does with an old page's column: it has to stand there again. Break: `hostlost`. */
register({
	id: 'page.keep',
	group: 'game page',
	title: 'A box that went away with the old page is put on the new one',
	run: async () => {
		const page = await matchedPage();
		const box = page && getLibraryDocument().querySelector<HTMLElement>(`.gpe-host[data-appid="${page.appid}"]`);
		if (!page || !box) return S('no page of a matched non-Steam game with a box of ours to look at');
		const mark = [...box.attributes].map((a) => a.name).find((n) => /^data-(gpe|clb)-/.test(n) && n !== 'data-gpe-order' && n !== 'data-gpe-box') ?? '';
		const there = (): number => getLibraryDocument().querySelectorAll(`.gpe-host[${mark}]`).length;
		const before = there();
		box.parentElement?.removeChild(box);
		sweepDetached();
		for (let i = 0; i < 25 && there() < before; i++) await wait(100);
		const data = { mark, before, after: there() };
		if (data.after === before) return P(mark.replace('data-', ''), data);
		refreshCurrentPage();
		return F('it did not come back', 'frontend/dom.ts sweepDetached, keepHost', data);
	},
});

/** A host that is not in Steam's page yet, then is. Nothing of it can be seen. Break: `bridgeonce`. */
register({
	id: 'page.bridge',
	group: 'game page',
	title: 'A part of Steam waits until its place is in Steam’s page, and then gets everything it needs from it',
	run: async () => {
		const doc = getLibraryDocument();
		const at = doc.querySelector(steamSel('appMain', 'MainPanel')) ?? doc.querySelector(steamSel('appMain', 'AppDetailsMain'));
		if (!at) return S('no library page is open');
		const box = doc.createElement('div');
		box.style.display = 'none';
		const root = createRoot(box);
		const drawn = (): boolean => !!box.querySelector('i');
		try {
			root.render(createElement(ContextBridge, null, createElement('i')));
			await wait(350);
			const early = drawn();
			at.appendChild(box);
			await wait(400);
			if (early) return F('it is drawn before its place is in the page: Steam’s box fails and stays away', 'frontend/contextBridge.tsx', { early });
			return drawn() ? P('waits, then draws') : F('it is not drawn after its place came into the page', 'frontend/contextBridge.tsx', { early });
		} finally {
			root.unmount();
			box.remove();
		}
	},
});

/** Made-up people on the open page, no store is asked. Breaks: `friendsadd`, `friendtwice`, `badgeshape`, `friendloose`, `friendleft`. */
register({
	id: 'page.friends',
	group: 'game page',
	title: 'Friends from Xbox and Epic stand in Steam’s own friends box, once each, with their badge',
	limitMs: 20_000,
	run: async () => {
		const r = asJson<{ bad?: string[]; error?: string }>(await backend.store_friends_probe(breaks.friendloose === true));
		const bad = Array.isArray(r?.bad) ? r.bad : [];
		if (r?.error || bad.length) return F(r?.error ?? bad.join('; '), 'backend/storefriends.lua', r);
		// read in parts: everything else gets a turn, and a page that was left is not read on
		const parts = async (leaveAfter: number) => {
			let asked = 0;
			let rested = 0;
			const a = await readParts(async () => (await wait(40), { more: ++asked < 4 }), () => asked < leaveAfter, async (ms) => void (rested += ms));
			return { asked, rested, end: a === null ? 'left' : 'read' };
		};
		const [stay, leave] = [await parts(99), await parts(2)];
		if (stay.asked !== 4 || stay.rested < 450 || leave.asked !== 2 || leave.end !== 'left') return F('friends are read without a pause, or on after the page was left', 'frontend/storeFriends.ts readParts', { stay, leave });
		const page = await matchedPage();
		if (!page) return S('the rules hold; no non-Steam game is matched to look at');
		if (!getNonSteamWidgets() || !inScope('friends', true, page.appid)) return S('the rules hold; the friends box is switched off');
		const stores = getFriendStores();
		const people = (): HTMLElement[] => [...(host('friends')?.querySelectorAll<HTMLElement>('.gpe-sf[role=link]') ?? [])];
		const count = (): number => [...(host('friends')?.querySelectorAll('div') ?? [])].map((e) => (e.children.length ? 0 : Number(/^\d+/.exec(e.textContent ?? '')?.[0] ?? 0))).reduce((a, b) => a + b, 0);
		try {
			setFriendsMock([]);
			await wait(500);
			const before = count();
			setFriendsMock([
				{ store: 'xbox', id: '1', name: 'Check One', min: 90, now: true },
				{ store: 'epic', id: 'a', name: 'Check 1', n: 3, of: 9, tag: 'check one' },
				{ store: 'epic', id: 'b', name: 'Check Two' },
				{ store: 'gog', id: 'c', name: 'Check Three', min: 5 },
			]);
			for (let i = 0; i < 40 && people().length < 3; i++) await wait(100);
			await wait(300);
			const at = people();
			const data = { real: page.real, people: at.length, badges: at.map((e) => e.querySelectorAll('.gpe-sf-b').length), count: [before, count()], stores, ...storeFriendsStatus() };
			if (!at.length) return F('they are not in the box', 'frontend/friendsBox.tsx Box, addPeople, TakeForm', data);
			const row = at[0]?.parentElement;
			const tall = row ? Math.max(...[...row.children].map((e) => (e as HTMLElement).offsetTop + (e as HTMLElement).offsetHeight)) - Math.min(...[...row.children].map((e) => (e as HTMLElement).offsetTop)) : 0;
			if (row && row.scrollHeight > tall + 1) return F(`the row of friends is ${row.scrollHeight - tall} px higher than its pictures: Steam offers to show 0 more`, 'frontend/dom.ts .gpe-steamsec div:has(> .gpe-sf)', data);
			if (row?.nextElementSibling && /(^|\D)0(\D|$)/.test(row.nextElementSibling.textContent ?? '')) return F('Steam offers to show 0 more friends', 'frontend/dom.ts .gpe-steamsec [style*=max-height]', data);
			if (at.length !== 3) return F(`3 people stand there as ${at.length}`, 'frontend/storeFriends.ts join', data);
			if (count() - before !== 3) return F(`Steam’s count went up by ${count() - before}, not by 3`, 'frontend/friendsBox.tsx addPeople', data);
			if (data.badges.join() !== '2,1,1') return F(`badges: ${data.badges.join(', ')} instead of 2, 1, 1`, 'frontend/friendsBox.tsx Badges', data);
			if (at.some((e) => !e.querySelector('.avatarHolder'))) return F('a picture is missing', 'frontend/friendsBox.tsx avatar', data);
			if (at.some((e) => !e.style.getPropertyValue('--sf-r'))) return F('the badge does not take the corners of the picture', 'frontend/friendsBox.tsx useShape', data);
			return P(`3 people, 4 badges, ${stores.length ? 'also from ' + stores.join(' and ') : 'all stores switched off'}`, data);
		} finally {
			setFriendsMock(null);
		}
	},
});

/** Opens the window and closes it; nothing is asked or started. Break: `storedot`. */
register({
	id: 'page.storebutton',
	group: 'game page',
	title: 'The store button stands in the play bar, opens the game’s window, and its dot means something',
	limitMs: 15_000,
	run: async () => {
		const at = 1_700_000_000;
		const update = { store: 'epic', game: 'x', have: '1', offer: '2' } as any;
		const last = (seen: boolean): any => ({ work: 'update', state: 'error', at, seen });
		const rows: Array<[string, string, string]> = (
			[
				['nothing', {}, ''],
				['an update', { update }, 'updates'],
				['a download that runs', { job: { state: 'downloading' } }, ''],
				['paused by the user', { job: { state: 'paused' } }, ''],
				['a download that stopped', { job: { state: 'paused', error: 'x' }, update }, 'updates'],
				['a failed update', { last: last(false) }, 'updates'],
				['a failure seen already', { last: last(true) }, ''],
				['two saves', { cloud: { ask: {} } }, 'cloud'],
				['an update and two saves', { update, cloud: { ask: {} } }, 'updates cloud'],
			] as Array<[string, any, string]>
		).map(([n, i, want]) => [n, callsOf(i).map((c) => c.page).join(' '), want]);
		const wrong = rows.filter(([, got, want]) => got !== want);
		if (wrong.length) return F(wrong.map(([n, got]) => `${n}: ${got || 'no dot'}`).join('; '), 'frontend/attention.ts callsOf', { wrong });
		const mine = (id: number): boolean => !!g.appStore?.GetAppOverviewByAppID?.(id) && !!keeper(id);
		const open = getCurrentAppid();
		const id = open && mine(open) ? open : Object.keys(importRecords()).map(Number).find(mine);
		if (!id) return S('the dot’s rules are kept; no game from a store is here to show the button');
		if (open !== id) goQuietly('/library/app/' + id);
		const doc = getLibraryDocument();
		if (doc.querySelector('.gi')) return S('a window is open');
		const all = (): HTMLElement[] => (getCurrentAppid() === id ? [...doc.querySelectorAll<HTMLElement>(`[${STORE_MARKER}]`)].filter((b) => b.offsetWidth) : []);
		for (let i = 0; i < 50 && !all().length; i++) await wait(100);
		const b = all()[0];
		const twice = all().some((x) => x.parentElement!.querySelectorAll(`[${STORE_MARKER}]`).length > 1); // the bar itself and the one that stays at the top have one each
		if (!b || twice) return F(b ? 'it stands there twice' : 'it is not there', 'frontend/storeButton.ts mount', { id });
		if (!(b.title || b.dataset.gpeTip) || !b.querySelector('svg')) return F('it has no name or no logo', 'frontend/storeButton.ts sync, mount', { title: b.title });
		if (!isOurs(b)) return F('its tooltip is the browser’s', 'frontend/tooltip.ts SCOPES');
		b.click();
		for (let i = 0; i < 20 && !doc.querySelector('.gwn'); i++) await wait(100);
		const got = !!doc.querySelector('.gwn .gwn-sd .on');
		closeItchInstall(undefined, true);
		return got ? P(`${rows.length} cases for the dot; the button opens the window`, { title: b.title }) : F('a click does not open the game’s window', 'frontend/storeButton.ts go, gameShell.tsx', { id });
	},
});

/** The window with made-up files. Break: `gwnjump`. */
register({
	id: 'ui.gamewindow',
	group: 'game page',
	title: 'The pages of a game’s window change with one move, and nothing of the old one stays',
	limitMs: 12_000,
	run: async () => {
		const doc = getLibraryDocument();
		if (doc.querySelector('.gi')) return S('a window is open');
		if (doc.defaultView!.matchMedia('(prefers-reduced-motion: reduce)').matches) return S('Windows shows no animations');
		const id = getCurrentAppid() ?? 0x80000000 + 7;
		openGameWindow(id, { files: { store: 'gog', d: { ok: true, title: 'A game', version: '1' } } as any });
		try {
			for (let i = 0; i < 20 && !doc.querySelector('.gwn-pg'); i++) await wait(50);
			await wait(300);
			const tabs = [...doc.querySelectorAll<HTMLElement>('.gwn-sd button')];
			if (tabs.length < 2) return F('the window has fewer than two pages', 'frontend/gameShell.tsx pagesOf');
			const copies = (): number => doc.querySelectorAll('.gwn > .gpe-ghosts').length;
			const top = (): number => doc.querySelector('.gwn-on')!.getBoundingClientRect().top;
			const box = doc.querySelector('.gwn')!.getBoundingClientRect();
			tabs[1].click();
			await wait(60);
			const during = copies();
			tabs[0].click(); // caught halfway
			await wait(20);
			tabs[1].click();
			await wait(60);
			const most = copies();
			await wait(moveTime() + 700);
			const data = { during, most, left: copies(), moving: !!doc.querySelector('.gwn [data-gpe-moving]'), off: Math.round(Math.abs(top() - tabs[1].getBoundingClientRect().top)) };
			const now = doc.querySelector('.gwn')!.getBoundingClientRect();
			if (!during) return F('the page changes without a move', 'frontend/glide.ts usePageMove, gameShell.tsx open', data);
			if (most > 1 || data.left || data.moving) return F('something of the old page stays', 'frontend/glide.ts usePageMove, moves.ts plan', data);
			if (data.off > 1) return F(`the mark stands ${data.off} px off its page`, 'frontend/gameShell.tsx .gwn-on', data);
			return now.width === box.width && now.height === box.height ? P('one move, one mark, one page left', data) : F('the window changes its size', 'frontend/gameShell.tsx', data);
		} finally {
			closeItchInstall(undefined, true);
		}
	},
});

/** Opens the window of a game with saves and only looks. Break: `savespop`. */
register({
	id: 'ui.savesmove',
	group: 'game page',
	title: 'The page Saves moves in with its content, not empty',
	limitMs: 15_000,
	run: async () => {
		const doc = getLibraryDocument();
		if (doc.querySelector('.gi')) return S('a window is open');
		const two = (x: number): boolean => pagesOf(x).includes('saves') && pagesOf(x).length > 1;
		const id = [getCurrentAppid() ?? 0, ...Object.keys(importRecords()).map(Number)].find((x) => x && g.appStore?.GetAppOverviewByAppID?.(x) && two(x));
		if (!id) return S('no game here has the page Saves and another one');
		openGameWindow(id, { page: pagesOf(id).find((p) => p !== 'saves') });
		try {
			await wait(2500);
			const tab = [...doc.querySelectorAll<HTMLElement>('.gwn-sd button')][pagesOf(id).indexOf('saves')];
			if (!tab) return F('the window has no page Saves', 'frontend/gameShell.tsx pagesOf');
			const size = (): number => doc.querySelector('.gwn-pg:not(.gpe-ghosts)')?.querySelectorAll('*').length ?? 0;
			tab.click();
			await wait(60);
			const first = size();
			await wait(1500);
			const data = { first, last: size() };
			return first > data.last * 0.8 ? P(`${first} of ${data.last} parts are there when it moves`, data) : F(`it moves in with ${first} of ${data.last} parts, the rest pops up later`, 'frontend/saveCopies.tsx readSavesAhead, gameShell.tsx open', data);
		} finally {
			closeItchInstall(undefined, true);
		}
	},
});

/** Right-clicks one post on a matched page; nothing is opened. Break: `postmenu`. */
register({
	id: 'page.posts',
	group: 'game page',
	title: 'A right click on a post in Activity offers Steam, the browser and the link',
	limitMs: 15_000,
	run: async () => {
		const page = await matchedPage();
		if (!page) return S('not covered on this PC: no non-Steam game is matched');
		if (!getNonSteamWidgets() || !inScope('activity', true, page.appid)) return S('Activity is switched off');
		const doc = getLibraryDocument();
		const posts = (): HTMLElement[] => [...(host('news')?.querySelectorAll<HTMLElement>('[role="button"]') ?? [])].filter((e) => e.offsetHeight > 60 && e.querySelector('img'));
		for (let i = 0; i < 30 && !posts().length; i++) await wait(200);
		const el = posts()[0];
		if (!el) return S('no post stands in Activity of this game');
		const r = el.getBoundingClientRect();
		el.dispatchEvent(new (doc.defaultView as any).MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: r.left + 20, clientY: Math.min(r.top + 20, 600) }));
		await wait(150);
		const rows = [...doc.querySelectorAll<HTMLElement>('.gpe-cm [role="menuitem"]')].map((x) => x.innerText.replace(/\s+/g, ' '));
		const link = postAt(el)?.link.httpUrl ?? '';
		closeCursorMenu(true);
		const data = { rows, link };
		return rows.length === 3 && /^https:\/\//.test(link) ? P('the menu is there', data) : F('no menu for a post: Steam draws them another way now', 'frontend/nativeLinkMenu.ts postAt', data);
	},
});

/** Made-up games and answers, no store is asked. Breaks: `ownedname`, `ownedself`. */
register({
	id: 'page.owned',
	group: 'game page',
	title: '“Also on” in the game window names the right stores',
	run: async () => {
		const r = asJson<{ bad?: string[]; error?: string }>(await backend.owned_on_probe(breaks.ownedname === true));
		const bad = Array.isArray(r?.bad) ? r.bad : [];
		if (r?.error || bad.length) return F(r?.error ?? bad.join('; '), 'backend/ownedon.lua pick', r);
		const say = (x: Partial<Parameters<typeof merge>[0]>): string => {
			const m = merge({ shortcut: true, real: 1, steam: false, found: [], ...x });
			return m ? (m.from ? 'from ' : '') + m.on.map((o) => o.s + (o.go ? '>' : '')).join(' ') : '-';
		};
		const rows: Array<[string, string, string]> = [
			['a Steam game owned only there', say({ shortcut: false, steam: true }), '-'],
			['a Steam game also on GOG', say({ shortcut: false, steam: true, found: [{ s: 'gog' }] }), 'steam gog'],
			['an Epic game also on Steam', say({ steam: true, own: { s: 'epic' } }), 'steam> epic'],
			['a game of no known store', say({}), '-'],
			['a Game Pass game', say({ own: { s: 'xbox' } }), 'from xbox'],
			['a store found twice', say({ found: [{ s: 'gog' }], own: { s: 'gog' } }), 'gog'],
		];
		const wrong = rows.filter(([, got, want]) => got !== want);
		return wrong.length ? F(wrong.map(([n, got]) => `${n}: ${got}`).join('; '), 'frontend/ownedOn.ts merge', { wrong }) : P(`${rows.length + 4} cases`);
	},
});

/** A bar as aerothemesteam makes it, in a corner nobody sees. Break: `barrows`. */
register({
	id: 'page.barrows',
	group: 'game page',
	title: 'Stats that a theme stacks stay clear of the first box of the page',
	run: () => {
		const doc = getLibraryDocument();
		const page = doc.createElement('div');
		page.style.cssText = 'position:fixed;left:-900px;top:300px;width:600px;height:50px;visibility:hidden';
		page.innerHTML = `<div style="position:absolute;top:-100px"><div style="display:flex;flex-direction:column">${'<div style="height:20px;width:80px"></div>'.repeat(7)}</div></div>`;
		doc.body.append(page);
		try {
			const bar = page.firstElementChild!.firstElementChild as HTMLElement;
			intoColumns(bar, true);
			const over = Array.from(bar.children).filter((e) => e.getBoundingClientRect().bottom > 301).length;
			intoColumns(bar, false);
			if (over) return F(`${over} of 7 stats stand behind the page`, 'frontend/playbarHost.ts intoColumns');
			return bar.style.gridAutoFlow ? F('the columns stay in a theme with a row', 'frontend/playbarHost.ts intoColumns') : P('7 stats in the room for 5');
		} finally {
			page.remove();
		}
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
