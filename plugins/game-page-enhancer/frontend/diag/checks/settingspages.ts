import { keptLinks, putLinks } from '../../presetStore';
import { getLibraryDocument } from '../../dom';
import { choose, exampleGame, gamesWithPictures, getPick, setPick } from '../../exampleGame';
import { register } from '../runner';
import { ALL_SPECS, settingsWalk } from './walk';
import { onGamePage } from './pages';
import { litBoxes } from '../../pictures';
import { getAchievementsEnabled, getBrowserHistoryKeep, getBrowserHistoryList, setBrowserHistoryList } from '../../prefs';
import { record } from '../../browserHistory';
import { testBar } from '../../playbarHost';
import { AREA_ALIAS, AREAS } from '../../settingsSchema';
import { breaks } from '../breaks';
import { answerOf } from '../../settingsKit';
import { foldersToOffer } from '../../installLocations';
import { F, P, S, W } from '../types';
import { isShortcutApp } from '../../matchStore';
import { getCurrentAppid, goQuietly, refreshCurrentPage } from '../../pageWatcher';
import { isPageSettingsOpen, setPageSettingsOpen } from '../../pageSettingsStore';

register({
	id: 'ui.pages',
	group: 'settings window',
	title: 'The hand-made settings pages open and draw themselves',
	limitMs: 150_000, // the walk is made here
	run: async (c) => {
		const w = await settingsWalk(c);
		if (w.error) return F(w.error, 'frontend/settingsWindow.tsx');
		return w.missing.length ? F(`these pages did not draw: ${w.missing.join(', ')}`, 'frontend/settingsSchema.tsx, the page component', { missing: w.missing }) : P(`${w.drew} pages drew`);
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
	['layout.header', 'tall', 'Header & Logo'],
	['layout.playbar', 'pb-playtime', 'Play Bar'],
	['layout.widgets', 'community', 'Widgets'],
	['layout.widgets', 'nativeInfo', 'Widgets, two places at once'],
	['layout.widgets', 'fold', 'Widgets, folding'],
	['links.linkbox', 'lkCols', 'Links Box'],
	['links.news', 'newsMax', 'News'],
	['ach.ach', 'achCol', 'Achievements'],
	['steam.menus', 'mStore', 'Steam menus'],
	['steam.launch', 'loOpts', 'Launch Options'],
	['stores.browser', 'bhOn', 'Browser'],
	['notif.all', 'toast', 'Pop-ups'],
	['lib.list', 'icons', 'Library List'],
	['notif.all', 'snd', 'Sounds'],
	['stores.acc', 'importCol', 'New games from a store'],
	['layout.widgets', 'tidy', 'Widgets, page buttons'],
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
				for (let i = 0; i < 30 && !(pv && d.querySelector(`.gw-pvl [data-r="${row}"], .gw-cl [data-r="${row}"]`)); i++) {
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
				const r = getLibraryDocument().querySelector<HTMLElement>(`.gw-pvl [data-r="${row}"], .gw-cl [data-r="${row}"]`);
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

/** The page menu (hamburger on a game page): opens, shows the tabs it should for this game, and closes again. Only on a game page. */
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
				goQuietly('/library/app/' + id);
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
		for (const need of ['Game', 'Artwork', 'This Page']) if (!tabs.includes(need)) return { tabs, bad: `the tab "${need}" is missing` };
		const empty: string[] = [];
		for (const t of tabs) {
			buttons().find((b) => label(b) === t)?.click();
			// the Artwork tab of a Steam game stays blank until the backend has told which pictures are the user's own
			for (let i = 0; i < 40 && (i < 3 || (buttons().length && !doc.querySelector('.gm-c')?.children.length)); i++) await pause(100);
			if (!buttons().length) return { tabs, bad: `opening the tab "${t}" crashed the menu`, where: 'err.recent has the error; most likely a hook after an early return in a part of that tab' };
			if (!doc.querySelector('.gm-c')?.children.length) empty.push(t);
			if (t === 'Game' && isShortcutApp(getCurrentAppid() ?? 0) && getAchievementsEnabled()) {
				const heads = Array.from(doc.querySelectorAll('.gm-c h3, .gm-c h4, .gm-c .gm-h, .gm-c .gm-ti')).map((x) => String(x.textContent).trim());
				for (const need of [/^(Achievements|Console Game)/, /^Unlock Pop-Ups/]) if (!heads.some((h) => need.test(h))) return { tabs, bad: `the Game tab has no box "${need.source.replace(/[\^()]/g, '')}"`, where: 'frontend/pageMenu.tsx, pageMenuAch.tsx' };
			}
			if (t === 'This Page') {
				const wrong = Array.from(doc.querySelectorAll<HTMLElement>('.gm-tri')).filter((x) => x.querySelectorAll('button svg').length !== 3 || x.querySelectorAll('[aria-checked=true]').length !== 1 || x.scrollWidth > x.clientWidth + 1);
				if (wrong.length || !doc.querySelector('.gm-tri')) return { tabs, bad: `${wrong.length} switches of This page do not show one state of three`, where: 'frontend/linksSection.tsx GameSwitch' };
				// a press plays the page again; the menu must stay the same element, else it blinks and nothing can slide
				const menu = doc.querySelector('.gm');
				refreshCurrentPage();
				await pause(900);
				if (doc.querySelector('.gm') !== menu) return { tabs, bad: 'the menu is built anew when a setting on it changes', where: 'frontend/gameInfoMount.tsx' };
				// a switch and a link change their own part of the page, at once and without a flash
				const box = doc.querySelector('[data-clb-links]');
				const row = Array.from(doc.querySelectorAll('.gm-tri')).pop()?.parentElement?.children[2];
				const was = row?.querySelector<HTMLElement>('[aria-checked=true]')?.dataset.k;
				const press = async (k?: string) => (row?.querySelector<HTMLElement>(`[data-k=${k}]`)?.click(), await pause(700));
				await press(was === 'on' ? 'off' : 'on');
				await press(was);
				if (box && !box.isConnected) return { tabs, bad: 'a switch builds the whole page anew, which flashes', where: 'frontend/linksSection.tsx FeatureSwitch' };
				const appid = getCurrentAppid();
				const chip = doc.querySelector<HTMLElement>('.gm-links .gm-chip.on');
				if (box && appid && chip) {
					const kept = keptLinks(appid);
					const count = () => box.querySelectorAll('.gpe-cell').length;
					const had = count();
					try {
						chip.click();
						for (let i = 0; i < 20 && count() === had; i++) await pause(100);
						if (count() === had) return { tabs, bad: 'a link switched off stays on the page', where: 'frontend/linksSection.tsx LinksGrid' };
					} finally {
						await putLinks(appid, kept);
					}
				}
				const wide = new Set(Array.from(doc.querySelectorAll<HTMLElement>('.gm-links .gm-chip')).map((x) => Math.round(x.getBoundingClientRect().width / 3)));
				if (wide.size > 1) return { tabs, bad: 'the links of This page are not equally wide', where: 'frontend/pageMenuCss.ts .gm-links' };
			}
		}
		return empty.length ? { tabs, bad: `these tabs are empty: ${empty.join(', ')}` } : { tabs };
	} finally {
		setPageSettingsOpen(wasOpen);
	}
}

register({
	id: 'ui.fit',
	group: 'settings window',
	title: 'Nothing on a settings page sticks out of its card, and a second visit looks the same',
	limitMs: 150_000,
	run: async (c) => {
		const { error, out, shift } = await settingsWalk(c);
		if (error) return F(error, 'frontend/settingsWindow.tsx');
		if (out.length || shift.length) return F([out.length ? `sticks out: ${out.slice(0, 4).join('; ')}` : '', shift.length ? `moved on a second visit: ${shift.join(', ')}` : ''].filter(Boolean).join(' | '), 'Docs/tools/settings-window/source-v6.css (a grid child without min-width: 0, a scroll bar that comes and goes)', { out, shift });
		return P(`${ALL_SPECS.length} pages: all inside their cards, ${c.full ? 'same place on a second visit' : 'one visit each'}`);
	},
});

register({
	id: 'ui.screens',
	group: 'settings window',
	title: 'Every setting can be reached on small and scaled-up screens',
	limitMs: 150_000,
	run: async (c) => {
		const { error, small } = await settingsWalk(c);
		if (error) return F(error, 'frontend/settingsWindow.tsx');
		return small.length ? F(small.slice(0, 6).join('; '), 'Docs/tools/settings-window/source-v6.css, the @media sizes', { small }) : P(`${ALL_SPECS.length} pages on 7 window sizes, 1010 to 1536 px wide (1080p at 125, 150 and 175 %)`);
	},
});

register({
	id: 'ui.places',
	group: 'settings window',
	title: 'Every setting has one place, and no tab is nearly empty',
	run: async () => {
		const bad: string[] = [];
		const odd = { id: 'odd', title: 'Odd', icon: '', tabs: [{ id: 'one', title: 'Stores', cards: [{ id: 'x', title: '', rows: [{ id: 'mStore' }, { id: 'odd' }] }] }, { id: 'two', title: 'Two', cards: [] }] } as unknown as (typeof AREAS)[number];
		const areas = breaks.places ? [...AREAS, odd] : AREAS;
		const seen = new Map<string, string>();
		for (const a of areas) {
			if (a.tabs.length > 6) bad.push(`${a.title} has ${a.tabs.length} tabs`);
			for (const t of a.tabs) {
				const at = `${a.title} > ${t.title}`;
				if (t.title.split(' ').length > 3) bad.push(`“${t.title}” is a long name for a tab`);
				if (areas.some((x) => x !== a && x.title === t.title)) bad.push(`${at} is called like another page`);
				const rows = t.cards.flatMap((c) => c.rows ?? []);
				if (a.tabs.length > 1 && !t.cards.some((c) => c.custom) && rows.length < 4) bad.push(`${at} has only ${rows.length} settings`);
				for (const r of rows.filter((x) => x.t !== 'go')) {
					if (seen.has(r.id)) bad.push(`${r.id} is under ${seen.get(r.id)} and ${at}`);
					seen.set(r.id, at);
				}
			}
		}
		for (const [old, now] of Object.entries(AREA_ALIAS)) {
			const [x, y] = now.split('.');
			if (!areas.find((a) => a.id === x)?.tabs.some((t) => t.id === y)) bad.push(`the old address ${old} leads nowhere`);
		}
		return bad.length ? F(bad.slice(0, 5).join('; '), 'the rules above AREAS in frontend/settingsSchema.tsx') : P(`${areas.length} pages, ${areas.reduce((n, a) => n + a.tabs.length, 0)} tabs, ${seen.size} settings`);
	},
});

register({
	id: 'browser.history',
	group: 'settings window',
	title: 'Pages of the store window and of Steam’s browser share one history',
	run: async () => {
		if (!getBrowserHistoryKeep()) return S('the history is only kept until Steam closes');
		const before = getBrowserHistoryList();
		try {
			record('https://store.steampowered.com/?gpe-diag');
			record('https://itch.io/?gpe-diag', true);
			const l = getBrowserHistoryList();
			const ok = l[0]?.url === 'https://itch.io/?gpe-diag' && l[0].own === true && l[1]?.url === 'https://store.steampowered.com/?gpe-diag' && !l[1].own;
			return ok ? P('both are kept, and each goes back to its own browser') : F('a page of the store window is not remembered, or opens in the wrong browser', 'frontend/browserHistory.ts record');
		} finally {
			setBrowserHistoryList(before);
		}
	},
});

register({
	id: 'bar.quick',
	group: 'performance',
	title: 'The play bar remembers all its numbers, and finding it costs nothing',
	run: async () => {
		const { kept, ms } = await testBar();
		const data = { kept, ms_per_look: Math.round(ms * 1000) / 1000 };
		if (kept.length !== 2) return F(`of two numbers that came in together ${kept.length} was kept: a page you come back to fills in late`, 'frontend/playbarHost.ts remember', data);
		return ms > 0.05 ? W(`finding the play bar takes ${data.ms_per_look} ms, 150 times per page`, 'frontend/playbarHost.ts sectionsOf', data) : P(`${data.ms_per_look} ms per look`, data);
	},
});

register({
	id: 'import.offers',
	group: 'settings window',
	title: 'A store’s own folder is not offered when the folder around it is',
	run: async () => {
		const at = (...l: string[]) => l.map((path) => ({ path }));
		const got = (roots: string[], chosen: string[] = []) => foldersToOffer(at(...roots), chosen).map((r) => r.path).join(' | ');
		const cases: Array<[string, string]> = [
			[got(['D:\\Games', 'D:\\Games\\Itch.io', 'D:\\Games\\GOG', 'D:\\Games\\Epic Games', 'E:\\Games\\VR']), 'D:\\Games | E:\\Games\\VR'],
			[got(['D:\\Games\\itch.io', 'E:\\Old'], ['d:\\games\\']), 'E:\\Old'], // the folder around it is looked in already
			[got(['F:\\GOG', 'F:\\Other']), 'F:\\GOG | F:\\Other'], // on its own it is a folder like any other
		];
		const bad = cases.filter(([a, b]) => a !== b);
		return bad.length ? F(`offered: ${bad[0][0]}; expected: ${bad[0][1]}`, 'frontend/installLocations.tsx foldersToOffer') : P('three made-up PCs');
	},
});

register({
	id: 'ui.answers',
	group: 'settings window',
	title: 'A Test button says what came out',
	run: async () => {
		const said = [{ ok: true, message: 'Works' }, { ok: false, message: 'No' }, 'Done', undefined, { ok: true }].map((x) => answerOf(x)).map((x) => (x ? `${x.how}:${x.text}` : '-')).join(' ');
		return said === 'ok:Works bad:No ok:Done - -' ? P('good, bad and no answer') : F(`the answers came out as: ${said}`, 'frontend/settingsKit.tsx answerOf');
	},
});
