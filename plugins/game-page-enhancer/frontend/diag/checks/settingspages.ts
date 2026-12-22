import { getLibraryDocument } from '../../dom';
import { choose, exampleGame, gamesWithPictures, getPick, setPick } from '../../exampleGame';
import { register } from '../runner';
import { litBoxes } from '../../pictures';
import { F, P, S } from '../types';
import { getCurrentAppid } from '../../pageWatcher';
import { isPageSettingsOpen, setPageSettingsOpen } from '../../pageSettingsStore';

/** The hand-made settings pages: each must open and draw its own marker element. The window is closed again afterwards. */
const PAGES: Array<[spec: string, marker: string, what: string]> = [
	['home', '.gw-hero', 'Overview hero'],
	['links.mylinks', '.gwl-row', 'My links'],
	['layout.playbar', '.gwp-row', 'Play bar'],
	['lib.games', '.gwy-bar', 'Your games'],
	['lib.art', '.gwa-fr', 'Artwork'],
	['lib.sty', '.gws-hero', 'Stylizer'],
	['stores.games', '.gwd-bar', 'Add games'],
	['stores.free', '.gwr .gs-seg', 'Free games'],
	['stores.acc', '.gwc-card', 'Accounts'],
	['stores.storage', '.gwi-card, .gwi-empty', 'Install locations'],
	['emu.egames', '.gwe-bar, .gwe-scan', 'Emulators, Games'],
	['emu.prof', '.gwe-hero', 'Emulators, Profile'],
	['emu.auto', '.gwv-page', 'Emulators, Automation'],
	['data.mods', '.gwm-m', 'Modules'],
	['data.bk', '.gwb-card', 'Backups'],
	['about', '.gwo-top', 'About'],
];

register({
	id: 'ui.pages',
	group: 'settings window',
	title: 'The hand-made settings pages open and draw themselves',
	run: async () => {
		const s = (globalThis as any).__gpeSettings;
		if (!s?.open) return F('the settings window is not available', 'frontend/settingsWindow.tsx');
		const missing: string[] = [];
		try {
			for (const [spec, marker, what] of PAGES) {
				s.open(spec);
				let ok = false;
				for (let i = 0; i < 20 && !ok; i++) {
					await new Promise((r) => setTimeout(r, 100));
					ok = !!getLibraryDocument().querySelector(marker);
				}
				if (!ok) missing.push(what);
			}
		} finally {
			s.close?.();
		}
		return missing.length ? F(`these pages did not draw: ${missing.join(', ')}`, 'frontend/settingsSchema.tsx, the page component', { missing }) : P(`${PAGES.length} pages drew`);
	},
});

register({
	id: 'ui.example',
	group: 'settings window',
	title: 'The example game in the settings window follows the pick made in About',
	run: async () => {
		const games = gamesWithPictures();
		if (games.length < 2) return P('fewer than two games have all four pictures; nothing to compare');
		const before = getPick();
		try {
			const want = games[games.length - 1].appid;
			setPick(want);
			await choose();
			if (exampleGame() !== want) return F(`the pick ${want} was ignored (the window uses ${exampleGame()})`, 'frontend/exampleGame.ts: choose()');
			const other = games[0].appid;
			setPick(other);
			await choose();
			if (exampleGame() !== other) return F(`changing the pick to ${other} was ignored (the window uses ${exampleGame()})`, 'frontend/exampleGame.ts: choose()');
			return P('the pick wins, and a changed pick is followed');
		} finally {
			setPick(before);
		}
	},
});

/** [page, a setting on it, the picture's name]: the picture must draw, show art, and its frame must land on what the setting changes. */
const PICTURES: Array<[spec: string, row: string, what: string]> = [
	['layout.header', 'tall', 'Header & logo'],
	['layout.playbar', 'pb-playtime', 'Play bar'],
	['layout.widgets', 'community', 'Widgets'],
	['layout.widgets', 'nativeInfo', 'Widgets, two places at once'],
	['layout.widgets', 'fold', 'Widgets, folding'],
	['links.linkbox', 'lkCols', 'Links box'],
	['links.news', 'newsMax', 'News'],
	['ach.ach', 'achCol', 'Achievements'],
	['steam.menus', 'mStore', 'Steam menus'],
	['steam.launch', 'loOpts', 'Launch options'],
	['steam.browser', 'bhOn', 'Store browser'],
	['notif.toasts', 'toast', 'Pop-ups'],
	['lib.list', 'icons', 'Library list'],
	['notif.sounds', 'snd', 'Sounds'],
	['stores.rules', 'importCol', 'When games are added'],
	['emu.auto', 'emuAuto', 'Automation'],
];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

register({
	id: 'ui.frames',
	group: 'settings window',
	title: 'The live pictures draw with art, and their frame lands on what a setting changes',
	limitMs: 60_000,
	run: async () => {
		const s = (globalThis as any).__gpeSettings;
		if (!s?.open) return F('the settings window is not available', 'frontend/settingsWindow.tsx');
		const bad: string[] = [];
		try {
			for (const [spec, row, what] of PICTURES) {
				await wait(250);
				s.open(spec);
				let pv: HTMLElement | null = null;
				const d = getLibraryDocument();
				for (let i = 0; i < 30 && !(pv && d.querySelector(`.gw-pvl [data-r="${row}"]`)); i++) {
					await wait(100); // the old page's picture may still be there: wait for THIS page's row as well
					pv = d.querySelector<HTMLElement>('.gwv-in');
				}
				if (!pv) {
					bad.push(`${what}: no picture`);
					continue;
				}
				const needsArt = spec.startsWith('layout.') || spec.startsWith('links.') || spec.startsWith('ach.');
				if (needsArt) {
					await wait(700); // pictures load from Steam's artwork folder
					const imgs = [...pv.querySelectorAll('img')];
					if (!imgs.length || !imgs.some((i) => i.complete && i.naturalWidth > 0)) bad.push(`${what}: no art`);
				}
				pv = getLibraryDocument().querySelector<HTMLElement>('.gwv-in') ?? pv;
				const r = getLibraryDocument().querySelector<HTMLElement>(`.gw-pvl [data-r="${row}"]`);
				if (!r) {
					bad.push(`${what}: row ${row} not found (page shows ${getLibraryDocument().querySelector('.gw-main h1, .gw-head h1')?.textContent ?? '?'})`);
					continue;
				}
				r.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
				await wait(650);
				if (!pv.querySelector(`[data-f~="${row}"]`)) {
					if (row.startsWith('pb-') || spec === 'layout.widgets') bad.push(`${what}: ${row} lights nothing`);
					continue; // elsewhere a setting with no visible effect lights nothing, and the caption says so
				}
				const on = [...pv.querySelectorAll<HTMLElement>('.gwv-foc.on')].map((f) => f.getBoundingClientRect());
				const want = litBoxes(pv, row);
				if (on.length !== want.length) bad.push(`${what}: ${on.length} frames for ${want.length} places`);
				else {
					const off = Math.max(...want.map((a, i) => Math.max(Math.abs(on[i].left - a.left), Math.abs(on[i].top - a.top), Math.abs(on[i].right - a.right), Math.abs(on[i].bottom - a.bottom))));
					if (off > 2) bad.push(`${what}: a frame is ${Math.round(off)} px off`);
				}
				// one frame across both columns covers things the setting does not change
				const pic = pv.getBoundingClientRect();
				if (spec === 'layout.widgets' && on.some((a) => a.width > pic.width * 0.8 && a.height > pic.height * 0.3)) bad.push(`${what}: one frame covers most of the picture`);
				r.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
			}
		} finally {
			s.close?.();
		}
		return bad.length ? F(`${bad.join('; ')}`, 'frontend/pictures.tsx', { bad }) : P(`${PICTURES.length} pictures drew; each frame landed on its target`);
	},
});

/** The page menu (hamburger on a game page): opens, shows the five-tab strip it should for this game, and closes again. Only on a game page. */
register({
	id: 'ui.pagemenu',
	group: 'settings window',
	title: 'The page menu opens on a game page with its tabs, and shuts again',
	run: async () => {
		const doc = getLibraryDocument();
		const burger = doc.querySelector('[data-gpe-burger]') as HTMLElement | null;
		if (!getCurrentAppid()) return S('no game page is open, so there is no page menu to try');
		if (!burger) return F('a game page is open but has no menu button', 'frontend/pageBurger.ts');
		const wasOpen = isPageSettingsOpen();
		try {
			if (!wasOpen) setPageSettingsOpen(true);
			let tabs: string[] = [];
			for (let i = 0; i < 20 && tabs.length < 3; i++) {
				await new Promise((r) => setTimeout(r, 100));
				tabs = Array.from(doc.querySelectorAll('.gm-tabs button')).map((b) => String(b.textContent).trim());
			}
			if (tabs.length < 3) return F('the menu did not draw its tabs', 'frontend/pageMenu.tsx', { tabs });
			for (const need of ['Game', 'Artwork', 'This page']) if (!tabs.includes(need)) return F(`the tab "${need}" is missing`, 'frontend/pageMenu.tsx', { tabs });
			const empty: string[] = [];
			for (const t of tabs) {
				(Array.from(doc.querySelectorAll('.gm-tabs button')).find((b) => String(b.textContent).trim() === t) as HTMLElement).click();
				await new Promise((r) => setTimeout(r, 350));
				if (!doc.querySelector('.gm-c')?.children.length) empty.push(t);
			}
			if (empty.length) return F(`these tabs are empty: ${empty.join(', ')}`, 'frontend/pageMenu.tsx', { empty });
			return P(`${tabs.length} tabs: ${tabs.join(', ')}`);
		} finally {
			setPageSettingsOpen(wasOpen);
		}
	},
});

const ALL_SPECS = 'about.about ach.ach data.bk data.mods dev.dev emu.auto emu.egames emu.prof home.home layout.header layout.playbar layout.widgets lib.art lib.games lib.list lib.sty links.linkbox links.mylinks links.news notif.sounds notif.toasts steam.browser steam.launch steam.menus stores.acc stores.free stores.games stores.rules stores.storage'.split(' ');

/** Rectangles of the page frame and its cards (what a revisit must give back unchanged). */
/** Pages that fill from a live scan: their cards come and go while they load, so only the frame itself is compared. */
const LIVE = new Set(['stores.games', 'emu.egames', 'lib.games', 'stores.acc', 'stores.free', 'emu.prof']);
const frame = (doc: Document, live = false) => {
	const out: string[] = [];
	doc.querySelectorAll(live ? '.gw-pane, .gw-pvl, .gw-pva' : '.gw-pane, .gw-pvl, .gw-pva, .gw-pane .gw-sf').forEach((e, i) => {
		if (i > 40) return;
		const r = e.getBoundingClientRect();
		out.push([Math.round(r.left), Math.round(r.top), Math.round(r.width)].join(','));
	});
	return out;
};

/** What sticks out of its card: a box whose content is wider than it (clipped) or a child that ends past the card's right edge. */
const sticks = (doc: Document): string[] => {
	const bad: string[] = [];
	doc.querySelectorAll('.gw-pane .gw-sf').forEach((card) => {
		const c = card as HTMLElement;
		const r = c.getBoundingClientRect();
		if (r.width < 60) return;
		if (c.scrollWidth > c.clientWidth + 2 && getComputedStyle(c).overflowX !== 'visible') bad.push(`${String(c.className).slice(0, 30)} is ${c.scrollWidth - c.clientWidth}px wider than itself`);
		for (const k of Array.from(c.querySelectorAll('button, input, label, [role=switch], p, small, b'))) {
			if (k.closest('.gwv-in, .gwv, [data-nofit], .gwo-strip, .gwy-lst')) continue;
			const q = k.getBoundingClientRect();
			if (q.width > 0 && q.right > r.right + 2) {
				bad.push(`${k.tagName.toLowerCase()} "${String(k.textContent).trim().slice(0, 18)}" ends ${Math.round(q.right - r.right)}px past its card`);
				break;
			}
		}
	});
	return bad;
};

register({
	id: 'ui.fit',
	group: 'settings window',
	title: 'Nothing on a settings page sticks out of its card, and a second visit looks the same',
	limitMs: 120_000,
	run: async () => {
		const s = (globalThis as any).__gpeSettings;
		if (!s?.open) return F('the settings window is not available', 'frontend/settingsWindow.tsx');
		const doc = getLibraryDocument();
		const out: string[] = [];
		const shift: string[] = [];
		try {
			for (const spec of ALL_SPECS) {
				s.open(spec);
				await wait(1500);
				const a = frame(doc, LIVE.has(spec));
				for (const b of sticks(doc)) out.push(`${spec}: ${b}`);
				s.open(spec === 'home.home' ? 'about.about' : 'home.home');
				await wait(700);
				s.open(spec);
				await wait(1300);
				const b = frame(doc, LIVE.has(spec));
				// a list that loads (the games list) may grow: compare the left and top edges and the widths only
				if (a.length === b.length && a.some((v, i) => v !== b[i])) shift.push(spec);
			}
		} finally {
			s.close?.();
		}
		if (out.length || shift.length) return F([out.length ? `sticks out: ${out.slice(0, 4).join('; ')}` : '', shift.length ? `moved on a second visit: ${shift.join(', ')}` : ''].filter(Boolean).join(' | '), 'Docs/tools/settings-window/source-v6.css (a grid child without min-width: 0, a scroll bar that comes and goes)', { out, shift });
		return P(`${ALL_SPECS.length} pages: all inside their cards, same place on a second visit`);
	},
});
