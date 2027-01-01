import { soundMatches } from '../../matchStore';
import { pushFailed } from '../../playtime';
import { fitPage } from '../../pictures';
import { asJson } from '../../bridge';
import { candidateUrls, iconIsOfficial, markFiller, officialNews, sigOf, SLOTS, smallTwin, stillOurs, unmarkApplied, viaBackend } from '../../artwork';
import { artRules, freshMatches, type Held, heldIn, pickSgdb, planFor, sourcesFor } from '../../autoArt';
import { getLogoBox } from '../../logoPosition';
import { getCurrentAppid } from '../../pageWatcher';
import { getArtOnMatch, getOwnLogo } from '../../prefs';
import { copyProblem, planCopies } from '../../copyCheck';
import { picSources, artStamp } from '../../gamePic';
import { getLibraryDocument } from '../../dom';
import { squareLook, squareOf, squareTip } from '../last';
import { closeItchInstall, openItchInstall, openItchRemoval, pretendDownload } from '../../itchInstall';
import { CUT_OFF, keepRemoval, removal, removalsKept, removeInBackground, stopStart } from '../../importer';
import { closeSettingsWindow } from '../../settingsWindow';
import { solid } from '../../installTheme';
import { hidePeek, showPeek } from '../../artPeek';
import { dragStrip } from '../../dragStrip';
import { isShortcutApp } from '../../matchStore';
import { steamCanDraw } from '../../nativeAchievements';
import { coverWidth, fitCovers } from '../../studioWork';
import { setupReady } from '../../emulatorSetup';
import { searchText } from '../../settingsModel';
import { AREAS } from '../../settingsSchema';
import { roomFor } from '../../studioPool';
import { markMade } from '../../stylizer';
import { CHECKS, register } from '../runner';
import { F, P, S, type Out } from '../types';

/** Round 5: every piece of the redesign has a check that can fail. */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const settings = () => (globalThis as any).__gpeSettings as { open: (s: string) => void; close?: () => void } | undefined;

/** A window that is still closing from the check before would swallow the first open: wait until it is gone. */
async function fresh(): Promise<void> {
	settings()?.close?.();
	await until(() => !getLibraryDocument().querySelector('.gw'), 3000);
	await sleep(200);
}

async function until(test: () => boolean, ms = 2000): Promise<boolean> {
	for (let t = 0; t < ms; t += 100) {
		if (test()) return true;
		await sleep(100);
	}
	return test();
}

register({
	id: 'ach.native',
	group: 'achievements',
	title: "Steam's own achievements page and section take our lists",
	run: () => {
		const st = (globalThis as any).__gpeNativeAch?.status?.();
		if (!st) return F('the achievements hand-over is not loaded', 'frontend/nativeAchievements.ts');
		const data = { games: st.seeded.length, entries: st.schemaNames, page: st.broken, section: st.sectionBroken, misses: [st.misses, st.sectionMisses] };
		const why = st.broken || st.sectionBroken;
		if (why) return F(`${why}: our own copy of the page is used`, 'frontend/nativeAchievements.ts: Steam probably renamed or reshaped its "achievements" cache entries (compare schemaNames with the bundle)', data);
		return st.seeded.length ? P(`${st.seeded.length} games handed over this session, no failure`, data) : S('no non-Steam game with achievements was opened in this session');
	},
});

register({
	id: 'playtime.last',
	group: 'library',
	title: 'Last played is never older than the last start',
	run: () => {
		const late: string[] = [];
		let n = 0;
		for (const ov of (globalThis as any).appStore?.m_mapApps?.values?.() ?? []) {
			if (!ov?.BIsShortcut?.()) continue;
			n++;
			if ((ov.rt_last_time_played || 0) < (ov.rt_last_time_played_or_installed || 0) - 60) late.push(ov.display_name);
		}
		if (!n) return S('no non-Steam games');
		if (pushFailed()) return F(`Steam was not told the play times: ${pushFailed()}`, 'frontend/playtime.ts tell');
		return late.length ? F(`${late.length} games sort too low in "Last played"`, 'frontend/playtime.ts lastPlayed', { games: late.slice(0, 10) }) : P(`${n} games sort by their last start`);
	},
});

register({
	id: 'ui.rows',
	limitMs: 120_000,
	group: 'settings window',
	title: 'Every schema row has a place on its page and is drawn',
	run: async () => {
		const s = settings();
		if (!s?.open) return S('the settings window is not available');
		const doc = getLibraryDocument();
		await fresh();
		const missing: string[] = [];
		const dup: string[] = [];
		let n = 0;
		try {
			for (const a of AREAS) {
				for (const t of a.tabs) {
					const rows = t.cards.flatMap((c) => (c.rows ?? []).map((r) => ({ r, c })));
					if (!rows.length) continue;
					const seen = new Set<string>();
					for (const { r } of rows) {
						if (seen.has(r.id)) dup.push(`${a.id}.${t.id}.${r.id}`);
						seen.add(r.id);
					}
					s.open(`${a.id}.${t.id}`);
					const first = rows.find(({ r, c }) => r.t !== 'scopeonly' && !c.fold)?.r.id;
					// the page is there when ITS first row is (a row of the page before may still be on screen for a moment)
					await until(() => !!first && !!doc.querySelector(`[data-r="${CSS.escape(first)}"]`), 900);
					await sleep(150);
					if (!doc.querySelector('.gs-row[data-r]')) continue; // a hand-made page draws its own (ui.pages checks those)
					for (const { r, c } of rows) {
						if (r.t === 'scopeonly' || c.fold || r.hidden?.()) continue; // drawn only inside a folded "Advanced" / per kind / while another line has its place
						n++;
						if (!doc.querySelector(`[data-r="${CSS.escape(r.id)}"]`)) missing.push(`${a.id}.${t.id}.${r.id}`);
					}
				}
			}
		} finally {
			s.close?.();
		}
		if (dup.length) return F(`rows with the same id on one tab: ${dup.slice(0, 6).join(', ')}`, 'frontend/settingsSchema.tsx', { dup });
		return missing.length ? F(`${missing.length} of ${n} rows are not drawn: ${missing.slice(0, 8).join(', ')}`, 'frontend/settingsSchema.tsx, settingsKit.tsx', { missing }) : P(`${n} rows drawn`);
	},
});

register({
	id: 'ui.search',
	limitMs: 120_000,
	group: 'settings window',
	title: 'The search box finds every row by its own name',
	run: async () => {
		const s = settings();
		if (!s?.open) return S('the settings window is not available');
		const doc = getLibraryDocument();
		await fresh();
		s.open('layout.news');
		try {
			if (!(await until(() => !!doc.querySelector('.gw-find input')))) return F('the search box did not appear', 'frontend/settingsWindow.tsx');
			const input = doc.querySelector<HTMLInputElement>('.gw-find input')!;
			const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
			const type = (v: string) => {
				setter.call(input, v);
				input.dispatchEvent(new Event('input', { bubbles: true }));
			};
			const lost: string[] = [];
			let n = 0;
			for (const a of AREAS) {
				if (a.id === 'home') continue;
				for (const t of a.tabs)
					for (const c of t.cards)
						for (const r of c.rows ?? []) {
							if (!r.label || r.t === 'scopeonly') continue;
							// the data side first (cheap); the box itself for every fifth row, and always for the first of a tab
							if (!searchText(r, c).includes(r.label.toLowerCase())) lost.push(`${a.id}.${t.id}.${r.id}`);
							if (n++ % 5 === 0) {
								type(r.label.toLowerCase());
								const key = `${a.id}.${t.id}.${r.id}`;
								if (!(await until(() => !!doc.querySelector(`[data-hit="${CSS.escape(key)}"]`), 800))) lost.push(key);
							}
						}
			}
			type('');
			return lost.length ? F(`${lost.length} rows are not found by their own name: ${lost.slice(0, 6).join(', ')}`, 'frontend/settingsWindow.tsx (hits), settingsModel.ts (searchText)', { lost }) : P(`${n} rows searched by name`);
		} finally {
			s.close?.();
		}
	},
});

register({
	id: 'ui.pictures',
	limitMs: 120_000,
	group: 'settings window',
	title: 'Every tab with a live picture draws it (both halves, with the lit frame ready)',
	run: async () => {
		const s = settings();
		if (!s?.open) return S('the settings window is not available');
		const doc = getLibraryDocument();
		await fresh();
		const bad: string[] = [];
		let n = 0;
		try {
			for (const a of AREAS)
				for (const t of a.tabs) {
					if (!t.aside) continue;
					n++;
					s.open(`${a.id}.${t.id}`);
					await until(() => !!doc.querySelector('.gw-pva'), 1500);
					await sleep(150);
					const pva = doc.querySelector<HTMLElement>('.gw-pva');
					const r = pva?.getBoundingClientRect();
					if (!pva || !r || r.width < 100 || r.height < 60 || !pva.children.length) bad.push(`${a.id}.${t.id}`);
				}
		} finally {
			s.close?.();
		}
		return bad.length ? F(`no picture on: ${bad.join(', ')}`, 'frontend/pictures*.tsx, settingsSchema.tsx (aside)', { bad }) : P(`${n} pictures drawn`);
	},
});

register({
	id: 'ui.pagemenu.tabs',
	limitMs: 120_000,
	group: 'page menu',
	title: 'Every page menu tab opens and fills (on a game page)',
	run: async () => {
		const doc = getLibraryDocument();
		const burger = doc.querySelector<HTMLElement>('[data-gpe-burger], .gpe-burger');
		const menu = () => doc.querySelector('.gm');
		if (!burger && !menu()) return S('no game page is open');
		if (!menu()) {
			burger?.click();
			await until(() => !!menu(), 2500);
		}
		if (!menu()) return F('the menu did not open from its button', 'frontend/pageMenu.tsx, pageBurger.ts');
		const empty: string[] = [];
		const tabs = [...doc.querySelectorAll<HTMLElement>('.gm-tabs button')];
		for (const b of tabs) {
			b.click();
			await sleep(700);
			const cards = doc.querySelectorAll('.gm-c .gm-card, .gm-c .gm-arow, .gm-c .gpe-emu-card');
			const h = (doc.querySelector('.gm-c') as HTMLElement | null)?.getBoundingClientRect().height ?? 0;
			if (!cards.length || h < 80) empty.push(b.textContent?.trim() ?? '?');
		}
		tabs[0]?.click();
		return empty.length || tabs.length < 3 ? F(`tabs that stay empty: ${empty.join(', ') || 'too few tabs'}`, 'frontend/pageMenu.tsx') : P(`${tabs.length} tabs filled`);
	},
});

register({
	id: 'ui.install',
	group: 'install window',
	title: 'The install window opens in the skin’s own colours, with the launcher choice and no fixed colours of ours',
	run: async () => {
		const doc = getLibraryDocument();
		let ok = '';
		try {
			openItchInstall({ appid: 4090000001, game: 'gpe-diagnostic', title: 'Diagnostic game', store: 'gog', launcher: { name: 'GOG Galaxy', run: () => undefined } });
			if (!(await until(() => !!doc.querySelector('.gi'), 2000))) return F('the window did not open', 'frontend/itchInstall.tsx');
			const w = doc.querySelector<HTMLElement>('.gi')!;
			const host = w.closest<HTMLElement>('.gpe-signin-host');
			const bg = host?.style.getPropertyValue('--gi-bg') ?? '';
			if (!bg) return F('the skin’s background colour was not read', 'frontend/installTheme.ts');
			const painted = getComputedStyle(w).backgroundColor;
			const probe = doc.createElement('i');
			probe.style.backgroundColor = bg;
			doc.body.appendChild(probe);
			const want = getComputedStyle(probe).backgroundColor;
			probe.remove();
			if (painted !== want) return F(`the window is ${painted}, the skin's colour is ${want}`, 'frontend/installTheme.ts (INSTALL_CSS)');
			if (solid(painted) < 1) return F(`the window is see-through (${painted})`, 'frontend/installTheme.ts (surface)');
			if (!host?.style.getPropertyValue('--gi-fg')) return F('the skin’s text colour was not read', 'frontend/installTheme.ts');
			const radios = doc.querySelectorAll('.gi input[name="gpe-how"]');
			if (radios.length !== 2) return F(`the launcher choice shows ${radios.length} options, not 2`, 'frontend/itchInstall.tsx (How)');
			const main = [...doc.querySelectorAll('.gi .gi-b.pri')].map((b) => b.textContent);
			if (!main.some((t) => /Open GOG Galaxy/.test(t ?? ''))) return F(`with the launcher the main button says ${JSON.stringify(main)}`, 'frontend/itchInstall.tsx');
			if (doc.querySelector('.gi .gi-ck')) return F('shortcut boxes show although the launcher installs the game', 'frontend/itchInstall.tsx');
			const h = w.getBoundingClientRect().height;
			// centred: the title in the window's middle, the two buttons the same width with the same room on both sides
			const at = (q: string) => [...w.querySelectorAll<HTMLElement>(q)].map((e) => e.getBoundingClientRect());
			const box = w.getBoundingClientRect();
			const range = doc.createRange();
			range.selectNodeContents(w.querySelector('.gi-top h1')!);
			const head = range.getBoundingClientRect();
			const feet = at('.gi-ft .gi-b');
			const offHead = Math.abs(head.left + head.right - box.left - box.right) / 2;
			const offFeet = feet.length === 2 ? Math.max(Math.abs(feet[0].width - feet[1].width), Math.abs(feet[0].left - box.left - (box.right - feet[1].right))) : 99;
			if (offHead > 2 || offFeet > 2) return F(`not centred: the title is ${Math.round(offHead)} px off, the buttons ${Math.round(offFeet)} px`, 'frontend/installTheme.ts (.gi-top, .gi-ft)');
			if (h > doc.defaultView!.innerHeight) return F(`the window is ${Math.round(h)}px, taller than the screen`, 'frontend/installTheme.ts');
			ok = `opens in the skin’s ${want}, launcher choice, main button, ${Math.round(h)}px high`;
		} finally {
			closeItchInstall();
		}
		return !(await until(() => !doc.querySelector('.gi'), 1000)) ? F('the window stayed open after closing', 'frontend/itchInstall.tsx') : P(ok);
	},
});

register({
	id: 'install.settings',
	group: 'install window',
	title: 'The gear in the install window opens Install locations, and the install waits underneath',
	run: async () => {
		const doc = getLibraryDocument();
		if (doc.querySelector('.gi') || doc.querySelector('.gpe-sw')) return S('an install or settings window is open');
		try {
			openItchInstall({ appid: 4090000001, game: 'gpe-diagnostic', title: 'Diagnostic game', store: 'gog', launcher: { name: 'GOG Galaxy', run: () => undefined }, files: [{ id: '1', name: 'English', size: 1000, demo: false }] });
			if (!(await until(() => doc.querySelectorAll('.gi input[name="gpe-how"]').length === 2, 2000))) return F('the window did not open', 'frontend/itchInstall.tsx');
			doc.querySelectorAll<HTMLElement>('.gi input[name="gpe-how"]')[1].click();
			const gear = () => doc.querySelector<HTMLElement>('.gi .gi-h .gi-x');
			if (!(await until(() => !!gear(), 6000))) return F('without the launcher there is no choice of folder', 'frontend/itchInstall.tsx (loadPlaces)');
			gear()!.click();
			if (!(await until(() => !!doc.querySelector('.gpe-sw:not(.leaving) :is(.gwi .gw-item, .gwi-empty)'), 4000))) return F('the gear does not open Install locations', 'frontend/itchInstall.tsx (openSettingsOver), frontend/settingsWindow.tsx (resolve)');
			closeSettingsWindow();
			if (!(await until(() => !doc.querySelector('.gpe-sw'), 1500))) return F('the settings window stayed open', 'frontend/settingsWindow.tsx');
			if (!doc.querySelector('.gi')) return F('the install window was gone after closing Settings', 'frontend/itchInstall.tsx');
			const on = doc.querySelectorAll<HTMLInputElement>('.gi input[name="gpe-how"]')[1]?.checked;
			return on && gear() ? P('the gear opens Install locations; the install is still there with its choices') : F('the install forgot what was chosen', 'frontend/itchInstall.tsx');
		} finally {
			closeSettingsWindow();
			closeItchInstall();
			await until(() => !doc.querySelector('.gi'), 1000);
		}
	},
});

register({
	id: 'install.progress',
	group: 'install window',
	title: 'While a game downloads, its install window shows how far it is',
	run: async () => {
		const doc = getLibraryDocument();
		if (doc.querySelector('.gi')) return S('an install window is open');
		const id = 4090000001;
		try {
			openItchInstall({ appid: id, game: 'gpe-diagnostic', title: 'Diagnostic game', store: 'gog', launcher: { name: 'GOG Galaxy', run: () => undefined } });
			const share = () => {
				const bar = doc.querySelector('.gi .gi-job .gi-bar')?.getBoundingClientRect();
				const fill = doc.querySelector('.gi .gi-job .gi-bar > i')?.getBoundingClientRect();
				return bar?.width ? Math.round(((fill?.width ?? 0) / bar.width) * 100) : -1;
			};
			// a poll of the real downloads may take the pretended one away: put it back while waiting
			const ok = await until(() => (share() < 0 && pretendDownload(id, { state: 'downloading', done: 430, total: 1000 }), Math.abs(share() - 43) <= 1), 3000);
			const text = doc.querySelector('.gi .gi-job')?.textContent ?? '';
			if (!ok) return F(`43% is drawn as ${share()}%`, 'frontend/itchInstall.tsx (.gi-job)', { text });
			if (!/43%/.test(text)) return F('the bar has no figure next to it', 'frontend/itchInstall.tsx (downloadText)', { text });
			// paused: Resume and Cancel, with room below them
			const feet = () => [...doc.querySelectorAll<HTMLElement>('.gi .gi-ft button')];
			const paused = await until(() => (pretendDownload(id, { state: 'paused', done: 430, total: 1000 }), feet().some((b) => /^resume$/i.test(b.textContent?.trim() ?? ''))), 3000);
			if (!paused) return F('a paused download offers no Resume', 'frontend/itchInstall.tsx (job.state paused)');
			const room = Math.round(doc.querySelector('.gi')!.getBoundingClientRect().bottom - feet()[0].getBoundingClientRect().bottom);
			if (room < 14) return F(`the buttons sit ${room} px above the edge of the window`, 'frontend/installTheme.ts (.gi-ft.in)', { room });
			return P(`43% drawn as 43%; paused: Resume and Cancel, ${room} px of room below`);
		} finally {
			pretendDownload(id);
			closeItchInstall();
			await until(() => !doc.querySelector('.gi'), 1000);
		}
	},
});

register({
	id: 'uninstall.background',
	group: 'install window',
	title: 'Uninstall closes its window at once; uninstalls run one after another in the background',
	run: async () => {
		const doc = getLibraryDocument();
		if (doc.querySelector('.gi')) return S('an install window is open');
		const where = 'frontend/importer.ts removeInBackground';
		const [a, b] = [4090000011, 4090000012];
		const log: string[] = [];
		let finish: () => void = () => undefined;
		const held = new Promise<void>((r) => (finish = r));
		let second: Promise<void> | undefined;
		try {
			const run = () => removeInBackground(a, 'Diagnostic game', async () => (log.push('a starts'), await held, log.push('a ends'), undefined));
			openItchRemoval({ appid: a, title: 'Diagnostic game', folder: 'D:\\Diagnostic', run });
			const press = () => [...doc.querySelectorAll<HTMLElement>('.gi .gi-ft button')].find((x) => /^uninstall$/i.test(x.textContent?.trim() ?? ''));
			if (!(await until(() => !!press(), 2000))) return F('the uninstall window has no Uninstall button', 'frontend/itchInstall.tsx Remove');
			press()!.click();
			second = removeInBackground(b, 'Diagnostic game 2', async () => (log.push('b'), undefined));
			// an uninstall already waiting from the user would come first: then "a" has not started, which is right
			if (!(await until(() => !doc.querySelector('.gi'), 1500))) return F('the window stays open while the game is being uninstalled', 'frontend/itchInstall.tsx Remove');
			if (!(await until(() => log.includes('a starts'), 3000))) return S('another uninstall is going on');
			if (log.includes('b')) return F('two uninstalls run at once: they share one answer file', where, { log });
			finish();
			await second;
			if (log.join() !== 'a starts,a ends,b') return F(`wrong order: ${log.join(', ')}`, where, { log });
			return P('closed at once; the second one waited for the first');
		} finally {
			finish();
			closeItchInstall();
			await second;
		}
	},
});

register({
	id: 'uninstall.survives',
	group: 'install window',
	title: 'An uninstall is finished after a reload of Steam, and its game cannot be started meanwhile',
	run: async () => {
		const id = 4090000013;
		const game = ((BigInt(id) << 32n) | 0x2000000n).toString();
		let go: () => void = () => undefined;
		const held = new Promise<void>((r) => (go = r));
		if (Object.keys(removalsKept()).length) return S('an uninstall is going on');
		const stopped: number[] = [];
		const stop = (a: number): void => void stopped.push(a);
		try {
			keepRemoval(id, { kind: 'itch', folder: 'D:\\Diagnostic', started: 1 });
			if (removalsKept()[id]?.started !== 1) return F('an uninstall is not written down: a reload of Steam leaves the game half uninstalled', 'frontend/importer.ts keepRemoval');
			const run = removeInBackground(id, 'Diagnostic game', async () => (await held, undefined));
			const during = stopStart(7, game, 'LaunchApp', stop);
			go();
			await run;
			const after = stopStart(8, game, 'LaunchApp', stop);
			if (!during || after || stopped.join() !== '7') return F(during ? 'a game still cannot be started after its uninstall ended' : 'a game can be started while it is being uninstalled', 'frontend/importer.ts stopStart', { stopped });
			if (removalsKept()[id]) return F('a finished uninstall would be done again at the next start', 'frontend/importer.ts removeInBackground');
			// going on after a reload: nothing runs and no answer was left, so the files have to say how it went
			await backend.itch_uninstall_state(); // an answer another check left behind is read away first
			const cut = await removal(undefined, 0.1, 1);
			if (cut !== CUT_OFF) return F(`an uninstall cannot be picked up after a reload: ${cut ?? 'taken for done'}`, 'frontend/importer.ts removal; backend/itch.lua uninstall_state', { cut });
			return P('written down until it is done and picked up again; a start meanwhile is stopped');
		} finally {
			go();
			keepRemoval(id);
		}
	},
});

register({
	id: 'install.shortcut',
	group: 'install window',
	title: 'The shortcut function makes a real shortcut to a throwaway file, reads it back and cleans up',
	run: async () => {
		const r = asJson<any>(await backend.shortcut_selftest());
		if (!r.ok) return F(`shortcut test failed: ${JSON.stringify(r)}`, 'backend/rpc_functions.lua (make_shortcuts)', r);
		return P('made, read back (target equals the file) and deleted');
	},
});

register({
	id: 'ui.fold',
	group: 'settings window',
	title: 'A module slides open instead of jumping',
	run: async () => {
		const s = settings();
		if (!s?.open) return S('the settings window is not available');
		const doc = getLibraryDocument();
		if (doc.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches) return S('Windows is set to show no animations');
		await fresh();
		s.open('home.home');
		try {
			if (!(await until(() => !!doc.querySelector('.gwm-tg')))) return F('the module list did not appear', 'frontend/modulesCard.tsx');
			await sleep(400);
			const row = doc.querySelector<HTMLElement>('.gwm-m')!;
			const h = () => Math.round(row.getBoundingClientRect().height);
			const heights = [h()];
			row.querySelector<HTMLElement>('.gwm-tg')!.click();
			for (let i = 0; i < 14; i++) {
				await sleep(40);
				heights.push(h());
			}
			const [from, to] = [heights[0], heights[heights.length - 1]];
			if (to <= from + 20) return F('the module did not open', 'frontend/modulesCard.tsx', { heights });
			return heights.some((x) => x > from + 4 && x < to - 4) ? P(`${from} to ${to} px in steps`, { heights }) : F('it jumped open', 'frontend/ui.tsx (Fold), frontend/dom.ts (.gpe-collapse)', { heights });
		} finally {
			s.close?.();
		}
	},
});

/** Break: `pushup`. */
register({
	id: 'ui.line.open',
	group: 'settings window',
	title: 'Opening a line of the Game Page settings holds the list and the window still',
	limitMs: 25_000,
	run: async () => {
		const s = settings();
		if (!s?.open) return S('the settings window is not available');
		const doc = getLibraryDocument();
		await fresh();
		s.open('layout.game');
		try {
			if (!(await until(() => doc.querySelectorAll('.gw-pvl .gw-arr').length > 3))) return F('the Game Page settings did not appear', 'frontend/settingsWindow.tsx');
			await sleep(500);
			const list = doc.querySelector<HTMLElement>('.gw-pvl')!;
			const all: HTMLElement[] = [];
			for (let e: HTMLElement | null = list; e; e = e.parentElement) all.push(e);
			const was = all.map((e) => e.scrollTop);
			// in a narrow window the page is one column and scrolls as a whole: that is the list then
			const scroller = doc.defaultView!.getComputedStyle(list).overflowY === 'visible' ? list.closest('.gw-body') : list;
			const room = list.clientHeight - list.scrollHeight; // below 0: the list is longer than the window even with every line shut
			const moved: string[] = [];
			const lines = [...list.querySelectorAll<HTMLElement>('.gw-arr')];
			let fits = 0;
			for (const b of lines) {
				b.click();
				await sleep(720);
				if (list.scrollHeight <= list.clientHeight + 1) fits++;
				all.forEach((e, i) => {
					const by = Math.round(e.scrollTop - was[i]);
					if (Math.abs(by) > 1) moved.push(`${b.getAttribute('aria-label')}: ${e === scroller ? 'the list' : e.className.split(' ')[0] || e.tagName} by ${by} px`);
					e.scrollTop = was[i];
				});
			}
			const high = doc.defaultView!.innerHeight;
			const data = { window: high, list: list.clientHeight, lines: lines.length, fit_when_open: fits, moved };
			const outer = moved.filter((m) => !m.includes(': the list'));
			if (outer.length) return F(outer.slice(0, 3).join('; '), 'frontend/motion.tsx reveal', data);
			// in a low window the list has to move to show what was opened
			if (moved.length && high >= 1000 && room >= 0) return F(moved.slice(0, 3).join('; '), 'frontend/settingsSchema.tsx: too much on the page; motion.tsx reveal', data);
			return P(`${lines.length} lines opened, ${moved.length ? `${moved.length} moved the list of a low window` : 'nothing moved'}`, data);
		} finally {
			s.close?.();
		}
	},
});

/** Break: `pagefull`. */
register({
	id: 'ui.page.fits',
	group: 'settings window',
	title: 'The small page in the Game Page settings has room for every box and for the highest header',
	run: async () => {
		const s = settings();
		if (!s?.open) return S('the settings window is not available');
		const doc = getLibraryDocument();
		await fresh();
		s.open('layout.game');
		try {
			if (!(await until(() => !!doc.querySelector('.gwv-page .gwv-sec')))) return F('the picture did not appear', 'frontend/pictures.tsx');
			await sleep(600);
			const sheet = doc.querySelector<HTMLElement>('.gwv-page')!;
			const hero = sheet.querySelector<HTMLElement>('.gwv-hero')!;
			const page = sheet.getBoundingClientRect();
			const high = doc.defaultView!.innerHeight;
			// the header at both ends of its slider, then every box on: only the picture is changed, no setting (the achievements stand on one side)
			const was = hero.offsetHeight;
			const still = (): number => (fitPage(sheet), parseFloat(hero.style.height));
			hero.style.transition = 'none';
			for (const e of sheet.querySelectorAll<HTMLElement>('.gwv-part')) e.style.transition = 'none';
			const at = hero.dataset.step!;
			hero.dataset.step = '0';
			const low = still();
			hero.dataset.step = at;
			sheet.querySelectorAll('.gwv-part.off').forEach((e) => !e.querySelector('[data-k=ach]') && e.classList.remove('off'));
			if (Math.abs(still() - was) > 1) return F(`the header goes from ${was} to ${still()} px when boxes are switched on`, 'frontend/pictures.tsx fitPage');
			hero.dataset.step = '1';
			const top = still();
			if (high >= 960 && top - low < 60) return F(`the height slider moves the header by ${top - low} px only`, 'frontend/pictures.tsx fitPage');
			const kind = getComputedStyle(sheet.querySelector('.gwv-kind')!);
			if (!sheet.matches(':hover') && !sheet.contains(doc.activeElement) && kind.pointerEvents !== 'none') return F('Steam | Non-Steam lies over the header without the mouse there', 'extra.css .gwv-kind');
			const cut = [...doc.querySelectorAll<HTMLElement>('.gwv-page .gwv-sec')].filter((e) => !e.closest('.gwv-part.off') && e.getBoundingClientRect().bottom > page.bottom + 1).map((e) => `${e.dataset.k} ${Math.round(e.getBoundingClientRect().bottom - page.bottom)} px`);
			const data = { page: Math.round(page.height), window: high, header: [low, top], shrunk: sheet.querySelector<HTMLElement>('.gwv-cols')!.style.transform, cut };
			if (!cut.length) return P(`all in ${data.page} px, header ${low} to ${top} px`, data);
			return high < 960 ? S(`a low window (${high} px): ${cut.join(', ')} under the edge`) : F(`under the lower edge: ${cut.join(', ')}`, 'frontend/pictures.tsx PageAside, extra.css .gwv-page', data);
		} finally {
			s.close?.();
		}
	},
});

register({
	id: 'ui.preview.still',
	group: 'settings window',
	title: 'The picture beside the settings stays while they scroll',
	run: async () => {
		const s = settings();
		if (!s?.open) return S('the settings window is not available');
		const doc = getLibraryDocument();
		await fresh();
		(s.open as (spec: string, target: string) => void)('layout.playbar', 'pb-playtime'); // the long list, so the column has something to scroll
		try {
			if (!(await until(() => !!doc.querySelector('.gw-pvl') && !!doc.querySelector('.gw-pva > *')))) return F('the Play bar page did not appear', 'frontend/settingsWindow.tsx');
			const view = doc.defaultView!;
			if (view.innerWidth <= 1180) return S('the window is too narrow for two columns');
			const body = doc.querySelector<HTMLElement>('.gw-body')!;
			body.style.maxHeight = '380px';
			await sleep(200);
			const left = doc.querySelector<HTMLElement>('.gw-pvl')!;
			const top = () => Math.round(doc.querySelector('.gw-pva > *')!.getBoundingClientRect().top);
			const before = top();
			left.scrollTop = 9999;
			body.scrollTop = 9999;
			await sleep(150);
			if (left.scrollTop < 20) return F('the settings column does not scroll by itself', 'Docs/tools/settings-window/source-v6.css (.gw-pvl)');
			return top() === before ? P(`scrolled ${Math.round(left.scrollTop)} px, the picture did not move`) : F(`the picture moved ${before - top()} px`, 'Docs/tools/settings-window/source-v6.css (.gw-body:has(.gw-pv))');
		} finally {
			s.close?.();
		}
	},
});

register({
	id: 'ui.focus',
	group: 'settings window',
	title: 'A key after a mouse click draws no focus ring, Tab does',
	run: () => {
		const doc = getLibraryDocument();
		const root = doc.documentElement;
		if (!doc.getElementById('gpe-focus-css')) return F('the focus style is missing', 'frontend/focusRing.ts');
		const had = root.hasAttribute('data-gpe-mouse');
		const view = doc.defaultView as unknown as typeof globalThis;
		const key = (k: string) => root.dispatchEvent(new view.KeyboardEvent('keydown', { key: k, bubbles: true }));
		try {
			root.dispatchEvent(new view.PointerEvent('pointerdown', { bubbles: true }));
			if (!root.hasAttribute('data-gpe-mouse')) return F('a click is not noticed', 'frontend/focusRing.ts');
			key('Shift');
			if (!root.hasAttribute('data-gpe-mouse')) return F('Shift brings the ring back', 'frontend/focusRing.ts');
			key('Tab');
			return root.hasAttribute('data-gpe-mouse') ? F('Tab does not bring the ring back', 'frontend/focusRing.ts') : P('the ring follows the keyboard only');
		} finally {
			root.toggleAttribute('data-gpe-mouse', had);
		}
	},
});

register({
	id: 'ui.install.marks',
	group: 'settings window',
	title: 'The install window draws its own picture frame and marks, whatever the skin',
	run: async () => {
		const doc = getLibraryDocument();
		if (doc.querySelector('.gi')) return S('an install window is open');
		try {
			openItchInstall({ appid: 4090000001, game: 'gpe-diagnostic', title: 'Diagnostic game', store: 'gog', launcher: { name: 'GOG Galaxy', run: () => undefined } });
			if (!(await until(() => !!doc.querySelector('.gi input:checked')))) return F('the window did not open', 'frontend/itchInstall.tsx');
			await sleep(250);
			const on = doc.querySelector<HTMLElement>('.gi input:checked')!;
			const off = doc.querySelector<HTMLElement>('.gi input:not(:checked)')!;
			const [a, b] = [getComputedStyle(on), getComputedStyle(off)];
			const data = { on: [a.width, a.backgroundColor], off: [b.width, b.backgroundColor] };
			if (parseFloat(a.width) < 16 || parseFloat(b.width) < 16) return F('a skin shrinks the marks', 'frontend/installTheme.ts (.gi-m)', data);
			if (a.backgroundColor === b.backgroundColor) return F('a chosen mark looks like one that is not', 'frontend/installTheme.ts (.gi-m:checked)', data);
			return doc.querySelector('.gi .gi-art') ? P('marks and picture frame are drawn', data) : F('the picture frame is missing', 'frontend/itchInstall.tsx (Head)');
		} finally {
			closeItchInstall();
		}
	},
});

register({
	id: 'art.peek',
	group: 'artwork',
	title: 'The large artwork preview is centred and uses the room',
	run: async () => {
		const doc = getLibraryDocument();
		const view = doc.defaultView!;
		const anchor = doc.body.appendChild(doc.createElement('i'));
		const area = new DOMRect(view.innerWidth * 0.2, 40, view.innerWidth * 0.8, view.innerHeight * 0.5);
		try {
			showPeek(anchor, { title: 'Diagnostic', fit: { ratio: 3.1, maxW: 1200 }, pad: 12, area: () => area, cards: [{ label: 'Official', kind: 'official', url: null, empty: 'Nothing' }] }, doc);
			if (!(await until(() => !!doc.querySelector('.gpe-peek')))) return F('no preview appeared', 'frontend/artPeek.ts');
			await sleep(250);
			const r = doc.querySelector('.gpe-peek')!.getBoundingClientRect();
			const room = Math.min(1200, area.width - 24, (area.height - 100) * 3.1);
			const off = Math.round(Math.abs(r.left + r.width / 2 - (area.left + area.width / 2)));
			if (off > 12) return F(`the preview is ${off} px off the middle`, 'frontend/artPeek.ts');
			// a picture taller than its frame must shrink into it, not be cut off
			hidePeek(anchor);
			await sleep(300);
			const tall = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="900"><rect width="400" height="900" fill="red"/></svg>')}`;
			const two = (['current', 'official'] as const).map((kind) => ({ label: kind, kind, url: tall }));
			showPeek(anchor, { title: 'Diagnostic', fit: { ratio: 1.78, maxW: 1200 }, pad: 12, area: () => area, cards: two }, doc);
			if (!(await until(() => [...doc.querySelectorAll<HTMLImageElement>('.gpe-peek img')].filter((i) => i.naturalWidth > 0).length === 2))) return F('the two pictures did not load', 'frontend/artPeek.ts');
			await sleep(350);
			for (const i of doc.querySelectorAll<HTMLElement>('.gpe-peek img')) if (i.offsetHeight > i.parentElement!.clientHeight + 1) return F(`a picture is ${i.offsetHeight} px tall in a ${i.parentElement!.clientHeight} px frame: it is cut off`, 'frontend/dom.ts (.gpe-peek-frame img)');
			return r.width >= room * 0.7 ? P(`${Math.round(r.width)} px wide, centred`) : F(`only ${Math.round(r.width)} of about ${Math.round(room)} px used`, 'frontend/artPeek.ts');
		} finally {
			hidePeek(anchor);
			anchor.remove();
		}
	},
});

register({
	id: 'stylizer.pool',
	group: 'stylizer',
	title: 'Many pictures in the Stylizer lists turn into one row',
	run: () => {
		const n = roomFor(600, 500);
		const small = roomFor(600, 90);
		if (!(n >= 1) || !Number.isFinite(n)) return F(`no room is counted in a 600 x 500 list (${n})`, 'frontend/studioPool.tsx (roomFor)');
		return small < n ? P(`${n} tiles fit in a tall list, ${small} in a flat one`) : F('the height of the list is not used', 'frontend/studioPool.tsx (roomFor)', { n, small });
	},
});

register({
	id: 'stylizer.sizes',
	group: 'stylizer',
	title: 'Stylizer cover sizes S, M and L grow in that order for any cover count',
	run: () => {
		const bad: string[] = [];
		for (const n of [6, 9, 12, 24, 36, 48, 72]) {
			const fit = fitCovers(n, 820, 820);
			const mw = fit ? fit.w : 136;
			const s = coverWidth('S', 136, mw, false);
			const l = coverWidth('L', 136, mw, false);
			if (!(s < mw && mw < l)) bad.push(`${n} covers: S ${s}, M ${mw}, L ${l}`);
		}
		return bad.length ? F(`sizes out of order: ${bad.join('; ')}`, 'frontend/studioWork.tsx (coverWidth)') : P('S < M < L for 6 to 72 covers');
	},
});

register({
	id: 'stylizer.made',
	group: 'stylizer',
	title: 'A made cover carries its note and is still a picture',
	run: async () => {
		const tiny = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
		const made = markMade(tiny);
		if (!atob(made).includes('gpe-stylized')) return F('the note is missing, a made cover could be kept as the original', 'frontend/stylizer.ts (markMade), backend/vhs.lua (M.stash)');
		if (markMade(made) !== made) return F('the note is added twice', 'frontend/stylizer.ts (markMade)');
		const img = new Image();
		const ok = await new Promise<boolean>((r) => {
			img.onload = () => r(img.naturalWidth === 1);
			img.onerror = () => r(false);
			img.src = 'data:image/png;base64,' + made;
		});
		return ok ? P('note added, the picture still loads') : F('the picture no longer loads', 'frontend/stylizer.ts (markMade)');
	},
});

register({
	id: 'emu.ready',
	group: 'emulator',
	title: 'Set up offers nothing before every answer is in',
	run: () => {
		const all = { plans: {}, needsStatus: true, status: {}, needsStats: true, statsAnswered: true };
		if (!setupReady(all)) return F('with every answer in, it still waits', 'frontend/emulatorSetup.tsx (setupReady)');
		if (!setupReady({ ...all, needsStats: false, statsAnswered: false })) return F('it waits for stats it does not need', 'frontend/emulatorSetup.tsx (setupReady)');
		const early = [
			['the profile plan', { plans: null }],
			['the save status', { status: null }],
			['the stats answer', { statsAnswered: false }],
		].filter(([, miss]) => setupReady({ ...all, ...(miss as object) }));
		return early.length ? F(`steps show before ${early.map((x) => x[0]).join(', ')}`, 'frontend/emulatorSetup.tsx (setupReady)') : P('waits for the plan, the save status and the stats');
	},
});

register({
	id: 'ui.strip',
	group: 'settings window',
	title: 'A row of pictures can be dragged, and a drag is not a click',
	run: async () => {
		const doc = getLibraryDocument();
		const view = doc.defaultView as any;
		const row = doc.body.appendChild(doc.createElement('div'));
		row.style.cssText = 'position:fixed;left:0;top:0;width:200px;height:20px;overflow:hidden;opacity:0;pointer-events:none;z-index:-1';
		const inner = row.appendChild(doc.createElement('button'));
		inner.style.cssText = 'display:block;width:2000px;height:20px';
		let clicks = 0;
		inner.addEventListener('click', () => clicks++);
		const off = dragStrip(row);
		const send = (t: string, x: number, buttons: number) => inner.dispatchEvent(new view.PointerEvent(t, { bubbles: true, pointerId: 77, pointerType: 'mouse', button: 0, buttons, clientX: x }));
		try {
			send('pointerdown', 150, 1);
			send('pointermove', 100, 1);
			send('pointermove', 50, 1);
			const at = row.scrollLeft;
			send('pointerup', 50, 0);
			inner.click();
			await sleep(30);
			if (Math.abs(at - 100) > 2) return F(`dragging 100 px moved the row ${Math.round(at)} px`, 'frontend/dragStrip.ts');
			if (clicks) return F('letting go after a drag also clicks', 'frontend/dragStrip.ts');
			send('pointerdown', 50, 1);
			send('pointerup', 50, 0);
			inner.click();
			return clicks === 1 ? P('drags, and a plain click still works') : F('a plain click does nothing', 'frontend/dragStrip.ts');
		} finally {
			off();
			row.remove();
		}
	},
});

register({
	id: 'sgdb.slot',
	group: 'artwork',
	title: 'SteamGridDB opens on the kind of picture that was asked for',
	run: async () => {
		const api = (globalThis as any).__gpeSgdb as { open: (o: object) => void; close: () => void } | undefined;
		const doc = getLibraryDocument();
		if (doc.querySelector('.gst-tabs')) return S('the SteamGridDB window is open: close it and run this again');
		if (!api) return F('the SteamGridDB window is not available', 'frontend/sgdbBrowser.tsx');
		const bad: string[] = [];
		for (const [slot, name] of [['hero', 'Hero'], ['logo', 'Logo'], ['wide', 'Wide']]) {
			api.open({ appid: 0, real: 0, name: '', native: false, slot, mode: 'browse' });
			const tab = () => doc.querySelector('.gst-tabs [role=tab][aria-selected=true]')?.textContent?.trim();
			await until(() => !!tab());
			if (tab() !== name) bad.push(`${name} opened ${tab() ?? 'nothing'}`);
			api.close();
			await until(() => !doc.querySelector('.gst-tabs'));
		}
		return bad.length ? F(bad.join('; '), 'frontend/studioState.tsx (slot)') : P('Hero, Logo and Wide each open on their own tab');
	},
});

register({
	id: 'diag.ids',
	group: 'diagnostics',
	title: 'Every check has a name of its own',
	run: () => {
		const seen = new Set<string>();
		const twice = CHECKS.map((c) => c.id).filter((id) => seen.size === seen.add(id).size);
		return twice.length ? F(`used twice, so one hides the other: ${twice.join(', ')}`, 'frontend/diag/checks') : P(`${seen.size} checks`);
	},
});

register({
	id: 'diag.squares',
	group: 'diagnostics',
	title: 'The squares beside Developer say what each check found',
	run: async () => {
		const s = settings();
		if (!s?.open) return F('the settings window is not available', 'frontend/settingsWindow.tsx');
		await fresh();
		try {
			s.open('dev');
			const doc = getLibraryDocument();
			const find = (): HTMLElement | null => doc.querySelector('.gwv-dgg i:not([class=""])');
			if (!(await until(() => !!doc.querySelector('.gwv-dgg i')))) return F('the squares are not there', 'frontend/pictures4.tsx DiagAside');
			if (!find()) return S('no run is kept yet, so every square is empty');
			const el = find()!;
			const want = el.getAttribute('title') ?? el.getAttribute('data-gpe-tip') ?? '';
			if (!want) return F('a square has no text', 'frontend/pictures4.tsx DiagAside');
			el.dispatchEvent(new (doc.defaultView as any).MouseEvent('mouseover', { bubbles: true }));
			const seen = await until(() => [...doc.querySelectorAll<HTMLElement>('.gpe-tip')].some((t) => t.style.display !== 'none' && t.textContent === want));
			el.dispatchEvent(new (doc.defaultView as any).MouseEvent('mouseout', { bubbles: true }));
			if (!seen) return F('pointing at a square shows nothing', 'frontend/tooltip.ts');
			const made = (status: Out['status']): Out => ({ id: 'x', group: 'x', title: 'A made-up check', status, detail: 'what was seen', ms: 0 });
			const tips = (['W', 'F'] as const).map((k) => squareTip(squareOf(made(k))) ?? '');
			if (tips.some((x) => !x.includes('A made-up check') || !x.includes('what was seen'))) return F('a square does not say what it stands for', 'frontend/diag/last.ts squareTip');
			if (new Set((['P', 'W', 'F', 'S'] as const).map((k) => squareLook(squareOf(made(k))))).size !== 4) return F('two results look the same', 'frontend/diag/last.ts squareLook');
			return P(want.split('\n')[0]);
		} finally {
			s.close?.();
		}
	},
});

register({
	id: 'sgdb.fit',
	group: 'artwork',
	title: 'The small pictures in the SteamGridDB window show the whole picture',
	run: async () => {
		const doc = getLibraryDocument();
		const box = doc.body.appendChild(doc.createElement('div'));
		box.className = 'gpe-sgdb-fimg';
		box.style.cssText = 'position:fixed;left:-999px;top:0;width:120px;height:68px';
		const img = box.appendChild(doc.createElement('img'));
		img.src = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="red"/></svg>')}`;
		try {
			await until(() => img.naturalWidth > 0);
			const fit = doc.defaultView!.getComputedStyle(img).objectFit;
			return img.offsetHeight > 70 || fit !== 'contain' ? F(`a picture is ${img.offsetHeight} px tall (${fit}) in a 68 px box: it is cut off`, 'frontend/dom.ts (.gpe-sgdb-fimg img)') : P('a square logo fits a wide box');
		} finally {
			box.remove();
		}
	},
});

register({
	id: 'plugin.single',
	group: 'environment',
	title: 'Only one copy of the plugin is installed',
	run: async () => {
		// the plan itself: the newest copy is kept under the real name, and one copy alone is never touched
		const dir = 'c:/steam/millennium/plugins/';
		const main = { path: `${dir}dev.hudock.gamepageenhancer.star`, version: '0.4.0' };
		const old = { path: `${dir}dev.hudock.gamepageenhancer-0.3.9.star`, version: '0.3.9' };
		const fresh = { path: `${dir}dev.hudock.gamepageenhancer-0.4.10.star`, version: '0.4.10' };
		if (planCopies([main]) || planCopies([old])?.away.length !== 0) return F('a single copy would be moved away', 'frontend/copyCheck.ts (planCopies)');
		if (planCopies([old, main])?.keep !== main || planCopies([fresh, main])?.keep !== fresh) return F('the wrong copy would be kept', 'frontend/copyCheck.ts (planCopies)');
		if (typeof (SteamClient as any).System.MoveFile !== 'function') return F("Steam's MoveFile is missing: a double install cannot repair itself", 'frontend/copyCheck.ts');
		const why = await copyProblem();
		return why ? F(`the plugin is installed twice: ${why}. Do not restart Steam before one is gone`, 'frontend/copyCheck.ts') : P('one plugin file');
	},
});

register({
	id: 'shortcut.names',
	group: 'environment',
	title: 'Non-Steam games keep their names, however the shortcuts file spells them',
	run: async () => {
		const r = asJson<{ ok: boolean; names?: string }>(await backend.shortcut_names_test());
		return r.names === 'Test,Test,Test' ? P('3 spellings read') : F(`names read: ${r.names}`, 'backend/vdf.lua (canonical)');
	},
});

register({
	id: 'art.fresh',
	group: 'artwork',
	title: 'A changed picture is shown right away in the page menu',
	run: async () => {
		const s = getLibraryDocument().querySelector('.gm-cover img') as HTMLImageElement | null;
		const urls = picSources(1, 0, 'cover');
		if (!urls[0].includes(`?v=${artStamp(1)}`)) return F('own pictures keep one address, so an old one stays on screen', 'frontend/gamePic.tsx (artStamp)');
		return P(s ? 'the open menu follows changes too' : 'addresses follow changes');
	},
});

register({
	id: 'art.icon.official',
	group: 'artwork',
	title: 'A game\u2019s own icon is never shown as the official one',
	run: async () => {
		const test = 1; // no such shortcut
		try {
			markFiller(test, 'icon', 'ico');
			return iconIsOfficial(test, 620) ? F('an icon that is not from Steam counts as official', 'frontend/artwork.ts (iconIsOfficial)') : P('told apart');
		} finally {
			unmarkApplied(test, 'icon');
		}
	},
});

register({
	id: 'art.match',
	group: 'artwork',
	title: 'Automatic artwork only replaces what is switched on',
	run: () => {
		const bad: string[] = [];
		const same = (what: string, got: unknown, want: unknown): void => void (String(got) !== String(want) && bad.push(`${what}: ${String(got)}, not ${String(want)}`));
		const rec = (real: number) => ({ real, ext: 'jpg', sig: '8:x' }); // 8 letters of base64: 4 to 6 bytes
		same('an empty place', heldIn('hero', 620, undefined, undefined, undefined, undefined, undefined), 'empty');
		same('the user’s own picture', heldIn('hero', 620, 'a.png', 5, undefined, undefined, undefined), 'custom');
		same('our official picture', heldIn('hero', 620, 'a.jpg', 5, rec(620), undefined, undefined), 'official');
		same('the user’s picture over our official one', heldIn('hero', 620, 'a.jpg', 900, rec(620), undefined, undefined), 'custom');
		same('a wrong match corrected', heldIn('hero', 620, 'a.jpg', 5, rec(400), undefined, undefined), 'wrong');
		same('our SteamGridDB picture', heldIn('hero', 620, 'a.png', 9, undefined, { real: 620, size: 9, ext: 'png' }, undefined), 'sgdb');
		same('a stylized cover', heldIn('capsule', 620, 'a.png', 9, undefined, undefined, true), 'stylized');
		same('an icon of the user’s', heldIn('icon', 620, undefined, undefined, undefined, undefined, undefined), 'custom');
		const off = { sgdb: false, official: false, custom: false, stylized: false };
		const kinds: Held[] = ['empty', 'wrong', 'official', 'sgdb', 'custom', 'stylized', 'unsure'];
		const open = (r: Partial<typeof off>) => kinds.filter((k) => planFor(k, { ...off, ...r })).join('+');
		same('all switches off', open({}), 'empty+wrong');
		same('Replace official', open({ official: true }), 'empty+wrong+official');
		same('Replace custom', open({ custom: true, sgdb: true }), 'empty+wrong+custom');
		same('Replace stylized', open({ stylized: true }), 'empty+wrong+stylized');
		same('Steam first', sourcesFor(off).join(), 'steam,sgdb');
		same('SteamGridDB first', sourcesFor({ ...off, sgdb: true }).join(), 'sgdb,steam');
		same('Steam only', sourcesFor({ ...off, alone: true }).join(), 'steam');
		same('SteamGridDB only', sourcesFor({ ...off, sgdb: true, alone: true }).join(), 'sgdb');
		const pic = (id: number, o: object) => ({ id, style: 'alternate', nsfw: false, humor: false, epilepsy: false, ...o }) as any;
		same('the SteamGridDB pick', pickSgdb('capsule', [pic(1, { nsfw: true }), pic(2, { animated: true }), pic(3, { language: 'zh' }), pic(4, {}), pic(5, {})])?.id, 4);
		const fresh = freshMatches(new Map([[1, 10], [2, 20]]), [[1, 10], [2, 21], [3, 30]]);
		same('new matches', fresh.map(([id]) => id).join(), '2,3');
		const r = artRules();
		return bad.length ? F(bad.join('; '), 'frontend/autoArt.ts heldIn / planFor / pickSgdb / freshMatches') : P(`on a match: ${getArtOnMatch() ? 'on' : 'off'}; first from ${r.sgdb ? 'SteamGridDB' : 'Steam'}; replaces ${[r.official && 'official', r.custom && 'custom', r.stylized && 'stylized'].filter(Boolean).join(', ') || 'nothing'}`);
	},
});

register({
	id: 'art.news',
	group: 'artwork',
	title: 'Only a picture Steam really changed counts as an update',
	run: async () => {
		const bad: string[] = [];
		const at = 'https://x/apps/1/';
		if (smallTwin([at + 'aa/header_2x.jpg?t=5', at + 'bb/header.jpg?t=5', at + 'header.jpg']) !== at + 'bb/header.jpg?t=5') bad.push('the standard size of a double-size header is not found');
		if (smallTwin([at + 'header.jpg'])) bad.push('a header without a double size got a twin');
		if (!stillOurs('8:x', 5) || stillOurs('8:x', 900)) bad.push('a picture put over ours is not told apart by its size');
		if (picSources(1, 2, 'wide').some((u) => /p\.(png|jpg)|600x900/.test(u))) bad.push('a tall cover stands in for a wide picture');
		// live: Half-Life 2 has both sizes. A record of the small one must not read as news
		const slot = SLOTS.find((s) => s.slot === 'wide')!;
		const urls = await candidateUrls(slot, 220);
		const twin = smallTwin(urls);
		let seen = 'Steam did not answer';
		if (twin) {
			const pic = await viaBackend(twin);
			if (pic) {
				seen = await officialNews(slot, 220, sigOf(pic.b64));
				if (seen === 'new') bad.push('the standard size of the same header reads as a new picture');
			}
		}
		return bad.length ? F(bad.join('; '), 'frontend/artwork.ts smallTwin / officialNews / stillOurs, gamePic.tsx picSources') : P(`the small header of a game with a double-size one: ${seen}`);
	},
});

register({
	id: 'logo.owner',
	group: 'artwork',
	title: 'Logo positions follow the "Move logos freely" switch',
	run: () => {
		const on = getOwnLogo();
		const id = getCurrentAppid();
		const drawn = getLibraryDocument().documentElement.hasAttribute('data-gpe-logo-pos');
		if (!on && drawn) return F('switched off, but a saved position is still drawn over Steam’s', 'frontend/pageFlags.ts updatePageFlags');
		if (!id || !getLogoBox(id)) return P(`the switch is ${on ? 'on' : 'off'}; no saved position on this page`);
		return drawn === on ? P(on ? 'the saved position is drawn' : 'Steam’s own position is drawn') : F('the saved position of this page is not drawn', 'frontend/pageFlags.ts updatePageFlags');
	},
});

register({
	id: 'playtime.wins',
	group: 'library',
	title: 'Our play time survives a theme or plugin writing its own number',
	run: () => {
		const G = globalThis as any;
		const sums = G.__gpePlaytime?.sums?.() ?? {};
		const all = Object.keys(sums).filter((id) => sums[id].f > 0 && isShortcutApp(Number(id))).map((id) => G.appStore?.m_mapApps?.get(Number(id))).filter(Boolean);
		const bad = all.filter((ov) => {
			const want = sums[String(ov.appid)].f;
			ov.minutes_playtime_forever = want + 1; // both kinds: plain entries and the locked ones of games on screen
			const lost = ov.minutes_playtime_forever !== want;
			if (lost) ov.minutes_playtime_forever = want;
			return lost;
		});
		return bad.length ? F(`a foreign write changed the play time of ${bad.length} games`, 'frontend/playtime.ts own()', { games: bad.slice(0, 10).map((o) => o.display_name) }) : P(`${all.length} games keep our number`);
	},
});

register({
	id: 'achievements.allhidden',
	group: 'library',
	title: 'A game with only hidden achievements uses our section',
	run: () => {
		const a = (hidden: boolean, earned: boolean) => ({ id: 'x', name: 'x', hidden, earned }) as any;
		const ok = !steamCanDraw([a(true, false), a(true, false)]) && steamCanDraw([a(true, false), a(true, true)]) && steamCanDraw([a(false, false)]);
		return ok ? P('only the all-hidden list is kept from Steam') : F('wrong section chosen', 'frontend/nativeAchievements.ts steamCanDraw');
	},
});

register({
	id: 'match.sound',
	group: 'game',
	title: 'A damaged saved match does not reach the game page',
	run: async () => {
		const good = soundMatches({ a: { appid: 620, name: 'Portal 2' }, b: { appid: 'Portal 2', name: 5 }, c: { appid: 7, name: 1954 }, d: null, e: { source: 'excluded' } } as any) as Record<string, any>;
		const ok = good.a?.name === 'Portal 2' && !good.b && good.c?.name === '1954' && !('d' in good) && !!good.e;
		return ok ? P('a name that is a number becomes a text, a match without a real AppID is left out') : F('a damaged match gets through: ' + JSON.stringify(good), 'frontend/matchStore.ts soundMatches');
	},
});
