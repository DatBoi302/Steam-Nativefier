/**
 * Console games (retro.ts, retroCard.tsx). The site's answers are made up here, and only a throwaway shortcut is linked; the user's name, key and
 * games are not touched, and nothing is sent. Only `retro.account` asks the site itself, when an account is set.
 */
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { exportParts } from '../../backupParts';
import { getLibraryDocument } from '../../dom';
import { achGame, getAchievements } from '../../matchStore';
import { goQuietly, refreshCurrentPage } from '../../pageWatcher';
import { clearNativeAchievements } from '../../nativeAchievements';
import { findRetro, getRetroKey, getRetroUser, hasRetroAccount, parseRetro, readLinks, refreshRetro, retroDigest, retroError, retroLink, setRetroLink, setRetroMock, testRetro } from '../../retro';
import { RetroCard } from '../../retroCard';
import { breaks } from '../breaks';
import { register } from '../runner';
import { type Ctx, F, P, S, W, type Result } from '../types';

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const LINKS = 'gpe-retro';

const ach = (ID: number, Title: string, DateEarned?: string, hard = false) => ({ ID, Title, Description: 'About ' + Title, NumAwarded: 50, BadgeName: '250336', DisplayOrder: ID, DateEarned, DateEarnedHardcore: hard ? DateEarned : undefined });
const answer = (...list: ReturnType<typeof ach>[]) => ({ ID: 9001, Title: 'Diag Quest', NumDistinctPlayers: 200, Achievements: Object.fromEntries(list.map((a) => [a.ID, a])) });
const GAMES = ['Diag Quest', 'Diag Quest II', '~Hack~ Diag Quest', 'Legend of Diag, The: Ocarina'].map((Title, i) => ({ ID: 9001 + i, Title, ImageIcon: '/Images/067895.png', NumAchievements: 3 }));

register({
	id: 'retro.rules',
	group: 'achievements',
	title: 'Console games: the site’s answers are read right, and the key stays here',
	run: async (): Promise<Result> => {
		const bad: string[] = [];
		const want = (ok: boolean, what: string): void => void (ok || bad.push(what));
		const g = parseRetro(answer(ach(3, 'Third'), ach(1, 'First', '2016-03-12 17:47:29', true), ach(2, 'Second', '2016-03-13 17:47:29')));
		want(g?.list.map((a) => a.id).join() === '2,1,3', 'the latest unlock does not come first');
		const one = g?.list.find((a) => a.id === '1');
		want(one?.earned === true && one.time === 1457804849, 'an unlock is lost, or its time is not read as UTC');
		want(one?.percent === 25 && !!one.icongray?.endsWith('_lock.png'), 'percentage or locked picture is wrong');
		want(g?.list[2].earned === false, 'a locked achievement reads as unlocked');
		for (const x of [null, [], 'x', {}, { Achievements: [] }, { Achievements: null, Title: 'x' }]) want(parseRetro(x) === null, `${JSON.stringify(x)} is taken for a list`);
		const games = GAMES.map((x) => ({ id: x.ID, title: x.Title, icon: '', n: 3 }));
		want(findRetro(games, 'Diag Quest (USA) [!]')[0]?.id === 9001, 'the search does not put the game itself first');
		want(findRetro(games, 'the legend of diag ocar')[0]?.id === 9004, '“Legend of …, The” is not found');
		want(!findRetro(games, 'diag racer').length && !findRetro(games, ' ').length, 'the search finds what is not there');
		want(Object.keys(readLinks('{"5":{"id":7,"title":"a"},"6":{"id":"x"},"b":{"id":1}}')).join() === '5' && !Object.keys(readLinks('{')).length, 'damaged links are not put right');
		const key = getRetroKey();
		want(!key || !JSON.stringify(await exportParts(['prefs', 'memory'], false)).includes(key), 'the key is in the automatic backup');
		return bad.length ? F(bad.slice(0, 4).join('; '), 'frontend/retro.ts parseRetro, findRetro, readLinks') : P('list, unlocks, search and links, on made-up answers');
	},
});

register({
	id: 'retro.page',
	group: 'achievements',
	title: 'A console game: picked in the search, shown on its page, news noticed, nothing lost offline',
	limitMs: 45_000,
	run: async (c: Ctx): Promise<Result> => {
		const id = await c.throwaway();
		if (!id) return S('no throwaway shortcut to try it on');
		const doc = getLibraryDocument();
		const stored = localStorage.getItem(LINKS);
		const bad: string[] = [];
		let site: unknown = answer(ach(1, 'Diag First', '2016-03-12 17:47:29'), ach(2, 'Diag Second'), ach(3, 'Diag Third'));
		setRetroMock((e) => (e === 'API_GetConsoleIDs' ? [{ ID: 7, Name: 'Diag Console' }] : e === 'API_GetGameList' ? GAMES : site));
		const host = doc.createElement('div');
		host.style.cssText = 'position:fixed;left:-900px;top:0;width:420px;pointer-events:none';
		doc.body.appendChild(host);
		const root = createRoot(host);
		try {
			setRetroLink(id, null);
			// the card: console, name, a click
			setRetroLink(id, { id: 1, title: 'Before', sys: 7, sysName: 'Diag Console' });
			root.render(createElement(RetroCard, { appid: id, name: 'Diag Quest (USA)', onChange: () => undefined }));
			await wait(150);
			[...host.querySelectorAll('button')].find((b) => b.textContent === 'Change')?.click();
			for (let i = 0; i < 200 && !host.querySelector('.gpe-suggest-row'); i++) await wait(50);
			const row = host.querySelector<HTMLElement>('.gpe-suggest-row');
			if (!row) return F('the search shows no game', 'frontend/retroCard.tsx Finder');
			if (!breaks.retro) row.click();
			await wait(200);
			if (retroLink(id)?.id !== 9001) bad.push('a game taken from the search is not kept');
			setRetroLink(id, { id: 9001, title: 'Diag Quest', sys: 7, sysName: 'Diag Console' });
			if (achGame(id) !== 0) bad.push('the page does not know it as a console game');
			await refreshRetro(id, true);
			const d = await getAchievements(0, id);
			if (d.total !== 3 || d.earned !== 1 || d.source !== 'RetroAchievements') bad.push(`it reads ${d.earned} of ${d.total}, not 1 of 3`);
			// its page: Steam's own section or ours, with this list
			await goQuietly('/library/home');
			await wait(400);
			await goQuietly(`/library/app/${id}`);
			const shown = (): boolean => [...doc.querySelectorAll('img')].some((i) => /\/Badge\/250336(_lock)?\.png/.test(i.src) && !host.contains(i)) || /Diag First/.test(doc.body.textContent ?? '');
			for (let i = 0; i < 100 && !shown(); i++) await wait(100);
			if (!shown()) bad.push('its page does not show the list');
			// the site is away, then refuses the key, then sends nonsense: the copy stays
			for (const [what, a] of [['an outage', 503], ['a refused key', 401], ['nonsense', { Title: 'x' }]] as const) {
				site = a;
				await refreshRetro(id, true);
				if ((await getAchievements(0, id)).earned !== 1 || !retroError(9001)) bad.push(`after ${what} the unlocks are gone, or nothing is said`);
			}
			site = answer(ach(1, 'Diag First', '2016-03-12 17:47:29'), ach(2, 'Diag Second', '2026-03-12 17:47:29'), ach(3, 'Diag Third'));
			const news = await refreshRetro(id, true);
			const ids = (await retroDigest(id)).ids.map((x) => x.id).join();
			if (!news || ids !== '2,1') bad.push('a new unlock is not noticed, so no pop-up');
			// taken off again: the play bar forgets it at once
			const bar = (): boolean => [...doc.querySelectorAll('[role="progressbar"], [class*="MiniAchievements"]')].some((e) => /[012]\/3/.test(e.parentElement?.textContent ?? ''));
			setRetroLink(id, null);
			clearNativeAchievements(id);
			refreshCurrentPage();
			for (let i = 0; i < 30 && bar(); i++) await wait(100);
			if (bar()) bad.push('after the link is removed the play bar still counts');
		} finally {
			root.unmount();
			host.remove();
			setRetroLink(id, null);
			setRetroMock(null);
			clearNativeAchievements(id);
			if (stored === null) localStorage.removeItem(LINKS);
			else localStorage.setItem(LINKS, stored);
		}
		return bad.length ? F(bad.slice(0, 4).join('; '), 'frontend/retro.ts look, retroData; libraryLinks.tsx injectAchievements; matchStore.ts achGame') : P('picked, shown, a new unlock noticed, and the copy kept when the site fails');
	},
});

register({
	id: 'retro.account',
	group: 'achievements',
	title: 'RetroAchievements accepts the name and key',
	limitMs: 25_000,
	run: async (): Promise<Result> => {
		if (!getRetroUser() && !getRetroKey()) return S('no account set (Settings > Achievements > Console games)');
		if (!hasRetroAccount()) return W(`only the ${getRetroUser() ? 'name' : 'key'} is set, so console games show nothing new`, 'Settings > Achievements > Console games');
		const r = await testRetro();
		return r.ok ? P('it answers') : W(r.message.replace(getRetroUser(), 'the user'), 'Settings > Achievements > Console games');
	},
});
