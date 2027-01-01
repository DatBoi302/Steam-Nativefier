import { consoleName } from '../../overlays';
import { fitsSearch } from '../../gameSearch';
import { resetAddShow } from '../../addGames';
import { getGamesView, setGamesView } from '../../prefs';
import { asJson } from '../../bridge';
import { FREE_STORES, getLastFreeScan, readOtherStores } from '../../freeGames';
import { getLibraryDocument } from '../../dom';
import { getOverride } from '../../matchStore';
import { register } from '../runner';
import { F, I, P, S, W } from '../types';

/** Round 6: the free games lists, the studio's bookmarks and matching in the settings window. */

const until = async (test: () => unknown, ms: number): Promise<boolean> => {
	for (let t = 0; t < ms && !test(); t += 100) await new Promise((r) => setTimeout(r, 100));
	return !!test();
};

register({
	id: 'ui.match',
	group: 'settings window',
	title: 'Your games: "Change Match" searches in place, and the artwork rules are there',
	limitMs: 20000,
	run: async () => {
		const win = (globalThis as any).__gpeSettings as { open: (s: string) => void; close?: () => void } | undefined;
		const doc = getLibraryDocument();
		const all = (sel: string) => Array.from(doc.querySelectorAll<HTMLElement>(sel));
		const where = 'frontend/yourGames.tsx';
		win?.close?.();
		await until(() => !doc.querySelector('.gw'), 3000);
		await new Promise((r) => setTimeout(r, 200));
		win?.open('lib.games');
		try {
			if (!(await until(() => doc.querySelector('.gwy-bar'), 5000))) return F('the page did not draw', where);
			if (all('.gwy-rules input, .gwy-rules [role="switch"]').length !== 5 || !doc.querySelector('.gwy-from')) return F('the artwork rules are missing or incomplete', `${where} ArtRules`);
			if (!(await until(() => all('.gwy-cov > button').length, 4000))) return S('no non-Steam game to try it on');
			const cards = all('.gwy-cov > button').filter((b) => getOverride(Number(b.dataset.app)));
			if (!cards.length) return S('no game with a Steam match among the first ones');
			cards[0].click();
			const change = () => all('.gwy-act button').find((b) => b.textContent?.trim() === 'Change Match');
			if (!(await until(change, 2000))) return F('a matched game has no "Change Match" button', `${where} Detail`);
			change()!.click();
			const field = () => doc.querySelector<HTMLInputElement>('.gwy-pick input');
			if (!(await until(field, 2000))) return F('"Change Match" did not open the search', `${where} Picker`);
			if (!field()!.value) return F('the search opened empty', `${where} Picker`);
			all('.gwy-act button').find((b) => b.textContent?.trim() === 'Cancel')?.click();
			const page = () => all('.gwy-act button').find((b) => b.textContent?.trim() === 'Open Page');
			if (!(await until(page, 2000))) return F('Cancel did not bring the buttons back', `${where} Detail`);
			page()!.click();
			return (await until(() => !doc.querySelector('.gw'), 3000)) ? P('search opens with the name filled in, "Open Page" shuts the window') : F('"Open Page" left the settings window open', 'frontend/windowFront.ts openGamePage');
		} finally {
			win?.close?.();
		}
	},
});

register({
	id: 'free.stores',
	group: 'stores',
	title: 'The free games lists of Epic Games, GOG and itch.io can be read',
	limitMs: 45000,
	run: async () => {
		const { items, failed } = await readOtherStores(false);
		const data = Object.fromEntries(Object.keys(FREE_STORES).map((s) => [s, items.filter((i) => i.store === s).length]));
		if (failed.length >= Object.keys(FREE_STORES).length) return W('no store answered: probably no internet', 'backend/freegames.lua', data);
		const src = asJson<{ feed?: number; page?: number }>(await backend.free_games_sources());
		if (!failed.length && (!src.feed || !src.page)) return W(`itch.io: ${src.feed ? 'the page' : 'the feed'} can no longer be read, the other source carries it`, 'backend/freegames.lua itch_feed / itch_page', data);
		if (failed.length) return F(`no readable list from: ${failed.join(', ')}`, 'backend/freegames.lua: the page or feed may have a new format; the plugin log has the reason', data);
		const broken = items.filter((i) => !i.name || !/^https:\/\//.test(i.url ?? '')).length;
		if (broken) return F(`${broken} entries without a name or an address`, 'backend/freegames.lua', data);
		// itch.io always has some: an empty list with a readable feed is worth a look
		return data.itch ? P(Object.entries(data).map(([s, n]) => `${s} ${n}`).join(', '), data) : W('itch.io: the feed was read, but nothing in it is free', 'backend/freegames.lua itch()', data);
	},
});

/** Breaks: `gamesort`, `panelhop`. */
register({
	id: 'ui.games',
	group: 'settings window',
	title: 'Non-Steam Games: covers and list show the same games, the list sorts, the filters and the search are right',
	limitMs: 25000,
	run: async () => {
		const w = globalThis as any;
		if (w.__gpeSettings?.isOpen?.()) return S('the settings window is open');
		const doc = getLibraryDocument();
		const where = 'frontend/yourGames.tsx';
		const all = (sel: string) => Array.from(doc.querySelectorAll<HTMLElement>(sel));
		const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
		const cards = () => all('.gwy-l > .gwy-cov:not(.gpe-ghosts) > button').map((b) => Number(b.dataset.app));
		const was = getGamesView();
		w.__gpeSettings.open('lib.games');
		try {
			if (!(await until(() => cards().length, 6000))) return S('no non-Steam game to list');
			const spots = () => ['.gwy-kv', '.gwy-act', '.gwy-rules'].map((q) => Math.round(doc.querySelector(q)?.getBoundingClientRect().top ?? -1)).join(', ');
			for (let n = 0, a = ''; n < 15 && a !== spots(); n++) { // until the page has come to rest
				a = spots();
				await pause(120);
			}
			const kinds = new Map<string, string>(); // one game of each kind: what the panel says of it, where its parts stand
			for (const b of all('.gwy-l > .gwy-cov > button').slice(0, 40)) {
				const id = Number(b.dataset.app);
				const sort = `${b.querySelector('.gwy-st')?.textContent}${getOverride(id) ? ', matched' : ''}`;
				if (kinds.has(sort)) continue;
				b.click();
				await pause(60);
				kinds.set(sort, spots());
			}
			if (new Set(kinds.values()).size > 1) return F(`the panel moves from game to game: ${[...kinds].map(([k, v]) => `${k} at ${v}`).join('; ')}`, 'frontend/yourGames.tsx Detail; extra.css gwy-det', { kinds: Object.fromEntries(kinds) });
			const found = [fitsSearch('gamecube', 'Godzilla', 'Standalone', 'GameCube'), fitsSearch('ps2 zilla', 'Godzilla', 'Standalone', 'PlayStation 2'), fitsSearch('xbox', 'Vexline', 'Xbox'), fitsSearch('box', 'Vexline', 'Xbox'), fitsSearch('gog dredge', 'Dorfromantik', 'GOG')];
			if (found.join() !== 'true,true,true,false,false') return F(`the search finds the wrong games: ${found.join()}`, 'frontend/gameSearch.ts');
			const shelves = all('.gwy-seg button');
			const counts = shelves.map((b) => Number(b.querySelector('.gs-n')?.textContent));
			const consoles = w.appStore.allApps.filter((a: any) => a.app_type === 1073741824 && consoleName(a.appid >>> 0)).length;
			if (counts[6] !== consoles || counts.slice(1).reduce((a, b) => a + b, 0) !== counts[0]) return F(`the filters count ${counts.join(', ')}; ${consoles} are console games`, where + ' SHELVES');
			const views = all('.gwy-view button');
			if (views.length !== 2) return F('the choice between covers and list is missing', where);
			views[0].click();
			await pause(250);
			const covers = cards();
			views[1].click();
			await pause(250);
			const heads = all('.gwy-head button');
			if (heads.length !== 4) return F(`the list has ${heads.length} columns to sort by instead of 4`, where);
			if (!heads[0].classList.contains('on')) heads[0].click(), await pause(200);
			if (heads[0].classList.contains('back')) heads[0].click(), await pause(200);
			const n = Math.min(20, covers.length);
			if (cards().slice(0, n).join() !== covers.slice(0, n).join()) return F('list and covers do not show the same games', where);
			heads[2].click();
			await pause(250);
			const min = cards().map((id) => Number(w.appStore.GetAppOverviewByAppID(id)?.minutes_playtime_forever) || 0);
			const best = Math.max(...w.appStore.allApps.filter((a: any) => a.app_type === 1073741824).map((a: any) => Number(a.minutes_playtime_forever) || 0));
			if (min[0] !== best || min.some((x, i) => i && x > min[i - 1])) return F(`"Play Time" does not sort: ${min.slice(0, 5).join(', ')} minutes, the most is ${best}`, where);
			heads[0].click();
			await pause(100);
			return P(`${covers.length} games drawn, most played ${best} min, the panel stands still over ${kinds.size} kinds of games`);
		} finally {
			setGamesView(was);
			w.__gpeSettings?.close?.();
		}
	},
});

/** Breaks: `addhop`, `addstore`, `addicons`, `addempty`, `addnohide`, `addtop`, `tabjump`. Presses nothing that adds, links or hides a game. */
register({
	id: 'ui.add',
	group: 'settings window',
	title: 'Add Games: a store lists only its own games, the counts are right, the panel stands still, symbols keep their size',
	limitMs: 40000,
	run: async () => {
		const w = globalThis as any;
		if (w.__gpeSettings?.isOpen?.()) return S('the settings window is open');
		const doc = getLibraryDocument();
		const where = 'frontend/addGames.tsx';
		const all = (sel: string) => Array.from(doc.querySelectorAll<HTMLElement>(sel));
		const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
		const rows = () => all('.gwj .gwy-l > .gwy-cov:not(.gpe-ghosts) > .gwj-row');
		w.__gpeSettings.open('lib.add');
		try {
			if (!(await until(() => doc.querySelector('.gwj[data-gpe-add=ready]'), 25000))) return W('the games were not read in time', where + ' useItems');
			await pause(300);
			const big = all('.gwj .gwy-l svg, .gwj .gwy-bar svg').filter((e) => !e.closest('.gwy-none')).map((e) => e.getBoundingClientRect()).find((r) => r.width > 24 || r.height > 24);
			if (big) return F(`a symbol is ${Math.round(big.width)} x ${Math.round(big.height)} px`, 'Docs/tools/settings-window/extra.css: another page uses the same class names');
			await until(() => all('.gwj .gwy-seg button').length === 7, 2000); // while pages move past each other both are there
			let tabs = all('.gwj .gwy-seg button');
			if (tabs.length !== 7) return F(`${tabs.length} store filters instead of 7`, where);
			const mute = tabs.findIndex((b) => !b.textContent!.replace(b.querySelector('.gs-n')?.textContent ?? '', '').trim());
			if (mute >= 0) return F(`store filter ${mute + 1} has no name`, where + ' NAMES');
			// every game that is not in Steam yet, so that every store has some
			const sel = doc.querySelector<HTMLElement>('.gwj .gwy-more .gs-sel');
			const first = sel?.textContent ?? '';
			if (!first.startsWith('All (')) return F(`the page opens on "${first}": stores with nothing installed look empty`, where + ' lastShow');
			const choose = async (l: string): Promise<boolean> => {
				const box = () => doc.querySelector<HTMLElement>('.gwj .gwy-more .gs-sel');
				const opt = () => Array.from(doc.querySelectorAll<HTMLElement>('[role=listbox] button, [role=option]')).find((b) => b.textContent!.startsWith(l));
				if (!opt()) box()?.click();
				if (!(await until(opt, 2000))) return false;
				opt()!.click();
				return (await until(() => box()?.textContent?.startsWith(l), 2000)) && (await until(() => !opt(), 2000)); // the old menu is gone
			};
			if (!(await choose('Installed (')) || !(await choose('All ('))) return F('the filter does not take a choice', where);
			await pause(400);
			const bare = rows().find((r) => !r.querySelector('.gwj-hide'));
			if (bare) return F(`"${bare.querySelector('b')?.textContent}" cannot be hidden`, where);
			// over a cover: Add is wide and low, Hide is in the corner above, far from it
			const tile = doc.querySelector('.gwy-cov.tiles') && rows().find((r) => r.querySelectorAll(':scope > .gs-btn').length === 2);
			if (tile) {
				const [pic, hideAt, add] = ['.gwy-img', ':scope > .gwj-hide', ':scope > .gs-btn:not(.gwj-hide)'].map((q) => tile.querySelector(q)!.getBoundingClientRect());
				if (add.width < pic.width * 0.7 || add.bottom > pic.bottom || add.top < pic.top + pic.height * 0.7 || hideAt.bottom > pic.top + pic.height * 0.3) return F(`on a cover Add is ${Math.round(add.width)} px wide, ${Math.round(add.top - pic.top)} px from the top; Hide ${Math.round(hideAt.top - pic.top)} px`, 'extra.css .gwj-add');
			}
			// the tab beside it: the page turns into the other one, what both have stays where it is
			const pane = doc.querySelector('.gw-pane');
			const stay = () => ['.gwy-seg', '.gwy-more', '.gwy-q', '.gwy-view', '.gwy-det-w'].map((c) => doc.querySelector(`.gwy ${c}`)?.getBoundingClientRect()).map((r) => (r ? `${Math.round(r.right === 0 ? 0 : r.left)},${Math.round(r.top)}` : '-'));
			const mineAt = stay();
			doc.querySelector<HTMLElement>('.gw-tabs [data-tab=games]')!.click();
			await pause(60);
			const ghost = !!doc.querySelector('.gwy > .gwy.gpe-ghosts');
			await pause(500);
			const theirs = stay();
			const same = doc.querySelector('.gw-pane') === pane;
			doc.querySelector<HTMLElement>('.gw-tabs [data-tab=add]')!.click();
			await pause(500);
			if (!same) return F('going to Games slides the whole page', 'frontend/settingsWindow.tsx gw-pane key; settingsSchema.tsx morph');
			if (!ghost && !doc.defaultView!.matchMedia('(prefers-reduced-motion: reduce)').matches) return F('going to Games does not fade', 'frontend/glide.ts useHandover');
			if (doc.querySelector('.gwy > .gwy')) return F('the picture of the tab before stays', 'frontend/glide.ts useHandover');
			const off = [0, 2, 3, 4].filter((n) => mineAt[n] !== theirs[n]);
			if (off.length) return F(`parts of the bar stand elsewhere on Games: ${off.map((n) => `${mineAt[n]} / ${theirs[n]}`).join('; ')}`, 'extra.css gwy-bar');
			tabs = all('.gwj .gwy-seg button'); // drawn anew
			const spots = new Map<string, string>();
			const seen: string[] = [];
			for (const tab of tabs) {
				tab.click();
				await pause(350);
				const n = Number(tab.querySelector('.gs-n')?.textContent);
				const list = rows();
				if (list.length !== Math.min(n, list.length > 60 ? list.length : 60)) return F(`"${tab.textContent}" lists ${list.length} games`, where);
				const stores = new Set(list.map((r) => r.dataset.store));
				if (tab !== tabs[0] && stores.size > 1) return F(`"${tab.textContent}" lists games of ${[...stores].join(', ')}`, where);
				seen.push(String(n));
				for (const r of list.slice(0, 12)) {
					const kind = `${r.dataset.store}, ${r.querySelector('.gwj-st, .gwy-st.need')?.textContent}`;
					if (spots.has(kind)) continue;
					r.querySelector<HTMLElement>('.gwj-pick')!.click();
					await pause(60);
					spots.set(kind, ['.gwy-kv', '.gwy-act', '.gwy-rules'].map((q) => Math.round(doc.querySelector('.gwj ' + q)?.getBoundingClientRect().top ?? -1)).join(', '));
				}
			}
			if (new Set(spots.values()).size > 1) return F(`the panel moves from game to game: ${[...spots].map(([k, v]) => `${k} at ${v}`).join('; ')}`, where + ' Detail');
			if (seen.slice(1).reduce((a, b) => a + Number(b), 0) !== Number(seen[0])) return F(`the stores list ${seen.slice(1).join(' + ')} games, All says ${seen[0]}`, where);
			return P(`${seen[0]} games not in Steam yet (${seen.slice(1).join(', ')}), the panel stands still over ${spots.size} kinds of games`);
		} finally {
			resetAddShow();
			w.__gpeSettings?.close?.();
		}
	},
});

/** Breaks: `freepage`, `freeshift`. */
register({
	id: 'free.page',
	group: 'settings window',
	title: 'Free Games: All lists every store, a store only its own, and the page keeps its place',
	limitMs: 40000,
	run: async () => {
		const w = globalThis as any;
		if (w.__gpeSettings?.isOpen?.()) return S('the settings window is open');
		const doc = getLibraryDocument();
		w.__gpeSettings.open('stores.free');
		try {
			const where = 'frontend/freeBoard.tsx FreeGames';
			if (!(await until(() => doc.querySelector('.gwr-bar') && getLastFreeScan(), 25000))) return W('the stores were not read in time', 'frontend/freeGames.ts scanFreeGames');
			const items = getLastFreeScan()!.items;
			const tabs = Array.from(doc.querySelectorAll<HTMLElement>('.gwr-by button'));
			const keys = ['all', 'steam', 'epic', 'gog', 'itch'];
			if (tabs.length !== keys.length) return F(`${tabs.length} filters instead of ${keys.length}`, where);
			const was = tabs.findIndex((b) => b.classList.contains('on'));
			const kinds = Array.from(doc.querySelectorAll<HTMLElement>('.gwr-kind button'));
			const wasKind = kinds.findIndex((b) => b.classList.contains('on'));
			kinds[0]?.click();
			if (!doc.querySelector('.gwr-bar [data-r="freeOn"] .gs-sw')) return F('"Notify me" is not in the bar', where);
			const places = () => [...tabs, ...kinds].map((b) => Math.round(b.getBoundingClientRect().left)).join();
			await new Promise((r) => setTimeout(r, 400)); // the page slides in when it opens
			const stood = places();
			const seen: Array<{ filter: string; rows: number; tall: number }> = [];
			for (const [n, b] of tabs.entries()) {
				b.click();
				await until(() => b.classList.contains('on'), 1000);
				await new Promise((r) => setTimeout(r, 100));
				const rows = Array.from(doc.querySelectorAll<HTMLElement>('ul.gwr-list .gwr-it'));
				seen.push({ filter: keys[n], rows: rows.length, tall: doc.querySelector<HTMLElement>('.gwr-list')?.offsetHeight ?? 0 });
				const want = items.filter((i) => !n || (i.store ?? 'steam') === keys[n]).length;
				if (rows.length !== want) return F(`${keys[n]} lists ${rows.length} games instead of ${want}`, where, { seen });
				if (rows.some((x) => !x.querySelector('button'))) return F(`${keys[n]}: a game without its button`, where, { seen });
			}
			tabs[0].click();
			for (const [n, want] of [
				[1, items.filter((i) => i.type === 'game').length],
				[2, items.filter((i) => i.type !== 'game').length],
			]) {
				kinds[n]?.click();
				await new Promise((r) => setTimeout(r, 150));
				const got = doc.querySelectorAll('ul.gwr-list .gwr-it').length;
				if (places() !== stood) return F(`the filters move when "${kinds[n]?.textContent}" is chosen`, 'extra.css gs-n; settingsKit.tsx Seg', { stood, now: places() });
				if (got !== want) return F(`"${kinds[n]?.textContent}" lists ${got} instead of ${want}`, where, { seen });
			}
			kinds[Math.max(0, wasKind)]?.click();
			tabs[Math.max(0, was)].click();
			const tall = seen.map((x) => x.tall);
			if (Math.min(...tall) < 200 || Math.max(...tall) - Math.min(...tall) > 2) return F(`the list changes its height with the filter: ${tall.join(', ')}`, 'extra.css gwr-list', { seen });
			return P(seen.map((x) => `${x.filter} ${x.rows}`).join(', '), { seen });
		} finally {
			w.__gpeSettings?.close?.();
		}
	},
});

register({
	id: 'saved.covers',
	group: 'artwork',
	title: "The studio's saved covers can be read, also for games not in the library",
	run: async () => {
		const hook = (globalThis as any).__gpeSaved;
		if (!hook) return F('the bookmark library is not loaded', 'frontend/studioSaved.ts');
		const gone = hook.missing() as Array<[string, number | string]>;
		const disk = asJson<{ ok: boolean; games?: number; covers?: number; lost?: string[]; error?: string }>(await backend.studio_saved_check());
		if (!disk.ok) return F('the bookmarks could not be checked: ' + String(disk.error), 'backend/vhs.lua saved_check');
		const lost = Array.isArray(disk.lost) ? disk.lost : [];
		if (lost.length) return F(`${lost.length} of ${disk.covers} saved covers have no readable picture: ${lost.slice(0, 5).join(', ')}`, 'backend/vhs.lua saved_put / saved_adopt; <plugin data>/studio_saved');
		if (!gone.length) return disk.covers ? P(`${disk.covers} covers of ${disk.games} games are readable`) : I('no saved covers');
		return F(`${gone.length} saved cover(s) could not be read; looked up under ${[...new Set(gone.map((g) => g[1]))].join(', ')}`, 'frontend/studioSaved.ts loadCover, backend/vhs.lua saved_open (0 = a card asked without its game key)');
	},
});