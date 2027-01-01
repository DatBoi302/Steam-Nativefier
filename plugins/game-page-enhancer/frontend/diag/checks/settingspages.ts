import { installFolders, searchFolders } from '../../itchInstall';
import { TIP_MAX } from '../../settingsGroup';
import { keptLinks, putLinks } from '../../presetStore';
import { getLibraryDocument } from '../../dom';
import { choose, exampleGame, gamesWithPictures, getPick, setPick } from '../../exampleGame';
import { register } from '../runner';
import { ALL_SPECS, settingsWalk } from './walk';
import { onGamePage } from './pages';
import { litBoxes } from '../../pictures';
import { getAchievementsEnabled, getBrowserHistoryKeep, getBrowserHistoryList, getFoldStyle, getNewsBadgeWho, getNonSteamWidgets, setBrowserHistoryList, getScanInstalls } from '../../prefs';
import { record } from '../../browserHistory';
import { testBar } from '../../playbarHost';
import { AREA_ALIAS, AREAS } from '../../settingsSchema';
import { menuProbe } from '../../steamLook';
import { breaks } from '../breaks';
import { answerOf } from '../../settingsKit';
import { sumDrives, type Folder, type SteamFolder } from '../../drives';
import { slices } from '../../installsPage';
import { asJson } from '../../bridge';
import { resolveSteamId3 } from '../../steamUser';
import { consolePlaces, emulatorRows } from '../../consoleTab';
import { placeRows, suggestedFolders } from '../../installLocations';
import { homeFrom, movesAlong, standsFrom } from '../../backupHome';
import { ruled } from '../../saveCopies';
import { cloudRows, sameGame, saveGames } from '../../savesPage';
import { cloudBytes } from '../../steamCloud';
import { F, P, S, W } from '../types';
import { isShortcutApp } from '../../matchStore';
import { isStoreGame } from '../../gameType';
import { markOf } from '../../kindMark';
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

/** Every page made of groups (settingsGroup.tsx) lines up: names start on one edge, options one step further in, controls and chips end on one edge. */
register({
	id: 'ui.lines',
	group: 'settings window',
	title: 'On the settings pages names start on one edge and controls end on one edge',
	limitMs: 30_000,
	run: async () => {
		const s = (globalThis as any).__gpeSettings;
		if (!s?.open) return F('the settings window is not available', 'frontend/settingsWindow.tsx');
		const d = getLibraryDocument();
		const bad: string[] = [];
		const specs = AREAS.flatMap((a) => a.tabs.filter((t) => t.cards.some((x) => x.lines)).map((t) => [`${a.id}.${t.id}`, t.cards.find((x) => x.lines)!.id]));
		try {
			for (const [spec, first] of specs) {
				s.open(spec);
				for (let i = 0; i < 30 && !d.querySelector(`.gw-pane [data-c="${first}"] .gw-line`); i++) await wait(100);
				await wait(400);
				for (let i = 0; i < 20 && d.getAnimations().some((x) => x.playState === 'running' && (x.effect as KeyframeEffect | null)?.target?.closest?.('.gw-pane') && x.effect?.getTiming().iterations !== Infinity); i++) await wait(100); // the rows still slide in
				if (!d.querySelector(`.gw-pane [data-c="${first}"] .gw-line`)) {
					bad.push(`${spec}: the page did not open`); // or the page before it is measured again and passes for this one
					continue;
				}
				const all = (sel: string): HTMLElement[] => [...d.querySelectorAll<HTMLElement>(`.gw-pane ${sel}`)].filter((e) => e.offsetWidth);
				const edges = (what: string, els: HTMLElement[], at: 'left' | 'right') => {
					const by = new Map<number, HTMLElement[]>();
					for (const e of els) {
						const col = (e.closest('.gw-cl, .gw-pvl') ?? e.closest('.gw-grp') ?? e).getBoundingClientRect()[at]; // on a page with two columns each has its own edges
						const x = Math.round(e.getBoundingClientRect()[at] - col) + (breaks.lines && e === els[0] ? 6 : 0);
						const k = [...by.keys()].find((v) => Math.abs(v - x) < 2) ?? x;
						by.set(k, [...(by.get(k) ?? []), e]);
					}
					if (by.size < 2) return;
					const [, ...odd] = [...by].sort((a, b) => b[1].length - a[1].length);
					bad.push(`${spec}: ${what} off the line: ${odd.flatMap(([x, l]) => l.map((e) => `${(e.closest('[data-r]') as HTMLElement | null)?.dataset.r ?? e.textContent} (${x})`)).slice(0, 4).join(', ')}`);
				};
				// a button without a switch stands under the buttons that have one behind them
				const inner = (e: HTMLElement): boolean => e.matches('.gs-ic:last-child') && !!e.closest('.gw-sf')?.querySelector('.gw-line .gs-ctl > .gs-ic + .gs-sw');
				const ends = all('.gs-ctl > :last-child, .gw-tl > :last-child');
				const controls = ends.filter((e) => !inner(e) && !e.matches('.gs-rst')); // a reset arrow with nothing behind it is small and mostly hidden
				const lone = ends.filter(inner);
				if (lone.length) edges('buttons', [...all('.gw-line .gs-ctl > .gs-ic:has(+ .gs-sw)').filter((e) => lone.some((l) => l.closest('.gw-sf') === e.closest('.gw-sf'))), ...lone], 'right');
				if (!controls.length) {
					bad.push(`${spec}: did not draw`);
					continue;
				}
				edges('controls', [...controls, ...all('.gw-chips > .gw-chip:nth-child(4n)')], 'right');
				const kids = all('.gwi.gw-kids .gw-lh .gs-lab .t'); // rows that belong to the line above stand further in, all on one edge
				if (kids.length) edges('inner names', kids, 'left');
				edges('names', [...all('.gw-lh .gs-lab .t').filter((e) => !kids.includes(e)), ...all('.gw-chips > .gw-chip:nth-child(4n + 1)')], 'left');
				edges('options', all('.gw-kids .gs-lab .t'), 'left');
				const flat = all('.gw-grp:has(.gw-line)').filter((e) => {
					const sf = e.querySelector<HTMLElement>('.gw-line')!.closest<HTMLElement>('.gw-sf')!;
					const c = d.defaultView!.getComputedStyle(sf);
					return breaks.flat || (c.backgroundImage === 'none' && c.backgroundColor === 'rgba(0, 0, 0, 0)');
				});
				if (flat.length) bad.push(`${spec}: a group without its panel: ${flat.map((e) => e.dataset.c ?? e.querySelector('h2')?.textContent).slice(0, 4).join(', ')}`);
				const x = d.querySelector('.gpe-sw .gw-x svg');
				if (x && (breaks.flat || !x.closest('.gpe-x') || !d.defaultView!.getComputedStyle(x).transitionProperty.includes('transform'))) bad.push('the close X does not spin');
				const said = [...d.querySelectorAll<HTMLElement>('.gw-pane .gw-line [data-tip].gs-info, .gw-pane .gw-chip[data-tip]')].filter((e) => e.matches('.gw-chip') || e.dataset.tip!.length > TIP_MAX);
				if (said.length) bad.push(`${spec}: ${said.length} explanations too long or on a button`);
				const odd = all('.gs-seg').filter((e) => {
					const chosen = e.querySelector('[aria-checked="true"]')?.textContent;
					return !!chosen && e.matches('.lit') !== (!e.dataset.view && chosen !== 'Off' && chosen !== '—');
				});
				if (odd.length) bad.push(`${spec}: a choice in the wrong colour (Off and a mere view are grey, a setting has the theme's colour): ${odd.map((e) => (e.closest('[data-r]') as HTMLElement | null)?.dataset.r).slice(0, 4).join(', ')}`);
				const twice = all('.gw-line .gs-ctl').filter((e) => e.querySelector('[data-scope]') && e.querySelectorAll('.gs-seg, .gs-sw').length > 1);
				if (twice.length) bad.push(`${spec}: two controls for which games: ${twice.map((e) => (e.closest('[data-r]') as HTMLElement | null)?.dataset.r).slice(0, 4).join(', ')}`);
			}
		} finally {
			s.close?.();
		}
		return bad.length ? F(bad.join('; '), 'frontend/settingsGroup.tsx, extra.css', { bad }) : P(`${specs.length} pages line up`);
	},
});

/** The small menus on the Menus page are painted like Steam's own menu in the theme that is on. */
register({
	id: 'theme.menu',
	group: 'settings window',
	title: 'The small menus in the settings look like Steam’s own menu',
	limitMs: 10_000,
	run: async () => {
		const s = (globalThis as any).__gpeSettings;
		if (!s?.open) return F('the settings window is not available', 'frontend/settingsWindow.tsx');
		const d = getLibraryDocument();
		const w = d.defaultView!;
		const box = d.createElement('div');
		box.style.cssText = 'position:fixed;left:-900px;top:0;width:220px';
		box.innerHTML = menuProbe();
		d.body.appendChild(box);
		try {
			const real = breaks.ownmenu ? { ...pixelsOf(w, box), fill: 'rgb(1, 2, 3)' } : pixelsOf(w, box);
			if (!real.fill) return F('Steam’s menu was not found', 'frontend/steamLook.ts menuProbe');
			s.open('menus.menus');
			let ul: HTMLElement | null = null;
			for (let i = 0; i < 30 && !(ul = d.querySelector<HTMLElement>('.gwv-menus ul')); i++) await wait(100);
			if (!ul) return F('the small menus did not draw', 'frontend/pictures4.tsx');
			await wait(500);
			ul = d.querySelector<HTMLElement>('.gwv-menus ul');
			if (!ul) return F('the small menus went away', 'frontend/pictures4.tsx');
			const c = w.getComputedStyle(ul);
			return c.backgroundImage.includes(real.fill) && c.borderTopLeftRadius === real.corner ? P(`${real.fill}, corner ${real.corner}`) : F(`Steam's is ${real.fill}, corner ${real.corner}; ours ${c.backgroundImage.slice(0, 80)}, corner ${c.borderTopLeftRadius}`, 'frontend/steamLook.ts readMenu');
		} finally {
			box.remove();
			s.close?.();
		}
	},
});
/** The fill and corner of the menu in a probe box, read without our own reader. */
function pixelsOf(w: Window, box: HTMLElement): { fill: string; corner: string } {
	const menu = box.querySelector<HTMLElement>('[data-mn]')!;
	const inner = menu.firstElementChild!;
	const layer = w.getComputedStyle(inner, '::after');
	const all = [w.getComputedStyle(inner.firstElementChild!), ...(layer.content !== 'none' ? [layer] : []), w.getComputedStyle(inner), w.getComputedStyle(menu)];
	const on = all.filter((c) => !/, 0\)$|transparent/.test(c.backgroundColor));
	return { fill: on[0]?.backgroundColor ?? '', corner: [...on, ...all].find((c) => parseFloat(c.borderTopLeftRadius))?.borderTopLeftRadius ?? '0px' };
}

/** Themes like Zehn take every shadow away; our thin outlines are shadows. Wears such a rule for a moment and looks whether they are still there. */
register({
	id: 'ui.rings',
	group: 'settings window',
	title: 'A theme that removes all shadows leaves our outlines',
	limitMs: 15_000,
	run: async () => {
		const s = (globalThis as any).__gpeSettings;
		if (!s?.open) return F('the settings window is not available', 'frontend/settingsWindow.tsx');
		const d = getLibraryDocument();
		const st = d.createElement('style');
		st.textContent = '* { box-shadow: none !important; }';
		try {
			s.open('layout.game');
			for (let i = 0; i < 30 && !d.querySelector('.gw-pane .gw-line'); i++) await wait(100);
			await wait(300);
			d.head.appendChild(st);
			await wait(300); // the outline fades
			const seen = (['.gs-seg', '.gw-chip:not(.on)'] as const).map((sel) => [sel, d.querySelector(`.gw-pane ${sel}`)] as const).filter(([, e]) => e);
			if (!seen.length) return F('nothing with an outline was drawn', 'frontend/settingsGroup.tsx');
			const gone = seen.filter(([, e]) => d.defaultView!.getComputedStyle(e!).boxShadow === 'none').map(([sel]) => sel);
			return gone.length ? F(`no outline left on ${gone.join(', ')}`, 'frontend/themeColors.ts (RING)', { gone }) : P(`${seen.length} kinds of outline stay`);
		} finally {
			st.remove();
			s.close?.();
		}
	},
});

/** [page, a setting on it, the picture's name]: the picture must draw, show art, and its frame must land on what the setting changes. */
const PICTURES: Array<[spec: string, row: string, what: string]> = [
	['layout.game', 'tall', 'Header & Logo'],
	['layout.game', 'pb-playtime', 'Play Bar'],
	['layout.game', 'community', 'Widgets'],
	['layout.game', 'friendsBox', 'Friends who play'],
	['layout.game', 'statusBox', 'Activity'],
	['layout.game', 'nativeInfo', 'Widgets, two places at once'],
	['layout.game', 'fold', 'Widgets, folding'],
	['layout.game', 'lkCols', 'Links Box'],
	['layout.game', 'workshopBox', 'Workshop'],
	['layout.game', 'achCol', 'Achievements'],
	['menus.menus', 'mStore', 'Steam menus'],
	['launch.launch', 'loOpts', 'Launch Options'],
	['menus.menus', 'bhOn', 'Browser'],
	['notif.all', 'toast', 'Pop-ups'],
	['launch.launch', 'missing', 'Library List'],
	['layout.game', 'newsNew', 'The NEW chip'],
	['notif.all', 'snd', 'Sounds'],
	['art.art', 'artSgdb', 'Artwork'],
	['art.art', 'artRepCus', 'Artwork, what may be replaced'],
	['art.art', 'ovlLook', 'Artwork, overlays'],
	['launch.launch', 'ptTrack', 'Play time'],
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
				s.open(spec, row); // a folded setting is only there once opened
				let pv: HTMLElement | null = null;
				const d = getLibraryDocument();
				// a page with two pictures: the one that knows this setting
				const pane = (): HTMLElement | null => ((all) => all.find((x) => x.querySelector(`[data-f~="${row}"]`)) ?? all[0] ?? null)([...d.querySelectorAll<HTMLElement>('.gwv-in')]);
				for (let i = 0; i < 30 && !(pv && d.querySelector(`.gw-pvl [data-r="${row}"], .gw-cl [data-r="${row}"]`)); i++) {
					await wait(100); // the old page's picture may still be there: wait for THIS page's row as well
					pv = pane();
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
				pv = pane() ?? pv;
				const r = getLibraryDocument().querySelector<HTMLElement>(`.gw-pvl [data-r="${row}"], .gw-cl [data-r="${row}"]`);
				if (!r) {
					bad.push(`${what}: row ${row} not found (page shows ${getLibraryDocument().querySelector('.gw-main h1, .gw-head h1')?.textContent ?? '?'})`);
					continue;
				}
				r.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
				await wait(650);
				if (!pv.querySelector(`[data-f~="${row}"]`)) {
					if (row.startsWith('pb-') || spec === 'layout.game') bad.push(`${what}: ${row} lights nothing`);
					continue; // elsewhere a setting with no visible effect lights nothing, and the caption says so
				}
				let on: DOMRect[] = [];
				let want: DOMRect[] = [];
				let off = 0;
				for (let i = 0; i < 2; i++) {
					on = [...pv.querySelectorAll<HTMLElement>('.gwv-foc[data-on]')].map((f) => f.getBoundingClientRect());
					want = litBoxes(pv, row);
					off = on.length !== want.length ? 99 : Math.max(0, ...want.map((a, k) => Math.max(Math.abs(on[k].left - a.left), Math.abs(on[k].top - a.top), Math.abs(on[k].right - a.right), Math.abs(on[k].bottom - a.bottom))));
					if (off <= 2) break;
					await wait(700); // the page may still glide in; a frame that stays behind is the fault
				}
				if (on.length !== want.length) bad.push(`${what}: ${on.length} frames for ${want.length} places`);
				else if (off > 2) bad.push(`${what}: a frame is ${Math.round(off)} px off`);
				// one frame across both columns covers things the setting does not change
				const pic = pv.getBoundingClientRect();
				if (spec === 'layout.game' && row !== 'tall' && !row.startsWith('pb-') && on.some((a) => a.width > pic.width * 0.8 && a.height > pic.height * 0.3)) bad.push(`${what}: one frame covers most of the picture`);
				r.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
			}
		} finally {
			s.close?.();
		}
		return bad.length ? F(`${bad.join('; ')}`, 'frontend/pictures.tsx', { bad }) : P(`${PICTURES.length} pictures drew; each frame landed on its target`);
	},
});

/** Breaks: `kindflash` (NEW at once, the box after a reload), `kindlit`. */
register({
	id: 'ui.kind',
	group: 'settings window',
	title: 'Steam game / non-Steam game under the picture changes only what differs',
	limitMs: 15_000,
	run: async () => {
		const s = (globalThis as any).__gpeSettings;
		const d = getLibraryDocument();
		try {
			s.open('layout.game');
			await wait(1500);
			const pick = (): HTMLElement[] => [...d.querySelectorAll<HTMLElement>('.gwv-kind button')];
			const at = pick().findIndex((b) => b.getAttribute('aria-checked') === 'true');
			if (at < 0) return F('no choice under the picture', 'frontend/playbarSettings.tsx PageKind');
			const cloud = (): Element | null => d.querySelector('.gwv-play [data-s="pbcloud"]');
			const chips = (): number => d.querySelectorAll('.gwv-new').length;
			const [c0, n0] = [cloud(), chips()];
			pick()[1 - at].click();
			await wait(400);
			const [c1, n1] = [cloud(), chips()];
			/** Frames in the picture while the mouse is on the line of the non-Steam widgets. */
			const lit = async (): Promise<number> => {
				const r = d.querySelector<HTMLElement>('.gw-pvl [data-r="nsWidgets"], .gw-cl [data-r="nsWidgets"]');
				r?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
				await wait(400);
				const n = d.querySelectorAll('.gwv-foc[data-on]').length;
				r?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
				await wait(250);
				return n;
			};
			const isSteam = (): boolean => pick().findIndex((b) => b.getAttribute('aria-checked') === 'true') === 0;
			const seen: Record<string, number> = { [isSteam() ? 'steam' : 'ns']: await lit() };
			pick()[at].click();
			await wait(400);
			seen[isSteam() ? 'steam' : 'ns'] = await lit();
			const bad = [c0 && c1 && c0 !== c1 && 'Cloud is built anew', getNewsBadgeWho() === 'all' && n0 !== n1 && 'NEW comes and goes', seen.steam !== 0 && `non-Steam widgets light ${seen.steam} places on a Steam game`, !seen.ns && getNonSteamWidgets() && 'non-Steam widgets light nothing on a non-Steam game'].filter(Boolean);
			return bad.length ? F(bad.join('; '), 'frontend/pictures.tsx') : P('Cloud and NEW stay; non-Steam widgets light up on non-Steam games only');
		} finally {
			s.close?.();
		}
	},
});

/** Break: `foldshow`. Presses the choice that is on, so nothing is changed. */
register({
	id: 'ui.foldshow',
	group: 'settings window',
	title: 'Picking a fold animation plays it in the picture',
	limitMs: 15_000,
	run: async () => {
		const s = (globalThis as any).__gpeSettings;
		const d = getLibraryDocument();
		try {
			s.open('layout.game');
			await wait(1500);
			if (!d.querySelector('.gwv-sec > b > svg')) return S('widgets do not fold on the kind of page that is shown');
			const row = (): HTMLElement | null => d.querySelector<HTMLElement>('[data-r=foldAnim]');
			if (!row()?.getClientRects().length) d.querySelector<HTMLElement>('[data-r=fold] [aria-expanded=false], [data-r=fold][aria-expanded=false]')?.click();
			await wait(500);
			const now = row()?.querySelector<HTMLElement>('[role=radio][aria-checked=true]');
			if (!now) return F('the line for the animation was not found', 'frontend/settingsSchema.tsx');
			const tall = (): number => Math.min(...[...d.querySelectorAll<HTMLElement>('.gwv-sec')].filter((e) => !e.closest('.gwv-part.off')).map((e) => e.querySelector<HTMLElement>('.gwv-box')?.offsetHeight ?? 99));
			const before = tall();
			now.click();
			await wait(850);
			const mid = tall();
			await wait(1200);
			const after = tall();
			const left = d.querySelector('[data-folds]') ? 'it does not end' : '';
			const bad = [mid > 1 && `nothing folded (${mid} px)`, Math.abs(after - before) > 1 && `${before} px before, ${after} px after`, left].filter(Boolean);
			return bad.length ? F(bad.join('; '), 'frontend/pictures.tsx useFoldShow') : P(`folded and opened again (${getFoldStyle()})`);
		} finally {
			s.close?.();
		}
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
	title: 'Installs & Updates lists the right folders and one default',
	run: async () => {
		const places = (locs: string[], chosen: string, auto: string) => placeRows(locs, chosen, auto).map((r) => r.path + (r.dflt ? ' *' : '')).join(' | ');
		const emu = (id: string, ...folders: string[]) => ({ id, path: `C:\\${id}\\${id}.exe`, name: id, folders });
		const cases: Array<[string, string]> = [
			[places(['E:\\Games'], '', 'D:\\Games'), 'E:\\Games | D:\\Games *'], // the one found by itself
			[places(['E:\\Games', 'D:\\Games'], 'E:\\Games', 'D:\\Games'), 'E:\\Games * | D:\\Games'],
			[consolePlaces([emu('Two', 'E:\\A', 'E:\\B'), emu('One', 'e:\\a\\', 'E:\\Mine')], ['E:\\Mine']).map((r) => r.path + (r.from ? ` (${r.from})` : '')).join(' | '), 'E:\\Mine | e:\\a\\ (One) | E:\\B (Two)'],
		];
		cases.push(
			[suggestedFolders(['D:\\Games', 'D:\\Games\\GOG', 'E:\\Games'].map((path) => ({ path })), ['d:\\games\\']).shown.map((r) => r.path).join(' | '), 'E:\\Games'],
			[JSON.stringify(suggestedFolders(['E:\\Games', 'F:\\Old'].map((path) => ({ path })), [], ['f:\\old\\', 'G:\\Gone'])), '{"shown":[{"path":"E:\\\\Games"}],"hidden":1}'],
			[emulatorRows([emu('Two', 'E:\\A'), emu('One')], ['c:\\two\\two.exe', 'C:\\Gone.exe']).map((r) => r.name + (r.mine ? ' x' : '')).join(' | '), 'Gone x | One | Two x'],
		);
		const bad = cases.filter(([a, b]) => a !== b);
		if (bad.length) return F(`listed: ${bad[0][0]}; expected: ${bad[0][1]}`, 'frontend/installLocations.tsx placeRows, suggestedFolders; frontend/consoleTab.tsx consolePlaces, emulatorRows');
		if (getScanInstalls()) {
			const [all, inst] = await Promise.all([searchFolders(), installFolders()]);
			const left = inst.find((f) => !all.some((x) => x.replace(/[\\/]+$/, '').toLowerCase() === f.replace(/[\\/]+$/, '').toLowerCase()));
			if (left) return F(`${left} is an install location and is not searched`, 'frontend/itchInstall.tsx searchFolders');
		}
		// the + of a line whose window never answers
		const w = globalThis as any;
		if (w.__gpeSettings?.isOpen?.()) return S('the settings window is open');
		const sys = w.SteamClient?.System;
		const real = sys?.OpenFileDialog;
		let asked = 0;
		try {
			sys.OpenFileDialog = () => (asked++, new Promise(() => undefined));
			if (sys.OpenFileDialog === real) return W('Steam’s folder window cannot be stood in for here', 'frontend/diag/checks/settingspages.ts import.offers');
			w.__gpeSettings.open('inst.inst');
			const doc = getLibraryDocument();
			const plus = () => doc.querySelector<HTMLElement>('[data-r="lookFolders"] .gs-ic');
			for (let i = 0; i < 40 && !plus(); i++) await wait(100);
			plus()?.click();
			for (let i = 0; i < 30 && !asked; i++) await wait(100);
			await wait(100);
			if (!asked) return F('the + does not ask for a folder', 'frontend/installLocations.tsx FolderCount');
			if (!plus()?.getAttribute('aria-busy')) return F('the + does not show that Steam’s window is open', 'frontend/settingsKit.tsx ActBtn, Act.asks');
			doc.defaultView?.dispatchEvent(new Event('focus')); // the window was closed and never said so
			await wait(200);
			if (plus()?.getAttribute('aria-busy')) return F('the + keeps spinning after Steam’s window was closed', 'frontend/settingsKit.tsx ActBtn, Act.asks');
		} finally {
			if (sys) sys.OpenFileDialog = real;
			w.__gpeSettings?.close?.();
		}
		return P(`${cases.length} made-up lists; the + spins until Steam’s window is closed`);
	},
});

/** Break: `deadroots` (a drive that is gone), `drivesum` (sizes that do not add up). */
register({
	id: 'stores.drives',
	group: 'settings window',
	title: 'Installs: only folders that exist are offered, and the storage picture adds up',
	run: async () => {
		const GB = 1 << 30;
		const steam: SteamFolder[] = [
			{ strFolderPath: 'D:\\Steam', strUserLabel: 'Fast', nCapacity: 100 * GB, nFreeSpace: 20 * GB, nUsedSize: 30 * GB, vecApps: [{ nAppID: 5, strAppName: 'S', nUsedSize: 30 * GB }, { nAppID: 228980, strAppName: 'Runtimes', nUsedSize: 1 }] },
			{ strFolderPath: 'X:\\Steam', nCapacity: 9 * GB, nFreeSpace: 9 * GB, nUsedSize: 0, bIsMounted: false },
		];
		const folders: Folder[] = [
			{ appid: 1, folder: 'd:\\games\\a', bytes: 10 * GB, fresh: true },
			{ appid: 2, folder: 'D:\\Games\\B', fresh: false },
			{ appid: 3, folder: 'E:\\Games\\C', bytes: 90 * GB, fresh: true },
			{ appid: 5, folder: 'D:\\Games\\Empty', bytes: 0, fresh: true },
			{ appid: 4, folder: 'Q:\\Gone\\D', bytes: GB, fresh: true },
		];
		const ds = sumDrives(steam, folders, [{ path: 'E:\\Games', present: true, free: 5 * GB, total: 50 * GB }], (id) => `Game ${id}`, () => 'gog');
		if (breaks.drivesum) ds.forEach((x) => (x.by.other.bytes += GB));
		const bad: string[] = [];
		const d = ds.find((x) => x.letter === 'D');
		if (ds.map((x) => x.letter).sort().join('') !== 'DE') bad.push(`drives: ${ds.map((x) => x.letter).join('')}`);
		for (const x of ds) {
			const all = Object.values(x.by).reduce((n, p) => n + p.bytes, 0) + x.free;
			if (all !== x.total && x.letter === 'D') bad.push(`${x.letter}: the parts make ${Math.round(all / GB)} of ${Math.round(x.total / GB)} GB`);
			if (slices(x).reduce((n, s) => n + s.share, 0) > 100.01) bad.push(`${x.letter}: the ring is more than full`);
		}
		if (d?.by.steam.n !== 1 || d.by.gog.n !== 2 || d.waiting !== 1 || d.top[0]?.name !== 'S') bad.push('games are counted wrong');
		// the real ones: every folder that is offered is there
		const id3 = await resolveSteamId3();
		const roots = id3 ? asJson<{ roots?: { path: string }[] }>(await backend.import_roots(id3)).roots : [];
		const offered = [...(Array.isArray(roots) ? roots : []), ...(breaks.deadroots ? [{ path: 'Q:\\games' }] : [])];
		for (const r of offered) if (!asJson<{ ok: boolean }>(await backend.size_stat(r.path)).ok) bad.push(`${r.path} is offered and does not exist`);
		return bad.length ? F(bad.join('; '), 'frontend/drives.ts sumDrives, frontend/installsPage.tsx slices, backend/importer.lua folder_roots') : P(`${offered.length} folders offered, all there; the picture adds up`);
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

const linksTab = async (): Promise<HTMLElement | null> => {
	const s = (globalThis as any).__gpeSettings;
	s?.open?.('layout.links');
	const d = getLibraryDocument();
	for (let i = 0; i < 30 && !d.querySelector('.gwl-lists .gw-line'); i++) await wait(100);
	await wait(500);
	return d.querySelector<HTMLElement>('.gwl-lists');
};

/** Break: `homegrow`. */
register({
	id: 'ui.home',
	group: 'settings window',
	title: 'The Overview needs no scroll bar, with any module open',
	limitMs: 15_000,
	run: async () => {
		const s = (globalThis as any).__gpeSettings;
		if (!s?.open) return F('the settings window is not available', 'frontend/settingsWindow.tsx');
		const d = getLibraryDocument();
		try {
			s.open('home.home');
			await wait(1100);
			const body = d.querySelector<HTMLElement>('.gw-body')!;
			const heads = [...d.querySelectorAll<HTMLElement>('.gwm-tg')];
			if (heads.length < 2) return F('the modules did not appear', 'frontend/modulesCard.tsx');
			for (const h of heads) {
				h.click();
				await wait(420);
				const over = body.scrollHeight - body.clientHeight;
				if (over > 0) return d.defaultView!.innerHeight < 900 ? W(`${over} px too much in a window ${d.defaultView!.innerHeight} px high`, 'extra.css .gw-hero') : F(`${h.getAttribute('aria-label')}: ${over} px too much`, 'extra.css .gw-hero');
				if (d.querySelectorAll('.gwm-m.open').length !== 1) return F('opening one module leaves another open', 'frontend/modulesCard.tsx');
			}
			return P(`${heads.length} modules, banner ${d.querySelector<HTMLElement>('.gw-hero')!.offsetHeight} px`);
		} finally {
			s.close?.();
		}
	},
});

/** Break: `homegrow` (no room), `cardgrow` (a line that grows with what it shows), `listhop` (columns that move). */
register({
	id: 'ui.backups',
	group: 'settings window',
	title: 'Backups and Saved Games need no page scroll bar, and an opened line keeps its height',
	limitMs: 25_000,
	run: async () => {
		const s = (globalThis as any).__gpeSettings;
		if (!s?.open) return F('the settings window is not available', 'frontend/settingsWindow.tsx');
		const d = getLibraryDocument();
		const low = d.defaultView!.innerHeight < 900;
		const over = (): number => {
			const b = d.querySelector<HTMLElement>('.gw-body')!;
			return b.scrollHeight - b.clientHeight;
		};
		try {
			s.open('data.bk');
			await wait(1100);
			const heads = [...d.querySelectorAll<HTMLElement>('.gwk .gwm-tg')];
			if (heads.length !== 3) return F(`${heads.length} lines instead of 3`, 'frontend/backupsPage.tsx');
			const tall = new Set<number>();
			for (const h of heads) {
				h.click();
				await wait(420);
				if (d.querySelectorAll('.gwk .gwm-m.open').length !== 1) return F('opening one line leaves another open', 'frontend/backupsPage.tsx');
				if (over() > 0) return low ? W(`${over()} px too much in a low window`, 'extra.css .gwk-bk') : F(`${h.getAttribute('aria-label')}: ${over()} px too much`, 'extra.css .gwk-bk');
				tall.add(d.querySelector<HTMLElement>('.gwk-tray')!.offsetHeight);
			}
			heads[0].click();
			await wait(420);
			[...d.querySelectorAll<HTMLButtonElement>('.gwk .gwm-m.open .gwk-acts button')].pop()!.click(); // Restore…: only looks
			await wait(400);
			if (breaks.cardgrow) d.querySelector<HTMLElement>('.gwk-tray')!.style.height = '190px';
			tall.add(d.querySelector<HTMLElement>('.gwk-tray')!.offsetHeight);
			if (tall.size !== 1) return F(`the opened part changes its height: ${[...tall].join(', ')} px`, 'extra.css .gwk-tray');
			s.open('data.saves');
			for (let i = 0; i < 40 && !d.querySelector('.gwk-g'); i++) await wait(150);
			await wait(400);
			if (over() > 0) return F(`Saved Games: ${over()} px too much`, 'extra.css .gwk-sv');
			const spots = new Set<string>();
			const views = [...d.querySelectorAll<HTMLElement>('.gwk-bar .gs-seg button')];
			for (const [i, b] of views.entries()) {
				b.click();
				await wait(260);
				const r = d.querySelector<HTMLElement>('.gwk-g');
				if (r && breaks.listhop && i) r.style.gridTemplateColumns = '32px 1fr 190px 170px 76px 76px 16px';
				if (r) spots.add([...r.children].map((c) => Math.round(c.getBoundingClientRect().left)).join(' '));
			}
			views[0]?.click();
			if (spots.size > 1) return F(`the columns move from list to list: ${[...spots].join(' / ')}`, 'savesPage.tsx, extra.css .gwk-g');
			return P(`3 lines of ${[...tall][0]} px, ${d.querySelectorAll('.gwk-g').length} games drawn`);
		} finally {
			s.close?.();
		}
	},
});

/** Break: `tabwide`. */
register({
	id: 'ui.tabs',
	group: 'settings window',
	title: 'The tabs stand in the same place on every page of the settings window, and their names fit',
	limitMs: 30_000,
	run: async () => {
		const s = (globalThis as any).__gpeSettings;
		if (!s?.open) return F('the settings window is not available', 'frontend/settingsWindow.tsx');
		const d = getLibraryDocument();
		const at = new Map<string, string>();
		try {
			for (const a of AREAS.filter((x) => x.tabs.length > 1)) {
				s.open(`${a.id}.${a.tabs[0].id}`);
				await wait(at.size ? 420 : 1100);
				[...d.querySelectorAll<HTMLElement>('.gw-tabs button')].forEach((b, i) => {
					const spot = `${b.offsetLeft}+${b.offsetWidth}`;
					const had = at.get(String(i));
					if (!had) at.set(String(i), spot);
					else if (had !== spot) at.set('bad', `${b.textContent}: ${spot}, elsewhere ${had}`);
					if (b.scrollWidth > b.clientWidth) at.set('bad', `${b.textContent} does not fit`);
				});
			}
		} finally {
			s.close?.();
		}
		return at.has('bad') ? F(at.get('bad')!, 'extra.css .gw-tabs button') : at.size ? P(`${at.size} places`) : F('no tabs were found', 'frontend/settingsWindow.tsx');
	},
});

/** Breaks: `backuphome`, `kindmark`. */
register({
	id: 'backup.logic',
	group: 'settings window',
	title: 'The main backup folder leaves folders of their own alone, and copies of saves find their game',
	run: async () => {
		const bad: string[] = [];
		const want = (got: unknown, must: unknown, what: string): void => void (JSON.stringify(got) !== JSON.stringify(must) && bad.push(`${what}: ${JSON.stringify(got)}`));
		want(homeFrom('', { artwork: 'F:\\B\\Artworks', settings: 'f:\\b\\Nativefier Settings\\' }), 'F:\\B', 'two kinds that share a folder');
		want(homeFrom('', { artwork: 'F:\\B\\Artworks', settings: 'E:\\x' }), '', 'one kind alone');
		want(homeFrom('D:/New/', { artwork: 'F:\\B\\Artworks' }), 'D:\\New', 'a folder that was set');
		want((['F:\\B\\Artworks', '', 'E:\\x'] as const).map((f) => standsFrom('F:\\B', 'artwork', f)), ['home', 'default', 'own'], 'where a kind stands');
		want(movesAlong('F:\\B', { settings: 'F:\\B\\Nativefier Settings', artwork: 'E:\\x', emu: '', saves: '' }), ['settings', 'emu', 'saves'], 'what goes along to another main folder');
		const held = (game: string, key: string) => ({ game, dir: `C:\\s\\${game} [${key}]`, copies: 1, damaged: 0, bytes: 5, at: 9 });
		const apps = [{ id: 1, same: 1, names: ['Old Name'], here: true, at: 1 }, { id: 2, same: 2, names: ['Twin'], here: true, at: 5 }, { id: 3, same: 3, names: ['Twin'], here: true, at: 8 }, { id: 4, same: 9, names: ['Both'], here: true, at: 8 }, { id: 5, same: 9, names: ['Both'], here: true, at: 2 }];
		const l = saveGames([held('Before', 'aaaaaaaaaa'), held('Twin', 'bbbbbbbbbb'), held('Gone', 'cccccccccc'), held('Both', 'dddddddddd'), held('Both', 'eeeeeeeeee')], breaks.backuphome ? apps.map((a) => ({ ...a, same: a.id })) : apps, { aaaaaaaaaa: 1, dddddddddd: 4, eeeeeeeeee: 5 }).filter((g) => g.copies);
			want(l.map((g) => `${g.id}:${g.name}:${g.copies}`).sort(), ['0:Gone:1', '1:Old Name:1', '3:Twin:1', '4:Both:2'], 'whose copies they are, one row for a game');
			want(cloudRows(l, [{ id: 5, store: 'epic', here: true }]).map((g) => `${g.id}:${g.copies}`), ['5:2'], 'the cloud copy of a game');
			want([...cloudBytes(true)], [0x80, 0xf1, 0x04, 1], 'what Steam is told about its cloud');
		want([sameGame('Warhammer 40,000 Rites of War', [{ appid: 7, name: 'Rites of War Soundtrack' }, { appid: 8, name: 'Warhammer 40,000: Rites of War (Classic)' }]), sameGame('Doom', [{ appid: 9, name: 'DOOM 3' }])], breaks.backuphome ? [0, 0] : [8, 0], 'the picture of a game that left the library');
		want([ruled(undefined, 'ns', true), ruled(undefined, 'ns', false), ruled(false, 'all', true), ruled(true, 'off', false)], [true, false, false, true], 'which games are copied after playing');
		const bare = ((globalThis as any).appStore?.allApps ?? []).map((a: any) => a.appid >>> 0).filter((id: number) => !isShortcutApp(id) || isStoreGame(id)).map(markOf).filter((m: { d: string }) => !m.d).map((m: { name: string }) => m.name);
		if (bare.length) bad.push(`no logo for ${[...new Set(bare)].join(', ')} (kindMark.tsx)`);
		return bad.length ? F(bad.slice(0, 3).join('; '), 'frontend/backupHome.ts, savesPage.tsx saveGames, saveCopies.tsx ruled', { bad }) : P('folders, games and the switch, made up');
	},
});

/** Breaks: `pvstay`, `cardgrow`, `logohop`. */
register({
	id: 'ui.stay',
	group: 'settings window',
	title: 'The game page picture stays when its tab changes, and an account card keeps its height while a key is typed',
	limitMs: 15_000,
	run: async () => {
		const s = (globalThis as any).__gpeSettings;
		if (!s?.open) return F('the settings window is not available', 'frontend/settingsWindow.tsx');
		const d = getLibraryDocument();
		try {
			s.open('layout.game');
			await wait(1000);
			const pic = d.querySelector('.gw-pva .gwv');
			d.querySelector<HTMLElement>('.gw-tabs [data-tab="links"]')?.click();
			await wait(400);
			if (!pic || d.querySelector('.gw-pva .gwv') !== pic) return F('Layout to Links draws the picture anew: it flashes', 'frontend/settingsWindow.tsx gw-pane key');
			s.open('stores.acc');
			await wait(500);
			const cards = [...d.querySelectorAll<HTMLElement>('.gwc-card')];
			const high = () => [...new Set(cards.map((x) => Math.round(x.getBoundingClientRect().height)))];
			if (cards.length !== 7 || high().length !== 1) return F(`${cards.length} account cards, ${high().join(' / ')} px high`, 'frontend/keyAccounts.tsx');
			const was = high()[0];
			const logo = d.querySelector<HTMLElement>('.gwc-card .gwc-lg')!;
			if (breaks.logohop) logo.style.willChange = 'auto';
			if (d.defaultView!.getComputedStyle(logo).willChange !== 'transform') return F('the logo hops by a pixel when the mouse leaves its card', 'extra.css .gwc-lg will-change');
			const card = d.querySelector<HTMLElement>('.gwc-card[data-store="retro"]')!;
			card.querySelector<HTMLElement>('.gwc-b .gs-ic, .gwc-b .pri')?.click();
			await wait(200);
			const boxes = card.querySelectorAll('.gwc-form input').length;
			const now = Math.round(card.getBoundingClientRect().height);
			return boxes !== 2 || now !== was ? F(`with the boxes open: ${boxes} boxes, ${was} to ${now} px`, 'extra.css .gwc-form') : P(`one picture, 7 cards of ${was} px`);
		} finally {
			s.close?.();
		}
	},
});

/** Break: `topbar`. */
register({
	id: 'ui.topbar',
	group: 'settings window',
	title: 'Every page of the settings starts at the same height, with tabs or without',
	limitMs: 20_000,
	run: async () => {
		const s = (globalThis as any).__gpeSettings;
		if (!s?.open) return F('the settings window is not available', 'frontend/settingsWindow.tsx');
		const d = getLibraryDocument();
		const at = new Map<number, string[]>();
		try {
			s.open('home.home');
			await wait(900); // the window grows as it opens
			for (const a of AREAS) {
				s.open(`${a.id}.${a.tabs[0].id}`);
				await wait(200);
				const tops = ['.gw-body', '.gw-find', '.gw-x'].map((q) => Math.round(d.querySelector(q)!.getBoundingClientRect().top - d.querySelector('.gw-main')!.getBoundingClientRect().top));
				const k = tops[0] * 1e6 + tops[1] * 1e3 + tops[2];
				at.set(k, [...(at.get(k) ?? []), a.title]);
				const last = d.querySelector('.gw-tabs button:last-of-type')?.getBoundingClientRect();
				if (last && last.right > d.querySelector('.gw-find')!.getBoundingClientRect().left) return F(`${a.title}: the tabs reach into the search`, 'source-v6.css .gw-tabs');
			}
		} finally {
			s.close?.();
		}
		return at.size > 1 ? F([...at].map(([k, v]) => `${v.join(', ')}: ${Math.floor(k / 1e6)} px`).join('; '), 'source-v6.css .gw-head') : P(`${AREAS.length} pages start at ${Math.floor([...at.keys()][0] / 1e6)} px`);
	},
});

/** Break: `ownbar`. */
register({
	id: 'theme.bar',
	group: 'settings window',
	title: 'The scroll bars in the settings are Steam’s, as the theme left them',
	limitMs: 15_000,
	run: async () => {
		const d = getLibraryDocument();
		const w = d.defaultView!;
		const steam = d.createElement('div');
		steam.style.cssText = 'position:fixed;left:-900px;top:0;width:80px;height:60px;overflow:hidden scroll';
		steam.innerHTML = '<div style="height:400px"></div>';
		try {
			const lists = await linksTab();
			if (!lists) return F('the Links tab did not draw', 'frontend/myLinks.tsx');
			d.body.appendChild(steam);
			const read = (e: HTMLElement) => {
				const was = e.style.overflowY;
				e.style.overflowY = 'scroll';
				const t = w.getComputedStyle(e, '::-webkit-scrollbar-thumb');
				const out = { w: e.offsetWidth - e.clientWidth, thumb: `${t.backgroundColor} ${t.backgroundImage.slice(0, 80)} ${t.borderRadius} ${w.getComputedStyle(e).scrollbarWidth}` };
				e.style.overflowY = was;
				return out;
			};
			const [ours, theirs] = [read(lists), read(steam)];
			if (d.getElementById('gpe-theme')?.textContent?.includes('.gpe-sw ::-webkit-scrollbar')) return ours.w >= 5 ? P(`this theme hides its bar, ours is a plain one of ${ours.w} px`) : F('this theme hides its bar and ours is gone too', 'frontend/steamLook.ts plainBar');
			return Math.abs(ours.w - theirs.w) > 1 || ours.thumb !== theirs.thumb ? F(`Steam's: ${theirs.w} px ${theirs.thumb}; ours: ${ours.w} px ${ours.thumb}`, 'source-v6.css: no scrollbar rules there') : P(`${ours.w} px, ${ours.thumb}`);
		} finally {
			steam.remove();
			(globalThis as any).__gpeSettings?.close?.();
		}
	},
});

/** Break: `linkmark`. */
register({
	id: 'ui.links.hover',
	group: 'settings window',
	title: 'Pointing at a link in the settings frames it in the picture',
	run: async () => {
		try {
			const lists = await linksTab();
			if (!lists) return S('no links are set');
			const d = lists.ownerDocument;
			const row = lists.querySelector<HTMLElement>('.gw-line')!;
			const name = row.querySelector('.t')!.textContent!;
			row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
			await wait(350);
			const on = d.querySelector('.gw-pva .gwv-foc[data-on]')?.getBoundingClientRect();
			const at = on && [...d.querySelectorAll<HTMLElement>('.gw-pva .gwv-lk > span')].find((e) => ((r) => Math.abs(r.left - on.left) < 12 && Math.abs(r.top - on.top) < 12)(e.getBoundingClientRect()));
			row.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
			await wait(400);
			if (at?.textContent?.replace(/\u200b/g, '') !== name) return F(`pointing at ${name} framed ${at?.textContent ?? 'nothing'}`, 'frontend/myLinks.tsx linkMark, pictures.tsx');
			return d.querySelector('.gw-pva .gwv-foc[data-on]') ? F('the frame stays after the mouse left', 'frontend/pictures.tsx LitPane') : P(`${name} is framed and let go again`);
		} finally {
			(globalThis as any).__gpeSettings?.close?.();
		}
	},
});

/** Break: `linkdrag`. Takes the first link past the second and back again before letting go: nothing is saved. */
register({
	id: 'ui.links.drag',
	group: 'settings window',
	title: 'A link in the hand pushes the others aside, and put back it changes nothing',
	run: async () => {
		try {
			const lists = await linksTab();
			if (!lists) return S('no links are set');
			const d = lists.ownerDocument;
			const names = () => [...lists.querySelectorAll('.gw-line .t')].map((e) => e.textContent).join('|');
			const rows = lists.querySelectorAll<HTMLElement>('.gw-line');
			if (rows.length < 2) return S('fewer than two links');
			const before = names();
			const [a, b] = [rows[0].getBoundingClientRect(), rows[1].getBoundingClientRect()];
			const x = a.left + 120;
			const y = a.top + a.height / 2;
			const fire = (type: string, to: EventTarget, cy: number) => to.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX: x, clientY: cy, pointerId: 77 }));
			fire('pointerdown', rows[0].querySelector('.gw-lh')!, y);
			fire('pointermove', d, y + 10);
			await wait(60);
			fire('pointermove', d, y + (b.top - a.top) + 4);
			await wait(320);
			const mid = names();
			const hung = Math.abs(rows[0].getBoundingClientRect().top - (a.top + (b.top - a.top) + 4));
			fire('pointermove', d, y);
			await wait(120);
			fire('pointerup', d, y);
			await wait(300);
			if (mid === before) return F('the other links stay where they are', 'frontend/myLinks.tsx place');
			if (hung > 3) return F(`the link hangs ${Math.round(hung)} px away from the mouse`, 'frontend/myLinks.tsx hang');
			return names() === before ? P('they step aside, and back') : F('put back in its place the order is another one', 'frontend/myLinks.tsx');
		} finally {
			(globalThis as any).__gpeSettings?.close?.();
		}
	},
});
