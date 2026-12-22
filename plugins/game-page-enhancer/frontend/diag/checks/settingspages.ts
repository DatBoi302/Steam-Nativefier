import { getLibraryDocument } from '../../dom';
import { choose, exampleGame, gamesWithPictures, getPick, setPick } from '../../exampleGame';
import { register } from '../runner';
import { onGamePage } from './pages';
import { litBoxes } from '../../pictures';
import { F, P, S } from '../types';
import { isShortcutApp } from '../../matchStore';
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
	limitMs: 25_000,
	run: async (c) => {
		// a Steam game and a non-Steam game: their menus are built from different parts (the Artwork tab once crashed on Steam games only)
		const sm = await c.samples();
		await onGamePage(c);
		const ids = [getCurrentAppid(), ...Object.values(sm)].filter((x): x is number => !!x);
		const said = new Map<string, string>();
		for (const id of ids) {
			const kind = isShortcutApp(id) ? 'non-Steam game' : 'Steam game';
			if (said.has(kind)) continue;
			if (getCurrentAppid() !== id) {
				const button = (): Element | null => getLibraryDocument().querySelector('[data-gpe-burger]');
				const old = button();
				(globalThis as any).SteamUIStore?.Navigate?.('/library/app/' + id);
				for (let i = 0; i < 80 && (getCurrentAppid() !== id || !button() || button() === old); i++) await pause(100);
				await pause(800); // a page that has just arrived shuts the menu once (pageBurger.ts)
			}
			const r = await tryMenu();
			if (r.bad) return F(`${kind}: ${r.bad}`, r.where ?? 'frontend/pageMenu.tsx', { tabs: r.tabs });
			said.set(kind, `${kind}: ${r.tabs.join(', ')}`);
		}
		return said.size ? P([...said.values()].join('; ')) : S('no game page is open, so there is no page menu to try');
	},
});

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Opens the menu of the page that is open and presses every tab. A tab that crashes takes the whole menu with it. */
async function tryMenu(): Promise<{ tabs: string[]; bad?: string; where?: string }> {
	const doc = getLibraryDocument();
	const buttons = (): HTMLElement[] => Array.from(doc.querySelectorAll<HTMLElement>('.gm-tabs button'));
	const label = (b: HTMLElement): string => String(b.textContent).trim();
	let tabs: string[] = [];
	for (let i = 0; i < 30 && !doc.querySelector('[data-gpe-burger]'); i++) await pause(100);
	if (!doc.querySelector('[data-gpe-burger]')) return { tabs, bad: 'the page has no menu button', where: 'frontend/pageBurger.ts' };
	const wasOpen = isPageSettingsOpen();
	try {
		if (!wasOpen) setPageSettingsOpen(true);
		for (let i = 0; i < 30 && tabs.length < 3; i++) {
			await pause(100);
			tabs = buttons().map(label);
		}
		if (tabs.length < 3) return { tabs, bad: 'the menu did not draw its tabs (if the last tab used crashes, it never does)' };
		for (const need of ['Game', 'Artwork', 'This page']) if (!tabs.includes(need)) return { tabs, bad: `the tab "${need}" is missing` };
		const empty: string[] = [];
		for (const t of tabs) {
			buttons().find((b) => label(b) === t)?.click();
			// the Artwork tab of a Steam game stays blank until the backend has told which pictures are the user's own
			for (let i = 0; i < 40 && (i < 3 || (buttons().length && !doc.querySelector('.gm-c')?.children.length)); i++) await pause(100);
			if (!buttons().length) return { tabs, bad: `opening the tab "${t}" crashed the menu`, where: 'err.recent has the error; most likely a hook after an early return in a part of that tab' };
			if (!doc.querySelector('.gm-c')?.children.length) empty.push(t);
		}
		return empty.length ? { tabs, bad: `these tabs are empty: ${empty.join(', ')}` } : { tabs };
	} finally {
		setPageSettingsOpen(wasOpen);
	}
}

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

/** The frame once it has held still for 300 ms (or `max` ms are over). */
const settled = async (doc: Document, live: boolean, max: number): Promise<string[]> => {
	let last = '';
	let same = 0;
	let now: string[] = [];
	for (let t = 0; t < max && same < 3; t += 100) {
		await pause(100);
		now = frame(doc, live);
		same = now.length && now.join('|') === last ? same + 1 : 0;
		last = now.join('|');
	}
	return now;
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
			let strip = k.parentElement; // a row that scrolls sideways goes on past the edge by design
			while (strip && strip !== c && !/auto|scroll/.test(getComputedStyle(strip).overflowX)) strip = strip.parentElement;
			if (strip && strip !== c) continue;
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
	run: async (c) => {
		const s = (globalThis as any).__gpeSettings;
		if (!s?.open) return F('the settings window is not available', 'frontend/settingsWindow.tsx');
		const doc = getLibraryDocument();
		const out: string[] = [];
		const shift: string[] = [];
		try {
			for (const spec of ALL_SPECS) {
				s.open(spec);
				const a = await settled(doc, LIVE.has(spec), c.full ? 1500 : 900);
				for (const b of sticks(doc)) out.push(`${spec}: ${b}`);
				if (!c.full) continue; // the second visit tests our own style sheet, and takes most of the time
				s.open(spec === 'home.home' ? 'about.about' : 'home.home');
				await settled(doc, false, 700);
				s.open(spec);
				const b = await settled(doc, LIVE.has(spec), 1500);
				// a list that loads (the games list) may grow: compare the left and top edges and the widths only
				if (a.length === b.length && a.some((v, i) => v !== b[i])) shift.push(spec);
			}
		} finally {
			s.close?.();
		}
		if (out.length || shift.length) return F([out.length ? `sticks out: ${out.slice(0, 4).join('; ')}` : '', shift.length ? `moved on a second visit: ${shift.join(', ')}` : ''].filter(Boolean).join(' | '), 'Docs/tools/settings-window/source-v6.css (a grid child without min-width: 0, a scroll bar that comes and goes)', { out, shift });
		return P(`${ALL_SPECS.length} pages: all inside their cards, ${c.full ? 'same place on a second visit' : 'one visit each'}`);
	},
});
