import { BAR_ICON, fillBarButton } from '../../storeBar';
import { asJson } from '../../bridge';
import { askBrowser, browserGo, closeStoreBrowser, isStoreBrowserOpen, openStoreBrowser, sendToBrowser, storeAddress, storeBrowserNav, storeBrowserRect, storeBrowserState, storeBrowserWhere } from '../../storeBrowser';
import { getLibraryDocument } from '../../dom';
import { getItchDark, setStoreZoom } from '../../prefs';
import { breaks } from '../breaks';
import { getAccounts } from '../../accounts';
import { closeSignIn, openSignIn, SESSION_COOKIES, signInLog } from '../../storeSignIn';
import { lastStorefrontFallback, lastStorefrontShow, openStorefront } from '../../storefront';
import { getCurrentPath, goQuietly, refreshCurrentPage } from '../../pageWatcher';
import { isLabel } from '../../steamText';
import { register } from '../runner';
import { F, I, P, S, W, type Ctx, type Result } from '../types';

declare const backend: any;
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const status = async (): Promise<any> => asJson<any>(await backend.storebrowser_status());

/** Run diagnostics has a window of its own in front of everything, and the shop rightly stays hidden under it: here it shrinks to a strip in Steam's top bar. */
export async function docked<T>(f: () => Promise<T>): Promise<T> {
	const own = getLibraryDocument().querySelector('body > [data-gpe-diag]');
	own?.classList.add('gpe-dg-dock');
	try {
		return await f();
	} finally {
		own?.classList.remove('gpe-dg-dock');
	}
}

/** Steam's page counts as hidden while another window covers all of Steam (or the screen is off): the shop's window rightly stays away then, so there is nothing to see. */
const outOfSight = (): Result | null => (getLibraryDocument().hidden ? S('another window covers all of Steam (or the screen is off), so the store view stays hidden: run it again with Steam in sight') : null);

/** The store browser (storeBrowser.tsx, backend/storebrowser.lua, vendor/webview2): what it is made of, that it opens and closes cleanly, what it leaves behind. */
register({
	id: 'sb.parts',
	group: 'store browser',
	title: 'WebView2 runtime, pinned files and compiler are there',
	limitMs: 40_000,
	run: async (): Promise<Result> => {
		const s = await status();
		if (s.ok === false) return F('the store browser cannot report', 'backend/storebrowser.lua', s);
		const data = { sdk: s.version, pinned_files: s.pinned, installed: s.installed, csc: s.csc, runtime: s.probe?.runtime ?? '' };
		if (!s.pinned) return F('this build carries no browser files', 'scripts/pack-webview2.mjs, vendor/webview2', data);
		if (!s.csc && !s.installed) return W('no C# compiler and the helper was never built: shops open in Steam’s own browser', 'backend/storebrowser.lua (needs .NET Framework 4 csc.exe)', data);
		if (!s.installed) return I('not built yet (built the first time a shop opens)', data);
		const bad: string[] = s.probe?.badPins ?? [];
		if (bad.length) return F(`files differ from their pins: ${bad.join(', ')}`, 'vendor/webview2/PINS.txt, the installed copy in <plugin>/webview2', data);
		if (!s.probe?.runtime) return W('the WebView2 runtime (part of Edge) is not installed: shops open in Steam’s own browser', 'install the Evergreen WebView2 runtime', data);
		return P(`runtime ${s.probe.runtime}, SDK ${s.version}, ${s.pinned} files match their pins`, data);
	},
});

register({
	id: 'sb.roundtrip',
	group: 'store browser',
	title: 'The store browser opens, answers, and closes with nothing left',
	limitMs: 60_000,
	run: async (): Promise<Result> => {
		if (isStoreBrowserOpen()) return S('the store browser is open now (it is not closed under the user)');
		const before = await status();
		if (!before.installed && !before.csc) return S('no compiler: the browser cannot be built here');
		const t0 = Date.now();
		const r = await openStoreBrowser('itch', 'https://itch.io/');
		if (!r.ok) return W(`did not open: ${r.reason}`, 'backend/storebrowser.lua, <data>/store_browser/browser.log', { reason: r.reason });
		const opened = Date.now() - t0;
		let loaded = false;
		for (let i = 0; i < 40 && !loaded; i++) {
			await wait(500);
			loaded = !storeBrowserNav().loading && !!storeBrowserNav().title;
		}
		// itch.io's own dark theme, on and off, and back to what the user has
		const light = await askBrowser({ t: 'dark', on: false });
		const dark = await askBrowser({ t: 'dark', on: !breaks.stores });
		await askBrowser({ t: 'dark', on: getItchDark() });
		const wrong = ([['celeste classic', 'itch', 'https://itch.io/search?q=celeste%20classic'], ['gog.com/en/game/tyrian_2000', 'itch', 'https://gog.com/en/game/tyrian_2000'], ['Mr. Robot', 'gog', 'https://www.gog.com/en/games?query=Mr.%20Robot'], ['evil.example/x', 'epic', 'https://store.epicgames.com/en-US/browse?sortBy=relevancy&q=evil.example%2Fx'], [' ', 'gog', '']] as const).filter(([t, s, u]) => storeAddress(t, s) !== (breaks.stores ? '' : u)).map(([t]) => t);
		// the other two in the same view: the browser is the same, but each shop has its own bot check and has refused us before
		const shops: Record<string, { ms: number; title: string }> = { itch: { ms: Date.now() - t0 - opened, title: storeBrowserNav().title } };
		for (const [id, url, host] of [['gog', 'https://www.gog.com/', 'gog.com'], ['epic', 'https://store.epicgames.com/', 'epicgames.com']] as const) {
			const t = Date.now();
			browserGo(url);
			const there = (): boolean => storeBrowserNav().url.includes(host) && !storeBrowserNav().loading && !!storeBrowserNav().title;
			for (let i = 0; i < 60 && !there(); i++) await wait(200);
			if (there()) await wait(600); // a bot check replaces the title a moment after the load
			shops[id] = { ms: Date.now() - t, title: there() ? storeBrowserNav().title : '' };
		}
		const during = await status();
		const names: Record<string, boolean> = {};
		for (const [id, url] of [['epic', 'https://store.epicgames.com/'], ['gog', 'https://www.gog.com/'], ['itch', 'https://itch.io/']] as const) {
			const c = await askBrowser({ t: 'cookies', url });
			names[id] = !!c?.names?.some((n: string) => SESSION_COOKIES[id].test(n)); // cookie NAMES only, never values
		}
		closeStoreBrowser();
		let after = await status();
		for (let i = 0; i < 12 && (after.probe?.webviewProcesses || after.probe?.helperProcesses); i++) {
			await wait(500);
			after = await status();
		}
		const accounts = getAccounts();
		const data = {
			open_ms: opened, page_loaded: loaded, title: storeBrowserNav().title,
			processes_while_open: during.probe?.webviewProcesses, helper_while_open: during.probe?.helperProcesses,
			processes_after_close: after.probe?.webviewProcesses, helper_after_close: after.probe?.helperProcesses,
			dark: { light, dark }, shops, shop_signed_in: names, plugin_signed_in: accounts ? { epic: accounts.epic?.signedIn, gog: accounts.gog?.signedIn, itch: accounts.itch?.signedIn } : null,
		};
		if (after.probe?.webviewProcesses || after.probe?.helperProcesses) return F(`left running after close: ${after.probe.webviewProcesses} browser processes, ${after.probe.helperProcesses} helper`, 'vendor/webview2/gpe_browser.cs Quit(), the job object', data);
		if (!loaded) return W('opened, but the page did not finish loading in 20 s', 'network or the shop’s bot check', data);
		const stuck = Object.entries(shops).filter(([, x]) => !x.title || /just a moment|one more step|attention required|access denied|captcha/i.test(x.title)).map(([id, x]) => `${id} (${x.title || 'did not load in 12 s'})`);
		if (stuck.length) return W(`these shops did not get past their front door: ${stuck.join(', ')}`, 'the shop’s bot check or the network; vendor/webview2/gpe_browser.cs (user agent, profile)', data);
		if (wrong.length) return F(`the search box of the bar goes to the wrong place for: ${wrong.join(', ')}`, 'frontend/storeBrowser.tsx storeAddress', data);
		if (!dark?.now || !light || light.now || light.color === dark.color) return W('dark itch.io does nothing: the site changed its own dark theme, or the browser helper did not switch it', 'vendor/webview2/gpe_browser.cs DARK (class dark_theme on the body)', data);
		if (!during.probe?.webviewProcesses) return W('opened, but no browser process of ours was seen (the check may be blind)', 'backend/storebrowser.lua status probe', data);
		return P(`opened in ${opened} ms, itch.io, GOG and Epic loaded, closed with nothing left (${during.probe.webviewProcesses} processes while open)`, data);
	},
});

register({
	id: 'sb.manners',
	group: 'store browser',
	title: 'The store browser starts without holding the plugin up, keeps its zoom, and rests while out of sight',
	limitMs: 40_000,
	run: async (): Promise<Result> => {
		if (isStoreBrowserOpen()) return S('the store browser is open now (it is not closed under the user)');
		if (outOfSight()) return outOfSight()!;
		const before = localStorage.getItem('gpe-store-zoom');
		const bad: string[] = [];
		const data: Record<string, unknown> = {};
		setStoreZoom(1.1);
		try {
			const open = openStoreBrowser('itch', 'https://itch.io/');
			// how long the plugin's back end keeps another question waiting meanwhile
			let held = 0;
			let there = false;
			void open.finally(() => (there = true));
			while (!there) {
				const t = Date.now();
				await backend.list_presets();
				held = Math.max(held, Date.now() - t + (breaks.storewait ? 1000 : 0));
				await wait(40);
			}
			data.held_ms = held;
			const r = await open;
			if (!r.ok) return W(`did not open: ${r.reason}`, 'sb.roundtrip says more', data);
			const look = async (ok: (w: any) => boolean, ms: number): Promise<any> => {
				let w: any = null;
				for (const end = Date.now() + ms; Date.now() < end; await wait(200)) if ((w = await askBrowser({ t: 'where' })) && ok(w)) break;
				return w;
			};
			const a = await look((w) => w.visible, 9000);
			data.zoom = a?.zoom;
			if (!a?.visible) return W('the shop did not come into view', 'sb.placement says more', data);
			if (Math.abs(a.zoom - 1.1) > 0.01) bad.push(`the zoom is ${a.zoom}, not the 1.1 that was kept`);
			sendToBrowser({ t: 'hide', soon: !breaks.storerest });
			const b = await look((w) => w.resting, 5000);
			if (!b?.resting) bad.push('out of sight it goes on working');
			sendToBrowser({ t: 'show' });
			const c = await look((w) => w.visible && !w.resting, 3000);
			if (!c?.visible || c.resting) bad.push('it does not wake up when it is shown again');
			if (held > 600) bad.push(`the plugin answered nothing for ${held} ms while the browser started (right after an update that is the helper being built, once)`);
		} finally {
			closeStoreBrowser();
			if (before === null) localStorage.removeItem('gpe-store-zoom');
			else localStorage.setItem('gpe-store-zoom', before);
			// the next check counts what is left running
			for (let i = 0; i < 12; i++) {
				const p = (await status()).probe;
				if (!p?.helperProcesses && !p?.webviewProcesses) break;
				await wait(500);
			}
		}
		return bad.length ? F(bad.join('; '), 'vendor/webview2/gpe_browser.cs Rest / Wake / zoom, backend/storebrowser.lua start', data) : P(`others waited ${data.held_ms} ms at most, zoom kept, rests and wakes`, data);
	},
});

register({
	id: 'sb.orphans',
	group: 'store browser',
	title: 'No store browser process runs while it is closed',
	limitMs: 40_000,
	run: async (): Promise<Result> => {
		if (isStoreBrowserOpen()) return S('the store browser is open now');
		const s = await status();
		if (!s.installed) return I('never built, nothing can be left');
		const web = s.probe?.webviewProcesses ?? -1;
		const helper = s.probe?.helperProcesses ?? -1;
		if (web < 0) return W('the process probe did not answer', 'backend/storebrowser.lua status', s);
		if (web || helper) return F(`${web} browser processes and ${helper} helper left over with the panel closed`, 'a helper was killed or crashed: call backend.storebrowser_stop (the plugin also ends it at start)', { web, helper, pids: s.probe?.pids });
		return P('nothing of ours is running', { web, helper });
	},
});

register({
	id: 'sb.profile',
	group: 'store browser',
	title: 'The browser profile and the last helper error',
	limitMs: 40_000,
	run: async (): Promise<Result> => {
		const s = await status();
		const mb = Math.round(((s.probe?.profileBytes ?? 0) / 1048576) * 10) / 10;
		const data = { profile_mb: mb, last_error: s.last_error };
		// a failure the fallback check simulated on purpose is not a problem of this PC
		if (s.last_error && !/\(simulated\)/.test(s.last_error)) return W(`the helper logged a problem: ${s.last_error}`, '<data>/store_browser/browser.log', data);
		return I(s.installed ? `profile ${mb} MB (cookies of the shops, kept for the next visit)` : 'no profile yet', data);
	},
});

/**
 * One opened shop for three checks: does it lie over its panel, does it step aside for a dialog, does the Library tab close it? Each used to open a shop of its own.
 * The last one opens it a second time, as it has to be closed in two ways.
 */
type Tour = Record<'placement' | 'cover' | 'leave', Result>;
const tour = (c: Ctx): Promise<Tour> =>
	(c.shared.shopTour ??= docked(async (): Promise<Tour> => {
		const all = (r: Result): Tour => ({ placement: r, cover: r, leave: r });
		if (isStoreBrowserOpen()) return all(S('the store browser is open now (it is not closed under the user)'));
		const s0 = await status();
		if (!s0.installed && !s0.csc) return all(S('no compiler: the browser cannot be built here'));
		const r = await openStoreBrowser('itch', 'https://itch.io/');
		if (!r.ok) return all(W(`did not open: ${r.reason}`, 'backend/storebrowser.lua, <data>/store_browser/browser.log', { reason: r.reason }));
		// one that throws must not take the others with it
		const safe = (f: () => Promise<Result>): Promise<Result> => f().catch((e) => F('the check itself threw: ' + String(e?.message ?? e), 'diag/checks/storebrowser.ts'));
		try {
			return { placement: outOfSight() ?? (await safe(placement)), cover: outOfSight() ?? (await safe(cover)), leave: await safe(leave) };
		} finally {
			if (isStoreBrowserOpen()) closeStoreBrowser();
		}
	}));

async function placement(): Promise<Result> {
	const t0 = Date.now();
	let w: Record<string, number | boolean> | null = null;
	// hidden: 5 s to appear; no answer at all: 15 s, as the helper may still be connecting (an unanswered question alone takes 5 s)
	while (Date.now() - t0 < (w ? 5000 : 15_000)) {
		await wait(250);
		w = await storeBrowserWhere();
		if (w?.visible) break;
	}
	if (!w) return W('the helper did not say where its window is', 'vendor/webview2/gpe_browser.cs "where", store_browser/browser.log', { state: storeBrowserState() });
	if (!w.visible) return outOfSight() ?? W('the view was not shown, so its place cannot be checked', 'gpe_browser.cs Place', { where: w, state: storeBrowserState() });
	const panel = storeBrowserRect();
	if (!panel) return W('the panel has no area', 'frontend/storeBrowser.tsx rectOf');
	const k = Number(w.scale) || 1;
	// the helper puts its window at Steam's client origin + the panel's rectangle (times its correction); allow 2 px for rounding
	const want = { x: Number(w.ownerX) + Math.round(panel.x * k), y: Number(w.ownerY) + Math.round(panel.y * k), w: Math.round(panel.w * k), h: Math.round(panel.h * k) };
	const off = { x: Number(w.x) - want.x, y: Number(w.y) - want.y, w: Number(w.w) - want.w, h: Number(w.h) - want.h };
	const data = { where: w, want, off, panel };
	const inside = Number(w.x) >= Number(w.ownerX) - 2 && Number(w.y) >= Number(w.ownerY) - 2 && Number(w.x) + Number(w.w) <= Number(w.ownerX) + Number(w.ownerW) + 2 && Number(w.y) + Number(w.h) <= Number(w.ownerY) + Number(w.ownerH) + 2;
	if (Object.values(off).some((d) => Math.abs(d) > 2)) return F(`the store view is off its panel by ${off.x}, ${off.y} (position) and ${off.w}, ${off.h} (size) pixels`, 'vendor/webview2/gpe_browser.cs PlaceInner (the scale), frontend/storeBrowser.tsx rectOf', data);
	if (!inside) return F('the store view reaches outside Steam’s window', 'vendor/webview2/gpe_browser.cs PlaceInner', data);
	return P(`over its panel to within 2 px (Steam's window is ${w.ownerW} x ${w.ownerH} px at ${w.dpi} dpi, correction x${k})`, data);
}

async function cover(): Promise<Result> {
	const doc = getLibraryDocument();
	const until = async (f: () => boolean, ms = 8000): Promise<boolean> => {
		for (let t = 0; t < ms && !f(); t += 200) await wait(200);
		return f();
	};
	let layer: HTMLElement | null = null;
	try {
		const up = await until(() => storeBrowserState().helperVisible);
		layer = doc.createElement('div'); // a dialog of ours: a big fixed layer, like Settings (.gpe-sw)
		layer.style.cssText = 'position:fixed;inset:0;z-index:2400;background:rgba(0,0,0,.5)';
		doc.body.appendChild(layer);
		const hidden = await until(() => !storeBrowserState().helperVisible);
		layer.remove();
		layer = null;
		const back = await until(() => storeBrowserState().helperVisible);
		const data = { shown_first: up, hidden_under_dialog: hidden, shown_again: back, state: storeBrowserState() };
		if (!up || (hidden && !back)) {
			const gone = outOfSight(); // covered while we were looking
			if (gone) return gone;
		}
		if (!up) return W('the view was never shown', 'gpe_browser.cs Place, storeBrowser.tsx sync', data);
		if (!hidden) return F('the store view stayed on top of a dialog of ours', 'frontend/storeBrowser.tsx covered()', data);
		if (!back) return F('the store view did not come back after the dialog closed', 'frontend/storeBrowser.tsx sync()', data);
		return P('hid under a dialog and came back', data);
	} finally {
		layer?.remove();
	}
}

async function leave(): Promise<Result> {
	const gone = async (): Promise<boolean> => {
		for (let t = 0; t < 3000 && isStoreBrowserOpen(); t += 100) await wait(100);
		return !isStoreBrowserOpen();
	};
	const nav = goQuietly;
	let from = '';
	try {
		from = getCurrentPath();
		// the tab itself: the topmost leaf with Steam's word for Library (the panel and the game list are below it)
		const tab = Array.from(getLibraryDocument().querySelectorAll('div'))
			.filter((e) => !e.childElementCount && isLabel(e, 'libraryTab') && !e.closest('.gpe-store-host') && e.getBoundingClientRect().height > 0)
			.sort((x, y) => x.getBoundingClientRect().top - y.getBoundingClientRect().top)[0];
		if (!tab) return F('Steam’s Library tab was not found, so a click on it cannot close the shop', 'frontend/steamText.ts libraryTab, frontend/storeBrowser.tsx onTabClick');
		tab.click();
		const byTab = await gone();
		if (!byTab) return F('the store view stayed over the library after a click on Steam’s Library tab', 'frontend/storeBrowser.tsx onTabClick', { by_tab: byTab });
		// a second page asked for while the shop still starts takes the first one's place
		const first = openStoreBrowser('itch', 'https://itch.io/');
		await wait(20);
		const second = await openStoreBrowser('itch', 'https://itch.io/games');
		const b = await first;
		for (let t = 0; b.ok && t < 10_000 && storeBrowserNav().loading; t += 100) await wait(100); // what the browser itself says it shows
		if (!second.ok || b.reason === 'closed' || (b.ok && !storeBrowserNav().url.includes('/games'))) return F('a page asked for while the shop starts is lost', 'frontend/storeBrowser.tsx openStoreBrowser', { first: b, second });
		if (!b.ok) return W(`did not open again: ${b.reason}`, 'backend/storebrowser.lua', { by_tab: byTab, reason: b.reason });
		nav(from === '/library/collections' ? '/library/home' : '/library/collections');
		const byRoute = await gone();
		const data = { by_tab: byTab, by_route: byRoute };
		return byRoute ? P('closed by the Library tab and by a page change', data) : F('the store view stayed over another Steam page', 'frontend/storeBrowser.tsx onLeave', data);
	} finally {
		if (isStoreBrowserOpen()) closeStoreBrowser();
		if (from && getCurrentPath() !== from) nav(from);
	}
}

register({
	id: 'sb.cover',
	group: 'store browser',
	title: 'The store view steps aside for our dialogs and returns',
	limitMs: 120_000,
	run: async (c) => (await tour(c)).cover,
});

register({
	id: 'sb.leave',
	group: 'store browser',
	title: 'The Library tab and other Steam pages close the store view',
	limitMs: 120_000,
	run: async (c) => (await tour(c)).leave,
});

register({
	id: 'sb.signin',
	group: 'store browser',
	title: 'Signing in offers its ways, and a freshly started store browser hears the answer',
	limitMs: 60_000,
	run: async (): Promise<Result> => {
		if (isStoreBrowserOpen()) return S('the store browser is in use');
		const doc = getLibraryDocument();
		const from = getCurrentPath();
		try {
			const ways: Record<string, number> = {};
			for (const s of ['itch', 'xbox'] as const) {
				openSignIn(s);
				await wait(400);
				ways[s] = doc.querySelectorAll('.gpe-signin-way').length;
				if (s === 'itch') {
					refreshCurrentPage(); // what new achievements or a setting do in the background
					await wait(1600);
					if (!doc.querySelector('.gpe-signin')) return F('the sign-in closes by itself when the page behind it is drawn again', 'frontend/storeSignIn.tsx onNavigate');
				}
				closeSignIn();
			}
			if (ways.itch !== 3 || ways.xbox !== 2) return F('the sign-in does not offer its ways', 'frontend/storeSignIn.tsx phase choose', { ways });
			const had = signInLog().length;
			const news = (what: string): boolean => signInLog().slice(had).some((l) => l.includes(what));
			openSignIn('xbox', 'here');
			for (let t = 0; t < 20_000 && !news('store browser'); t += 200) await wait(200);
			if (!news('store browser open')) return W('the store browser did not start', 'backend/storebrowser.lua', { log: signInLog().slice(had) });
			await wait(500);
			browserGo('http://localhost:17854/?code=diag&state=of-another'); // caught by the helper; the wrong state keeps it from being used
			for (let t = 0; t < 6000 && !news('not for this sign-in'); t += 200) await wait(200);
			return news('not for this sign-in') ? P('every way is offered, and the answer arrives', { ways }) : F('the answer of a store is not heard: a click on the account seems to do nothing', 'frontend/storeSignIn.tsx signInInBrowser look, vendor/webview2/gpe_browser.cs NavigationStarting', { log: signInLog().slice(had) });
		} finally {
			closeSignIn();
			if (isStoreBrowserOpen()) closeStoreBrowser();
			if (from && getCurrentPath() !== from) goQuietly(from);
		}
	},
});

register({
	id: 'sb.fallbacks',
	group: 'store browser',
	title: 'When the store browser cannot start, the shop opens in Steam’s own view with one line why',
	limitMs: 60_000,
	run: async (): Promise<Result> => {
		if (isStoreBrowserOpen()) return S('the store browser is open now (it is not closed under the user)');
		const sb = (globalThis as any).__gpeStoreBrowser;
		if (typeof sb?.force !== 'function') return F('the debug switch __gpeStoreBrowser.force is missing', 'frontend/storeBrowser.tsx');
		// each case is made to fail through the helper's real branch: no compiler (backend install), no WebView2 runtime (the helper's own start-up check), a helper that cannot be started
		const cases: Array<[string, RegExp]> = [['noCsc', /csc\.exe|compiler/i], ['noRuntime', /runtime is missing/i], ['startFail', /could not be started/i]];
		const g = globalThis as any;
		const seen: Record<string, unknown> = {};
		const bad: string[] = [];
		if (typeof g.MainWindowBrowserManager?.ShowURL !== 'function') return F('MainWindowBrowserManager.ShowURL is missing', 'frontend/storefront.ts show()');
		try {
			for (const [mode, expect] of cases) {
				sb.force(mode);
				const before = lastStorefrontFallback()?.at ?? 0;
				await openStorefront('itch', 'https://itch.io/');
				const fb = lastStorefrontFallback();
				// the address handed to Steam's own view for THIS case (a page left over from an earlier case cannot pass for it), then that view really there
				const sh = lastStorefrontShow();
				const url = sh && sh.at >= before && sh.url.includes('itch.io') ? sh.url : '';
				let live = '';
				for (let i = 0; i < 20 && !live.includes('itch.io'); i++) {
					await wait(250);
					live = String(g.MainWindowBrowserManager?.m_URL ?? '');
				}
				const row = { reason: fb && fb.at > before ? fb.why : null, steam_view_url: url, view_now: live, panel_open: isStoreBrowserOpen() };
				seen[mode] = row;
				if (!row.reason) bad.push(`${mode}: the browser did not fail (no fallback line)`);
				else if (!expect.test(row.reason)) bad.push(`${mode}: the line says "${row.reason}"`);
				if (row.reason && !url) bad.push(`${mode}: the shop was not handed to Steam's own view`);
				else if (row.reason && !live.includes('itch.io')) bad.push(`${mode}: Steam's own view does not show the shop`);
				if (row.panel_open) bad.push(`${mode}: the panel was left open`);
				if (isStoreBrowserOpen()) closeStoreBrowser();
			}
		} finally {
			sb.force('');
			if (isStoreBrowserOpen()) closeStoreBrowser();
		}
		return bad.length ? F(bad.join('; '), 'frontend/storeBrowser.tsx openStoreBrowser, frontend/storefront.ts openStorefront, backend/storebrowser.lua start (the sim switch)', seen) : P('no compiler, no runtime and a helper that cannot start each opened Steam’s own view with one line why', seen);
	},
});

register({
	id: 'sb.placement',
	group: 'store browser',
	title: 'The store view sits exactly over its panel (also with Steam’s own zoom)',
	limitMs: 120_000,
	run: async (c) => (await tour(c)).placement,
});

register({
	id: 'sb.steambrew',
	group: 'store browser',
	title: 'Installing Millennium themes and plugins',
	run: async (): Promise<Result> => {
		const g = globalThis as any;
		const ffi = g.MILLENNIUM_API?.ffi;
		if (typeof ffi !== 'function') return F('Millennium offers no ffi to the plugin', 'frontend/homebrew.ts coreFn');
		const names = ['Core_InstallTheme', 'Core_InstallPlugin', 'Core_UninstallTheme', 'Core_UninstallPlugin', 'Core_FindAllThemes', 'Core_FindAllPlugins', 'Core_ChangePluginStatus'];
		const missing = names.filter((n) => {
			try {
				return typeof ffi('core', n) !== 'function';
			} catch {
				return true;
			}
		});
		if (missing.length) return F(`Millennium has no: ${missing.join(', ')}`, 'frontend/homebrew.ts: Millennium renamed its core functions', { missing });
		const list = await ffi('core', 'Core_FindAllThemes')();
		const plugins = await ffi('core', 'Core_FindAllPlugins')();
		const arr = (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : v);
		if (!Array.isArray(arr(list)) || !Array.isArray(arr(plugins))) return F('Core_FindAllThemes / Core_FindAllPlugins no longer answer a list', 'frontend/homebrew.ts installedThemes / installedPlugins');
		// the button itself, on a loose element: this never leads the user to a web page (the page has its own window now, homebrew.ts).
		// A press is a click only when its target is still there at the release: the same content must not be written again
		const b = getLibraryDocument().createElement('button');
		fillBarButton(b, BAR_ICON.get, 'Install');
		const first = b.firstChild;
		fillBarButton(b, BAR_ICON.get, 'Install');
		const data = { functions: names.length, themes: (arr(list) as unknown[]).length, plugins: (arr(plugins) as unknown[]).length };
		if (b.textContent !== 'Install' || !first) return F('the button is not drawn', 'frontend/storeBar.ts fillBarButton', data);
		if (b.firstChild !== first) return F('the button redraws itself all the time: clicks on it get lost', 'frontend/storeBar.ts fillBarButton', data);
		return P(`${names.length} Millennium install functions are there, the button stands still`, data);
	},
});
