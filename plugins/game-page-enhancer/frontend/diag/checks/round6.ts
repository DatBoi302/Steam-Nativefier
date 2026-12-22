import { asJson } from '../../bridge';
import { FREE_STORES, readOtherStores } from '../../freeGames';
import { getLibraryDocument } from '../../dom';
import { getOverride } from '../../matchStore';
import { getFreeStores } from '../../prefs';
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
	title: 'Your games: "Change match" searches in place, and the artwork rules are there',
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
			if (all('.gwy-rules input, .gwy-rules [role="switch"]').length !== 4 || !doc.querySelector('.gwy-from')) return F('the artwork rules are missing or incomplete', `${where} ArtRules`);
			if (!(await until(() => all('.gwy-cov > button').length, 4000))) return S('no non-Steam game to try it on');
			const cards = all('.gwy-cov > button').filter((b) => getOverride(Number(b.dataset.app)));
			if (!cards.length) return S('no game with a Steam match among the first ones');
			cards[0].click();
			const change = () => all('.gwy-act button').find((b) => b.textContent?.trim() === 'Change match');
			if (!(await until(change, 2000))) return F('a matched game has no "Change match" button', `${where} Detail`);
			change()!.click();
			const field = () => doc.querySelector<HTMLInputElement>('.gwy-pick input');
			if (!(await until(field, 2000))) return F('"Change match" did not open the search', `${where} Picker`);
			if (!field()!.value) return F('the search opened empty', `${where} Picker`);
			all('.gwy-pick button').find((b) => b.textContent?.trim() === 'Cancel')?.click();
			const page = () => all('.gwy-act button').find((b) => b.textContent?.trim() === 'Open page');
			if (!(await until(page, 2000))) return F('Cancel did not bring the buttons back', `${where} Detail`);
			page()!.click();
			return (await until(() => !doc.querySelector('.gw'), 3000)) ? P('search opens with the name filled in, "Open page" shuts the window') : F('"Open page" left the settings window open', 'frontend/windowFront.ts openGamePage');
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
		if (!getFreeStores()) return S('"Other stores too" is off: no store is asked');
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