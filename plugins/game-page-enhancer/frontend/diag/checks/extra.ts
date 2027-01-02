import { canPlay, pageParts } from '../../pageLook';
import { applyTheme } from '../../themeColors';
import { pixel, switchProbe } from '../../steamLook';
import { steamSel } from '../../steamSelectors';
import { fixInk, iconInk } from '../../pageButtons';
import { avifWriter, canAvif } from '../../avif';
import { fitHeader, headerAnswer, headerHeight, headerSizes, pictures, updatePageFlags } from '../../pageFlags';
import { getLibraryDocument } from '../../dom';
import { heroImage } from '../../heroEditor';
import { getHeroPos, moved, PLAIN, showHeroPos, zoomed, type HeroPos } from '../../heroPosition';
import { programOf, readLink } from '../../presetStore';
import { getCurrentAppid } from '../../pageWatcher';
import { bigIcons } from '../../libraryList';
import { otherTerms } from '../../sgdb';
import { lostWords, steamDate, steamWord } from '../../steamWords';
import { overGameNow, showOverTrackedGame } from '../../fullscreenToasts';
import { refreshCurrentPage } from '../../pageWatcher';
import { getLinkIcons, setLinkIcons, getToastOverTracked, getNonSteamWidgets, playbarFor } from '../../prefs';
import { readBig } from '../../heavyArt';
import { clickMethod } from '../../openLink';
import { formatLastPlayed, lastPlayedBox, playTimeBox } from '../../playbarPlaytime';
import { probeRelease } from '../../appOverviewRefresh';
import { breaks } from '../breaks';
import { pageCosts, pauseCosts } from '../../pageCost';
import { asJson } from '../../bridge';
import { register } from '../runner';
import { toast } from '../../importer';
import { restorePage } from '../sandbox';
import { F, I, P, S, W, type Check } from '../types';

declare const backend: any;
const g = (): any => globalThis as any;
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const lib = (): any => g().g_PopupManager?.GetExistingPopup?.('SP Desktop_uid0')?.window;

// ---- the leak check: observers, timers and our own nodes before and after the page visits -------------------------------------------------
// Only counts. The hooks live for the run (the runner removes them in `finish`, whatever happened).

type Gauge = { observers: number; intervals: number; nodes: number };
/** Only observers and timers started from this plugin's own code count (the stack says where): other plugins' are not ours to judge. */
const mine = (): boolean => /gamepageenhancer/i.test((new Error().stack ?? '').split('\n').slice(3).join('\n')); // lines 0-2: the message, this function, the hook itself (our own frames)
const watch = { observers: new Map<any, unknown[]>(), intervals: new Set<any>(), undo: [] as Array<() => void> };
const ourNodes = (): number => (lib()?.document?.querySelectorAll?.('[data-gpe-pb],[data-gpe-links],[data-clb-links],[data-gpe-gameinfo],[data-gpe-news],[data-gpe-ach],[data-gpe-emu],[data-gpe-info],[data-gpe-burger],[data-gpe-about],[data-gpe-match]').length as number) ?? 0;
const gauge = (): Gauge => ({ observers: [...watch.observers.values()].filter((at) => at.some((n: any) => n?.isConnected !== false)).length, intervals: watch.intervals.size, nodes: ourNodes() });

function hook(w: any): void {
	if (!w || w.__gpeLeakHooked) return;
	w.__gpeLeakHooked = true;
	const P_ = w.MutationObserver?.prototype;
	if (P_) {
		const { observe, disconnect } = P_;
		P_.observe = function (this: any, ...a: unknown[]) {
			if (mine()) watch.observers.set(this, [...(watch.observers.get(this) ?? []), a[0]]); // one that watches only parts that are gone goes with them
			return observe.apply(this, a);
		};
		P_.disconnect = function (this: any) {
			watch.observers.delete(this);
			return disconnect.call(this);
		};
		watch.undo.push(() => ((P_.observe = observe), (P_.disconnect = disconnect)));
	}
	const { setInterval: si, clearInterval: ci } = w;
	w.setInterval = (...a: any[]) => {
		const h = si.apply(w, a);
		if (mine()) watch.intervals.add(h);
		return h;
	};
	w.clearInterval = (h: any) => {
		watch.intervals.delete(h);
		return ci.call(w, h);
	};
	watch.undo.push(() => ((w.setInterval = si), (w.clearInterval = ci), (w.__gpeLeakHooked = false)));
}

const cleanupList = (): Array<() => void> => (g().__gpeDiagCleanup ??= []);

export const leakBefore: Check = {
		id: 'leak.before',
		group: 'leaks',
		title: 'Observers and timers: starting point',
		run: (c) => {
			hook(window);
			hook(lib());
			cleanupList().push(() => {
				watch.undo.splice(0).forEach((f) => f());
				watch.observers.clear();
				watch.intervals.clear();
			});
			c.shared.leak0 = gauge();
			return I('counted from now on (observers and timers made after this point)', { start: c.shared.leak0 });
		},
};

// Put first and last in the list by checks/index.ts: the two ends of the page-visit cycle.
export const leakAfter: Check = {
	id: 'leak.after',
	group: 'leaks',
	title: 'Observers, timers and page parts left behind',
	limitMs: 15_000,
	run: async (c) => {
		const before = c.shared.leak0 as Gauge | undefined;
		if (!before) return S('the starting point was not taken');
		await restorePage(String(c.shared.startPath ?? '')); // the page the run started on: our parts must leave the game pages
		await wait(1500);
		const after = gauge();
		const grew = { observers: after.observers - before.observers, intervals: after.intervals - before.intervals, nodes: after.nodes - before.nodes };
		const data = { before, after, grew };
		const onGame = /\/app\/\d/.test(String(c.shared.startPath ?? '')); // the run began on a game page: our parts belong there
		const bad = [grew.nodes > 0 && !onGame && `${grew.nodes} of the plugin's page parts stay on a page that is not a game page`, grew.intervals > 5 && `${grew.intervals} more timers keep running`, grew.observers > 20 && `${grew.observers} more observers are still watching`].filter(Boolean);
		return bad.length ? W(bad.join('; '), 'a feature that mounts on a game page must remove its observer, timer and nodes when the page closes (frontend/dom.ts mount*, the feature file); see frontend/diag/checks/extra.ts', data) : P(`nothing left behind (observers ${grew.observers >= 0 ? '+' : ''}${grew.observers}, timers ${grew.intervals >= 0 ? '+' : ''}${grew.intervals}, page parts +${Math.max(0, grew.nodes)})`, data);
	},
};

// ---- settings snapshot, library counts, storage -----------------------------------------------------------------------------------------

const SKIP = /path|folder|dir|key|token|name|account|user|url|file|root|sound|password|secret/i;

register(
	{
		id: 'set.snapshot',
		group: 'settings',
		title: 'Which features are on, and their modes',
		limitMs: 15_000,
		run: async () => {
			const { AREAS } = await import('../../settingsSchema');
			const values: Record<string, unknown> = {};
			const changed: string[] = [];
			const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
			for (const a of AREAS)
				for (const card of a.tabs.flatMap((t) => t.cards)) {
					const binds: Array<{ id: string; b: any; t?: string }> = [...(card.rows ?? []).filter((r: any) => 'bind' in r && ['sw', 'seg', 'sel', 'rng', 'chips'].includes(r.t)).map((r: any) => ({ id: r.id, b: r.bind, t: r.t })), ...(card.master ? [{ id: card.master.id, b: card.master.bind }] : [])];
					for (const { id, b } of binds) {
						if (SKIP.test(id)) continue;
						for (const kind of b.perKind ? (['steam', 'ns'] as const) : (['steam'] as const)) {
							try {
								const v = b.get(kind);
								if (typeof v === 'string' && v.length > 40) continue; // free text is never copied
								const k = b.perKind ? `${id}.${kind}` : id;
								values[k] = v;
								if (!same(v, kind === 'ns' && b.defNs !== undefined ? b.defNs : b.def)) changed.push(k);
							} catch {
								/* set.schema reports unreadable rows */
							}
						}
					}
				}
			const on = Object.values(values).filter((v) => v === true).length;
			const off = Object.values(values).filter((v) => v === false).length;
			return { ...I(`${Object.keys(values).length} settings (${on} on, ${off} off), ${changed.length} differ from the default`, { settings: Object.keys(values).length, on, off, changed_from_default: changed }), files: { 'data/settings.json': JSON.stringify({ values, changed_from_default: changed }, null, 1) } };
		},
	},
	{
		id: 'lib.counts',
		group: 'environment',
		title: 'Library size (counts only)',
		run: async (c) => {
			const apps: any[] = g().appStore?.allApps ?? [];
			const shortcuts = apps.filter((a) => a.BIsModOrShortcut?.() && !String(a.display_name ?? '').startsWith('__gpe_diag__')).length;
			const steam = apps.filter((a) => a.app_type === 1 && !a.BIsModOrShortcut?.()).length;
			const rec = asJson<any>(await backend.import_records())?.records ?? {};
			const by: Record<string, number> = {};
			for (const r of Object.values<any>(rec)) by[String(r?.store)] = (by[String(r?.store)] ?? 0) + 1;
			const data = { steam_games: steam, non_steam: shortcuts, from_stores: by, apps_total: apps.length };
			c.shared.libCounts = data;
			return apps.length > 6000 ? I(`${apps.length} entries: a very large library, so page and list work is slower`, data) : I(`${steam} Steam, ${shortcuts} non-Steam (${Object.entries(by).map(([k, v]) => `${k} ${v}`).join(', ') || 'none from stores'})`, data);
		},
	},
	{
		id: 'env.storage',
		group: 'environment',
		title: 'Saved-settings space (localStorage)',
		run: () => {
			const sizes: Array<[string, number]> = [];
			try {
				for (let i = 0; i < localStorage.length; i++) {
					const k = localStorage.key(i) ?? '';
					sizes.push([k, k.length + (localStorage.getItem(k) ?? '').length]);
				}
			} catch (e) {
				return F('localStorage cannot be read: ' + String(e), 'frontend/prefs.ts');
			}
			// how much more fits is tried out: Steam's limit is not Chromium's usual 5.2 million characters (a full 7.5 million was reported as "144 %")
			let room = 0;
			try {
				for (const n of [250_000, 1_000_000, 3_000_000]) {
					localStorage.setItem('gpe-probe-room', 'x'.repeat(breaks.storage ? 1e9 : n));
					room = n;
				}
			} catch {
				/* that is the limit */
			} finally {
				localStorage.removeItem('gpe-probe-room');
			}
			const all = sizes.reduce((x, y) => x + y[1], 0);
			const ours = sizes.filter(([k]) => /^gpe/i.test(k)).reduce((x, y) => x + y[1], 0);
			const top = sizes.sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${k.replace(/\d{5,}/g, '#').slice(0, 40)} ${Math.round(n / 1024)}K`);
			const data = { chars_used: all, chars_ours: ours, room_chars: room, largest: top };
			const mb = (n: number): string => (n / 1e6).toFixed(1);
			const hint = 'the largest key is the one to cap or move to a file in the plugin data folder (frontend/libraryList.ts keeps list icons as data URLs in one key)';
			if (!room) return F(`saved settings are full at ${mb(all)} million letters: the next save of anything may fail (largest: ${top[0]})`, hint, data);
			return room < 3_000_000 || ours > 4_000_000 ? W(`saved settings hold ${mb(all)} million letters, ${room < 3_000_000 ? 'little room is left' : 'most of them ours'} (largest: ${top[0]})`, hint, data) : P(`${mb(all)} million letters, and there is room for more`, data);
		},
	},
	{
		id: 'art.heavy',
		group: 'artwork',
		title: 'Very large custom pictures',
		run: async (c) => {
			const a = (await c.env()).art;
			if (!a) return S('no Steam account folder was found');
			const h = a.heavy_over_15mb ?? {};
			const total = Object.values<number>(h).reduce((x, y) => x + y, 0);
			const data = { files: a.files, total_mb: a.mb, heavy_over_15mb: h, largest_mb: a.largest_mb };
			const seen = await readBig(15 * 1024 * 1024);
			if (seen.length !== total - (h.icon ?? 0)) return F(`Settings > Artwork knows ${seen.length} of ${total} very large pictures`, 'backend/artwork.lua heavy, frontend/heavyArt.ts', data);
			return total
				? W(`${total} custom picture(s) over 15 MB (${Object.entries(h).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(', ')}; the largest is ${a.largest_mb} MB)`, 'big animated artwork makes the first load of that game page slow: Settings > Artwork > Maintenance has "Optimize" for all of them, the artwork panel for one (frontend/heavyArt.ts, slimArt.ts)', data)
				: P(`all ${a.files} custom pictures are under 15 MB (largest ${a.largest_mb} MB)`, data);
		},
	},
	{
		id: 'perf.watchers',
		group: 'performance',
		title: 'Steam’s old collections are let go',
		run: () => {
			const r = probeRelease();
			if (!r.fits) return W('Steam keeps its games in another way now, so its old collections stay in memory (0.2 MB for each change)', 'frontend/appOverviewRefresh.ts dead, release', r);
			return r.left ? F(`${r.left} old collections stay in memory after four changes, each a list of every game`, 'frontend/appOverviewRefresh.ts release', r) : P('none is left after four changes', r);
		},
	},
	{
		id: 'data.damaged',
		group: 'helpers',
		title: 'Data files survive damage and a full drive',
		run: async () => {
			const r = asJson<{ ok: boolean; error?: string; found?: string[] }>(await backend.store_probe(breaks.datafile === true));
			const found = Array.isArray(r?.found) ? r.found : [];
			if (!r?.ok) return F(`a data file would be lost: ${r?.error ?? 'no answer'}`, 'backend/store.lua load', r ?? {});
			return found.length ? W(`damaged and set aside, the plugin started without it: ${found.join(', ')}`, 'the .damaged file in the plugin’s data folder holds what was in it; Settings > Backups can bring matches and settings back', r) : P('tried on a made-up damaged file and a pretend full drive; none of the real ones is damaged', r);
		},
	},
	{
		id: 'perf.startup',
		group: 'performance',
		title: 'Start-up time',
		run: async (c) => {
			const e = await c.env();
			const t0 = Number(e.os?.steam_started_ms);
			if (!t0) return S('Windows did not give the Steam start time');
			const sec = (ms: number): number => Math.round((ms - t0) / 100) / 10;
			const ui = sec(performance.timeOrigin);
			if (ui > 300) return I('Steam\u2019s UI was reloaded after Steam started (a plugin update or a reload), so this run cannot time a real start-up', { steam_to_ui_s: ui });
			const ready = sec(Number(g().__gpeBootAt));
			const back = e.backend_loaded_at ? sec(Number(e.backend_loaded_at) * 1000) : null;
			const data = { steam_to_ui_s: ui, steam_to_plugin_ui_s: ready, steam_to_backend_s: back, plugin_ui_after_ui_s: Math.round((ready - ui) * 10) / 10 };
			return ready - ui > 20 ? W(`the plugin's UI half loaded ${data.plugin_ui_after_ui_s} s after Steam's UI: something is holding Steam's start-up`, 'other plugins that scan the library at start (see their logs in log/other-plugins.log); frontend/index.tsx start-up steps', data) : P(`Steam's UI after ${ui} s, plugin ready after ${ready} s${back !== null ? `, backend loaded after ${back} s` : ''}`, data);
		},
	},
	{
		id: 'perf.page',
		group: 'performance',
		title: 'What our own work costs while a game page opens',
		run: async () => {
			const { pages, parts } = pageCosts();
			if (pages < 15) return S(`only ${pages} game pages were opened since the plugin started: the first ones cost more`);
			const list = Object.entries(parts).map(([part, c]) => ({ part, per_page_ms: Math.round((c.ms / pages) * 10) / 10, longest_ms: Math.round(c.max), calls: c.n })).sort((a, b) => b.per_page_ms - a.per_page_ms);
			const all = Math.round(list.reduce((n, x) => n + x.per_page_ms, 0));
			const data = { pages, list };
			return all > 60 ? W(`${all} ms of every page change are ours, most of it the ${list[0].part} (${list[0].per_page_ms} ms)`, 'frontend/pageCost.ts names the part; look for getComputedStyle or sizes read in every frame', data) : P(`${all} ms per page over ${pages} pages`, data);
		},
	},
	{
		id: 'rpc.sweep',
		group: 'helpers',
		title: 'Every cheap read-only call answers',
		limitMs: 25_000,
		run: async () => {
			const calls: Array<[string, unknown[]]> = [['list_presets', []], ['get_override_map', []], ['get_excluded', []], ['get_achievement_config', []], ['dateadded_get', []], ['modules_list', []], ['vhs_status', []], ['steamless_status', []], ['firstrun_pending', []], ['accounts_status', []], ['itch_status', []], ['storebrowser_status', []], ['epic_module', []], ['epic_audit', []], ['patch_patterns', []], ['import_records', []], ['store_cache', []], ['debug_memory', []], ['diag_last', []]];
			const threw: string[] = [];
			const notOk: string[] = [];
			let slow = 0;
			for (const [name, args] of calls) {
				const t0 = Date.now();
				try {
					const r = asJson<any>(await backend[name](...args));
					if (r && r.ok === false && name !== 'diag_last') notOk.push(name); // diag_last: no report was saved yet (everyone's first run)
				} catch (e) {
					threw.push(`${name}: ${String((e as any)?.message ?? e).slice(0, 60)}`);
				}
				if (Date.now() - t0 > 1500) slow++;
			}
			const data = { calls: calls.length, threw, not_ok: notOk, slow_over_1500_ms: slow };
			if (threw.length) return F(`${threw.length} backend call(s) failed outright: ${threw.slice(0, 3).join('; ')}`, 'backend/rpc_functions.lua: that function (a Lua error under an RPC)', data);
			return notOk.length ? W(`${notOk.length} call(s) answered "not ok": ${notOk.join(', ')}`, 'backend/rpc_functions.lua, the module behind each call', data) : P(`${calls.length} calls answered${slow ? `, ${slow} slowly` : ''}`, data);
		},
	},
);

register({
	id: 'text.words',
	group: 'game page',
	title: 'Our labels speak the language of Steam, and a title with a sign in it is found on SteamGridDB',
	run: () => {
		const lost = lostWords();
		if (steamWord("You've unlocked %1$s/%2$s", 3, 9).replace(/\D+/g, ' ').trim() !== '3 9') return F('the numbers are not filled in', 'frontend/steamWords.ts');
		const t = otherTerms('Mother 1+2');
		if (t[0] !== 'Mother 1' || otherTerms('Portal').length) return F(`other ways to ask: ${t.join(', ')}`, 'frontend/sgdb.ts otherTerms');
		// a Steam in Italian: its dates are Italian on any PC, and another year is written short ("26 feb 2025")
		const m = (globalThis as any).LocalizationManager;
		const own = Object.getOwnPropertyDescriptor(m, 'GetPreferredLocales');
		const [day, now] = [Date.UTC(2025, 1, 26, 12) / 1000, new Date(2026, 5, 1)];
		let said: string[] = [];
		try {
			m.GetPreferredLocales = () => ['it-IT'];
			said = [steamDate(day, true, now), formatLastPlayed(day, now), steamDate(day, true, new Date(2025, 5, 1))];
		} finally {
			if (own) Object.defineProperty(m, 'GetPreferredLocales', own);
			else delete m.GetPreferredLocales;
		}
		if (said.join() !== '26 feb 2025,26 feb 2025,26 febbraio') return F(`dates in an Italian Steam: ${said.join(', ')}`, 'frontend/steamWords.ts steamDate');
		return lost.length ? W(`Steam no longer has: ${lost.join(', ')} (English is shown)`, 'frontend/steamWords.ts TOKENS') : P('every word is there, titles are cut the right way');
	},
});
/** Steam's own boxes: a solid clock on Play Time, no icon on Last Played (a script once gave ours the info sign). Break: `pticon`. */
register({
	id: 'playtime.icon',
	group: 'library',
	title: 'Our play time box looks like Steam\u2019s',
	run: () => {
		const info = { text: '1 hour', tip: '' };
		const [time, last] = [playTimeBox(document, info), lastPlayedBox(document, info)];
		const solid = time.querySelector('svg')?.getAttribute('fill') === 'currentColor';
		if (!solid || last.querySelector('svg')) return F(solid ? 'Last Played has an icon, Steam\u2019s has none' : 'the clock is not the solid one of Steam', 'frontend/playbarPlaytime.ts');
		return P('a solid clock, and no icon on Last Played');
	},
});
/** On a made-up focus record, nothing of Steam's is touched. Break: `twins`. */
register({
	id: 'toast.twins',
	group: 'library',
	title: 'Two unlocks right after each other both get their time over a game',
	run: async () => {
		if (!getToastOverTracked()) return S('showing over games is switched off');
		if (overGameNow()) return S('a real toast is up right now');
		const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
		const f = { m_unFocusedOverlayAppID: 7 };
		showOverTrackedGame(400, undefined, f);
		showOverTrackedGame(400, undefined, f);
		await wait(600);
		const second = overGameNow();
		await wait(400);
		const src = 'frontend/fullscreenToasts.ts showOverTrackedGame';
		if (!second) return F('the second toast has no time of its own', src);
		if (overGameNow() || f.m_unFocusedOverlayAppID) return F('it does not end, or names a game that is closed', src);
		return P('the time is added up, and a closed game is not put back');
	},
});
/** Nothing is shown: Steam's toast window is held for the moment of the check. Break: `toastbare`. */
register({
	id: 'toast.game',
	group: 'library',
	title: 'A toast about a game shows its picture and the mark of its store, and no folder',
	run: async () => {
		const box = (globalThis as any).__TOASTER_INSTANCE;
		const id = [...((globalThis as any).collectionStore?.allAppsCollection?.allApps ?? [])].find((a: any) => a.app_type === 1073741824)?.appid;
		if (!box?.toast || !id) return S(id ? 'Steam has no toast window' : 'there is no non-Steam game');
		if (((globalThis as any).SteamUIStore?.RunningApps ?? []).some((a: any) => a.app_type !== 2 && a.app_type !== 4)) return S('a game is running');
		const real = Object.getOwnPropertyDescriptor(box, 'toast');
		let got: any;
		box.toast = (d: any): void => void (got = d);
		try {
			toast('Ready to play', 'Test', 'epic', id, null);
			for (let i = 0; i < 20 && !got; i++) await new Promise((r) => setTimeout(r, 50));
		} finally {
			if (real) Object.defineProperty(box, 'toast', real);
			else delete box.toast;
		}
		const where = 'frontend/importer.ts toast';
		if (!got) return F('the toast does not come', where);
		if (!got.logo?.props?.src) return F('it has no picture', where);
		return got.subtext?.props?.children?.[0] ? P('picture and mark') : F('the store has no mark', where);
	},
});
register({
	id: 'data.icons',
	group: 'environment',
	title: 'Remembered list icons are small',
	run: () => {
		const n = bigIcons();
		return n ? F(`${n} remembered icon(s) are full size and fill the saved settings`, 'frontend/libraryList.ts shrinkBigIcons') : P('none is full size');
	},
});
/** The three choices that stand above others on the Game Page settings are listened to. Values are put back. Break: `masters`. */
register({
	id: 'page.masters',
	group: 'library',
	title: 'Play Bar, Link handling and Non-Steam widgets do what they say',
	run: () => {
		const keys = ['gpe-playbar-on', 'gpe-link-handling', 'gpe-nonsteam-widgets', 'gpe-preferred-open-method'];
		const was = keys.map((k): string | null => localStorage.getItem(k));
		const set = (...v: string[]): void => keys.forEach((k, i) => localStorage.setItem(k, v[i]));
		const bad: string[] = [];
		const want = (ok: boolean, what: string): void => {
			if (!ok) bad.push(what);
		};
		try {
			set('steam', 'steam', 'false', 'browser');
			want(playbarFor(false) && !playbarFor(true), 'Play Bar: Steam');
			want(clickMethod('custom', false) === 'browser' && clickMethod('custom', true) === 'steam', 'Link handling: Steam');
			want(!getNonSteamWidgets(), 'Non-Steam widgets: off');
			set('off', 'off', 'true', 'browser');
			want(!playbarFor(false) && !playbarFor(true), 'Play Bar: Off');
			want(clickMethod('custom', false) === 'steam' && clickMethod('custom', true) === 'steam', 'Link handling: Off');
			want(getNonSteamWidgets(), 'Non-Steam widgets: on');
		} finally {
			keys.forEach((k, i): void => (was[i] === null ? localStorage.removeItem(k) : localStorage.setItem(k, was[i]!)));
		}
		return bad.length ? F(`not listened to: ${bad.join(', ')}`, 'frontend/prefs.ts covers') : P('all three follow the choice');
	},
});
/** Needs a game page open; reads only. Break: `wrapper` (then open another game). */
register({
	id: 'page.wrapper',
	group: 'game page',
	title: 'Our boxes stand in the same wrapper as Steam’s, so a theme dresses both alike',
	run: async () => {
		const hosts = [...getLibraryDocument().querySelectorAll<HTMLElement>('.gpe-host[data-gpe-box]')].filter((e) => e.offsetWidth);
		if (!hosts.length) return S('no game page with a box of ours is open');
		const bare = hosts.filter((h) => {
			const steam = [...h.parentElement!.children].filter((e) => e.classList.length && !e.hasAttribute('data-gpe-order'));
			const shared = steam.length > 1 ? [...steam[0].classList].filter((c) => /^[\w-]{10,}-$/.test(c) && steam.every((e) => e.classList.contains(c))) : [];
			return shared.some((c) => !h.classList.contains(c));
		});
		return bare.length ? F(`${bare.length} of our boxes without Steam's wrapper`, 'frontend/dom.ts wearWrapper') : P(`${hosts.length} boxes`);
	},
});

/** Break: `ownswitch`. A theme that makes a tick box of Steam's switch has nothing to copy. */
register({
	id: 'theme.switch',
	group: 'library',
	title: 'Our switches have the shape of Steam’s, as the theme left it',
	run: () => {
		const d = getLibraryDocument();
		applyTheme(d);
		const box = d.createElement('div');
		box.className = 'ModalDialogPopup';
		box.style.cssText = 'position:fixed;left:-4000px;top:0;visibility:hidden';
		box.innerHTML = switchProbe();
		d.body.appendChild(box);
		try {
			const [rail, knob] = [...box.querySelector('[data-sw]')!.children].map((e) => e.getBoundingClientRect());
			if (!rail.width) return W('Steam’s switch was not found, ours has its plain shape', 'frontend/steamSelectors.ts toggle');
			if (rail.width < 24 || rail.width > 64 || knob.width < 5) return S('this theme has no switch, but a box to tick');
			const v = (n: string): number => parseFloat(getComputedStyle(d.documentElement).getPropertyValue(n));
			const said = [v('--gpe-sw-w'), v('--gpe-sw-h'), v('--gpe-kn-w'), v('--gpe-kn-h')];
			const real = [rail.width, rail.height, knob.width, knob.height];
			return real.some((n, i) => !(Math.abs(n - said[i]) < 1)) ? F(`Steam's is ${real.map(Math.round).join(' x ')}, ours ${said.join(' x ')}`, 'frontend/steamLook.ts readSwitch') : P(`${real.map(Math.round).join(' x ')}`);
		} finally {
			box.remove();
		}
	},
});

/** Break: `foldink`. */
register({
	id: 'page.foldink',
	group: 'game page',
	title: 'The fold-all icon has the colour of the icons beside it',
	run: () => {
		const d = getLibraryDocument();
		const w = d.defaultView!;
		const mine = [...d.querySelectorAll<HTMLElement>('[data-gpe-collapse-all]')].find((e) => e.offsetWidth && !e.matches(':hover'));
		if (!mine) return S('no game page with the fold button is open');
		const other = [...d.querySelectorAll<HTMLElement>(`${steamSel('playbar', 'AppButtonsContainer')} ${steamSel('playbar', 'MenuButton')}:not([data-gpe-collapse-all], [data-gpe-info], ${steamSel('playbar', 'Favorited')})`)].find((e) => e.offsetWidth && !e.matches(':hover'));
		if (!other) return S('no icon of Steam beside it');
		fixInk(d);
		const e = d.createElement('i');
		e.style.color = iconInk(other, w);
		mine.appendChild(e);
		const want = pixel(w.getComputedStyle(e).color);
		e.remove();
		const fa = mine.querySelector<HTMLElement>('.gpe-fa')!;
		const t = fa.style.transition;
		fa.style.transition = 'none';
		const have = pixel(w.getComputedStyle(fa).color);
		fa.style.transition = t;
		return want.some((n, i) => Math.abs(n - have[i]) > (i === 3 ? 0.1 : 12)) ? F(`beside it ${want.join()}, ours ${have.join()}`, 'frontend/pageButtons.ts fixInk') : P(want.join());
	},
});

/** A made-up wide logo is put in the open header for a moment. Break: `logofit`. */
register({
	id: 'page.logofit',
	group: 'game page',
	title: 'A wide logo is never stretched over the header',
	run: () => {
		const e = [...getLibraryDocument().querySelectorAll<HTMLElement>(steamSel('topCap', 'TopCapsule'))].find((x) => x.offsetWidth);
		const box = e?.querySelector(steamSel('topCap', 'BoxSizerContainer'));
		if (!e || !box) return S('no game page with a logo is open');
		const img = e.ownerDocument.createElement('img');
		const place = (top: number) => (img.style.cssText = `position:absolute!important;visibility:hidden;left:0;top:${top}px;width:${e.offsetWidth * 0.9}px!important;max-width:none!important;height:20px`);
		place(0);
		box.appendChild(img);
		place(e.getBoundingClientRect().top - img.getBoundingClientRect().top);
		try {
			if (img.offsetWidth < e.offsetWidth * 0.8 || Math.abs(img.getBoundingClientRect().top - e.getBoundingClientRect().top) > 20) return S('the made-up logo could not be placed');
			return pictures(e).some((c) => c[0] === img) ? F('it counts as the background', 'frontend/pageFlags.ts pictures') : P('left alone');
		} finally {
			img.remove();
		}
	},
});

/** Break: `avifcut`. Six made-up frames, nothing is stored. */
register({
	id: 'art.avif',
	group: 'artwork',
	title: 'An animated picture becomes AVIF with every frame, its length and its colours',
	limitMs: 15_000,
	run: async () => {
		if (!(await canAvif(320, 120))) return W('Steam cannot write AVIF here: animated artwork is saved as WebP, which is four times larger', 'frontend/avif.ts canAvif');
		const c = new OffscreenCanvas(320, 120);
		const x = c.getContext('2d')!;
		const to = avifWriter(320, 120);
		try {
			for (let i = 0; i < 6; i++) {
				x.fillStyle = '#c03020';
				x.fillRect(0, 0, 320, 120);
				x.fillStyle = '#2060d0';
				x.fillRect(i * 40, 20, 60, 80);
				await to.add(c, i < 3 ? 40 : 100);
			}
			const file = await to.end();
			if (!file) return F('no file came out', 'frontend/avif.ts muxAvif');
			const dec = new (globalThis as any).ImageDecoder({ data: file, type: 'image/avif' });
			try {
				await dec.tracks.ready;
				await dec.completed;
				const t = dec.tracks.selectedTrack;
				if (t.frameCount !== 6) return F(`${t.frameCount} of 6 frames`, 'frontend/avif.ts muxAvif');
				if (t.repetitionCount !== Infinity) return F(`it plays ${t.repetitionCount} times and stops`, 'frontend/avif.ts muxAvif elst');
				const { image } = await dec.decode({ frameIndex: 5 });
				x.clearRect(0, 0, 320, 120);
				x.drawImage(image, 0, 0);
				const ms = Math.round((image.duration ?? 0) / 1000);
				image.close();
				const at = (px: number): number[] => [...x.getImageData(px, 60, 1, 1).data.slice(0, 3)];
				const off = (a: number[], b: number[]): number => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
				const [red, blue] = [at(20), at(230)];
				if (off(red, [192, 48, 32]) > 12 || off(blue, [32, 96, 208]) > 12) return F(`the colours changed: ${red} and ${blue}`, 'frontend/avif.ts colr');
				return ms === 100 ? P(`6 frames, ${file.length} bytes`) : F(`a frame of 100 ms stays ${ms} ms`, 'frontend/avif.ts stts');
			} finally {
				dec.close();
			}
		} finally {
			to.close();
		}
	},
});

/** Break: `hdrkept`. */
register({
	id: 'page.hdrkept',
	group: 'game page',
	title: 'The header height kept from a page before is the one measuring gives',
	run: () => {
		const d = getLibraryDocument();
		try {
			pauseCosts(true);
			headerAnswer(d);
			const r = headerAnswer(d);
			if (!r) return S('no game page whose header we set is open');
			if (!r.kept) return P('this header is measured on each page: a picture in it needs help');
			return Math.abs(parseFloat(r.kept) - parseFloat(r.measured)) <= 1 ? P(r.kept) : F(`${r.kept} kept, ${r.measured} measured`, 'frontend/pageFlags.ts alike: something more decides the height');
		} finally {
			pauseCosts(false);
		}
	},
});

/** Break: `heropos`. Tried on and taken off before anything is painted. */
register({
	id: 'page.heropos',
	group: 'game page',
	title: 'A moved header picture shows the part that was chosen',
	run: () => {
		const img = heroImage();
		const id = getCurrentAppid();
		if (!img || !id) return S('no game page with a header picture is open');
		const at = () => ((c) => `${c.objectPosition} ${(c as any).objectViewBox}`)(img.ownerDocument.defaultView!.getComputedStyle(img));
		const bad: string[] = [];
		const f = { w: 1000, h: 500, iw: 1500, ih: 500 };
		if (moved(PLAIN, f, 250, 90).x !== 0 || moved(PLAIN, f, 250, 90).y !== 50) bad.push('dragging does not follow the hand');
		const spot = (p: HeroPos) => (300 + (p.x / 100) * (1500 * p.z - 1000)) / p.z;
		if (Math.abs(spot(zoomed({ x: 20, y: 50, z: 1 }, f, 2, 300, 100)) - spot({ x: 20, y: 50, z: 1 })) > 0.01) bad.push('zooming moves the spot under the mouse');
		try {
			showHeroPos({ x: 0, y: 100, z: 2 });
			if (at() !== '0% 100% inset(50% 50% 0% 0%)') bad.push(`the page shows ${at()}`);
		} finally {
			showHeroPos(getHeroPos(id));
		}
		return bad.length ? F(bad.join('; '), 'frontend/heroPosition.ts, dom.ts data-gpe-hero-pos') : P(getHeroPos(id) ? 'this game has a place of its own' : 'this game shows Steam’s place');
	},
});

/** Breaks: `linkfile`, `linkicon`. Nothing is started: a link of ours to a file that is not there, then to one every Windows has (only its icon is read). */
register({
	id: 'links.file',
	group: 'game page',
	title: 'A link can start a program, and links have their icons',
	run: async () => {
		const bad: string[] = [];
		const reads: Array<[string, string | null]> = [
			['C:\\Mod Tools\\MO2.exe', '"C:\\Mod Tools\\MO2.exe"'],
			['"D:/a b/run.bat" -x "1 2"', '"D:\\a b\\run.bat" -x "1 2"'],
			['C:\\Mod Tools\\MO2.exe --game Skyrim', '"C:\\Mod Tools\\MO2.exe" --game Skyrim'],
			['C:\\bad|name.exe', null],
			['"notepad"', null],
		];
		for (const [typed, want] of reads) if (readLink(typed) !== want) bad.push(`${typed} is read as ${readLink(typed)}`);
		if (programOf('https://example.com/a.exe') || !programOf(reads[0][1]!)) bad.push('programs and web addresses are mixed up');
		const name = 'Nativefier Test Link';
		try {
			await backend.save_preset(name, '"C:\\gpe-not-there\\none.exe"', false);
			const r = asJson<{ ok: boolean; error?: string }>(await backend.open_link_file(name, false));
			if (r.ok || !/gone/.test(r.error ?? '')) bad.push(`a program that is gone answers ${JSON.stringify(r)}`);
			await backend.save_preset(name, '"C:\\Windows\\notepad.exe"', false);
			if (!(await backend.link_file_icon(name)).startsWith('iVBOR')) bad.push('no icon is read from a program');
		} finally {
			await backend.delete_preset(name);
		}
		const box = getLibraryDocument().querySelector('.gpe-grid');
		const n = box?.querySelectorAll('.gpe-cell').length ?? 0;
		const was = localStorage.getItem('gpe-link-icons');
		try {
			// off and on for a moment, whatever is set: they are off for most people
			for (const on of n ? [false, true] : []) {
				if (getLinkIcons() !== on) setLinkIcons(on);
				refreshCurrentPage();
				const count = (): number => getLibraryDocument().querySelectorAll('.gpe-grid .gpe-li').length;
				for (let i = 0; i < 30 && (i < 3 || (on ? count() < n : count() > 0)); i++) await wait(100); // the page is drawn anew
				const icons = count();
				if (on ? icons < n : icons) bad.push(on ? `${icons} of ${n} links have room for an icon` : 'links have icons although they are off');
			}
		} finally {
			if (localStorage.getItem('gpe-link-icons') !== was) {
				if (was === null) localStorage.removeItem('gpe-link-icons');
				else localStorage.setItem('gpe-link-icons', was);
				refreshCurrentPage();
			}
		}
		return bad.length ? F(bad.join('; '), 'frontend/presetStore.ts readLink, backend/linkprog.lua, frontend/linkIcon.tsx') : P(n ? `${n} links on this page, icons come and go` : 'no links on the open page: icons not tried');
	},
});

/** Break: `hdrcap`. The height is only tried on for a moment. */
register({
	id: 'page.header',
	group: 'game page',
	title: 'The header of a game page takes the height that is set',
	run: async () => {
		const d = getLibraryDocument();
		const root = d.documentElement;
		const e = [...d.querySelectorAll<HTMLElement>(`${steamSel('topCap', 'TopCapsule')}:not([data-gpe-probe])`)].find((x) => x.offsetWidth);
		if (!e) return S('no game page is open');
		const said: string[] = [];
		try {
			pauseCosts(true);
			root.setAttribute('data-gpe-hdr', '1');
			for (const k of [0.6, 1.5]) {
				fitHeader(d, k);
				const { steam } = headerSizes(d);
				const set = parseFloat(root.style.getPropertyValue('--gpe-hdr-h'));
				if (set === steam) return S(`${Math.round(steam)} px, the theme keeps its page at fixed places`);
				const want = headerHeight(steam, k, d.defaultView!.innerHeight);
				// Steam moves to a new height
				for (let i = 0; i < 15 && Math.abs(e.getBoundingClientRect().height - want) > 3; i++) await new Promise((r) => setTimeout(r, 100));
				const box = e.getBoundingClientRect();
				if (Math.abs(want - box.height) > 3) return F(`${Math.round(box.height)} px high instead of ${Math.round(want)}`, 'frontend/pageFlags.ts fitHeader, dom.ts data-gpe-hdr');
				const low = Math.max(0, ...[...e.querySelectorAll('img')].map((i) => i.getBoundingClientRect()).filter((r) => r.width > box.width * 0.8).map((r) => r.bottom - box.top));
				if (low && low < box.height * 0.95) return F(`the picture ends ${Math.round(box.height - low)} px above the end of the header`, 'frontend/pageFlags.ts fitHeader');
				said.push(`${k * 100} % is ${Math.round(box.height)} px`);
			}
			return P(`${Math.round(headerSizes(d).steam)} px, ${said.join(', ')}`);
		} finally {
			updatePageFlags();
			pauseCosts(false);
		}
	},
});

/** Break: `achfit` (reload the page after it). */
register({
	id: 'page.achfit',
	group: 'game page',
	title: 'The row of achievement icons stays inside its box',
	run: () => {
		const cells = [...getLibraryDocument().querySelectorAll<HTMLElement>('.gpe-host .gpe-achcell')].filter((e) => e.offsetWidth);
		if (!cells.length) return S('no page with our achievement icons is open');
		const over = Math.max(...cells.map((c) => c.closest('.gpe-host')!).map((h) => Math.max(...[...h.querySelectorAll<HTMLElement>('.gpe-achcell')].map((c) => (c.closest('.gpe-achcell')!.parentElement!.parentElement!.lastElementChild as HTMLElement).getBoundingClientRect().right)) - h.getBoundingClientRect().right));
		return over > 1 ? F(`${Math.round(over)} px over the edge`, 'frontend/achievementsPanel.tsx Strip') : P(`${cells.length} icons`);
	},
});

/** Reads what the settings window put into the page, touches nothing. Break: `pagelook`, `playblue` (then the theme is read again). */
register({
	id: 'ui.page.look',
	group: 'library',
	title: 'The small page in the settings wears the look of Steam’s page',
	run: () => {
		const d = getLibraryDocument();
		const p = pageParts(d);
		if (!p.box || !p.title) return S('no game page is open');
		applyTheme(d);
		const words = d.getElementById('gpe-theme')?.textContent ?? '';
		const words2 = /--pg-play: ([^;]+)/.exec(words)?.[1];
		// `Green` asked here again: the break switches the reader's own question off
		const start = !p.play || !!p.play.closest(steamSel('playBtn', 'Green'));
		if (!start && words2 && words2.includes(d.defaultView!.getComputedStyle(p.play!).backgroundImage.slice(0, 60))) return F('Play in the small page wears the colour of Install', 'frontend/pageLook.ts canPlay');
		const none = (['box', 'play', 'row', 'title'] as const).filter((k) => p[k] && !(k === 'play' && !canPlay(p.play!)) && !words.includes(`--pg-${k}: `));
		if (none.length) return F(`not copied: ${none.join(', ')}`, 'frontend/pageLook.ts');
		const lost = (['play', 'row'] as const).filter((k) => !p[k]);
		return lost.length ? F(`not found on Steam's page: ${lost.join(', ')}`, 'frontend/pageLook.ts pageParts') : P('boxes, titles, Play button and links row');
	},
});
