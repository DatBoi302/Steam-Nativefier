import { asJson } from '../../bridge';
import { askBrowser, closeStoreBrowser, isStoreBrowserOpen, openStoreBrowser, storeBrowserNav, storeBrowserState } from '../../storeBrowser';
import { getLibraryDocument } from '../../dom';
import { getAccounts } from '../../accounts';
import { SESSION_COOKIES } from '../../storeSignIn';
import { register } from '../runner';
import { F, I, P, S, W, type Result } from '../types';

declare const backend: any;
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const status = async (): Promise<any> => asJson<any>(await backend.storebrowser_status());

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
			shop_signed_in: names, plugin_signed_in: accounts ? { epic: accounts.epic?.signedIn, gog: accounts.gog?.signedIn, itch: accounts.itch?.signedIn } : null,
		};
		if (after.probe?.webviewProcesses || after.probe?.helperProcesses) return F(`left running after close: ${after.probe.webviewProcesses} browser processes, ${after.probe.helperProcesses} helper`, 'vendor/webview2/gpe_browser.cs Quit(), the job object', data);
		if (!loaded) return W('opened, but the page did not finish loading in 20 s', 'network or the shop’s bot check', data);
		if (!during.probe?.webviewProcesses) return W('opened, but no browser process of ours was seen (the check may be blind)', 'backend/storebrowser.lua status probe', data);
		return P(`opened in ${opened} ms, page loaded, closed with nothing left (${during.probe.webviewProcesses} processes while open)`, data);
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
		if (s.last_error) return W(`the helper logged a problem: ${s.last_error}`, '<data>/store_browser/browser.log', data);
		return I(s.installed ? `profile ${mb} MB (cookies of the shops, kept for the next visit)` : 'no profile yet', data);
	},
});

register({
	id: 'sb.cover',
	group: 'store browser',
	title: 'The store view steps aside for our dialogs and returns',
	limitMs: 60_000,
	run: async (): Promise<Result> => {
		if (isStoreBrowserOpen()) return S('the store browser is open now (it is not closed under the user)');
		const s0 = await status();
		if (!s0.installed && !s0.csc) return S('no compiler: the browser cannot be built here');
		const r = await openStoreBrowser('itch', 'https://itch.io/');
		if (!r.ok) return W(`did not open: ${r.reason}`, 'backend/storebrowser.lua', { reason: r.reason });
		const doc = getLibraryDocument();
		const until = async (f: () => boolean, ms = 4000): Promise<boolean> => {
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
			if (!up) return W('the view was never shown', 'gpe_browser.cs Place, storeBrowser.tsx sync', data);
			if (!hidden) return F('the store view stayed on top of a dialog of ours', 'frontend/storeBrowser.tsx covered()', data);
			if (!back) return F('the store view did not come back after the dialog closed', 'frontend/storeBrowser.tsx sync()', data);
			return P('hid under a dialog and came back', data);
		} finally {
			layer?.remove();
			closeStoreBrowser();
		}
	},
});
