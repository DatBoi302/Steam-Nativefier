import { asJson } from '../../bridge';
import { FREE_STORES } from '../../freeGames';
import { getLibraryDocument } from '../../dom';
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
			if (all('.gwy-rules input, .gwy-rules button').length !== 5) return F('the artwork rules are missing or incomplete', `${where} ArtRules`);
			if (!(await until(() => all('.gwy-cov > button').length, 4000))) return S('no non-Steam game to try it on');
			const card = all('.gwy-cov > button').find((b) => !b.querySelector('.need'));
			if (!card) return S('no matched game to try it on');
			card.click();
			const change = () => all('.gwy-act button').find((b) => b.textContent?.trim() === 'Change match' || b.textContent?.trim() === 'Find on Steam');
			if (!(await until(change, 2000))) return F('a picked game has no match button', `${where} Detail`);
			if (change()!.textContent!.trim() !== 'Change match') return S('the first game has no Steam match to change');
			change()!.click();
			const field = () => doc.querySelector<HTMLInputElement>('.gwy-pick input');
			if (!(await until(field, 2000))) return F('"Change match" did not open the search', `${where} Picker`);
			return field()!.value ? P('search opened with the name filled in') : F('the search opened empty', `${where} Picker`);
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
		const r = asJson<{ ok: boolean; items?: Array<{ store: string; url?: string; name?: string }>; failed?: string[] }>(await backend.free_games_other(false));
		const items = Array.isArray(r.items) ? r.items : [];
		const failed = Array.isArray(r.failed) ? r.failed : [];
		const data = Object.fromEntries(Object.keys(FREE_STORES).map((s) => [s, items.filter((i) => i.store === s).length]));
		if (failed.length >= Object.keys(FREE_STORES).length) return W('no store answered: probably no internet', 'backend/freegames.lua', data);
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
	title: "The studio's saved covers could be read",
	run: () => {
		const hook = (globalThis as any).__gpeSaved;
		if (!hook) return F('the bookmark library is not loaded', 'frontend/studioSaved.ts');
		const gone = hook.missing() as Array<[string, number | string]>;
		if (!gone.length) return I('no saved cover failed to load since the plugin started');
		return F(`${gone.length} saved cover(s) could not be read; looked up under ${[...new Set(gone.map((g) => g[1]))].join(', ')}`, 'frontend/studioSaved.ts loadCover, backend/vhs.lua saved_open (0 = a card asked without its game key)');
	},
});