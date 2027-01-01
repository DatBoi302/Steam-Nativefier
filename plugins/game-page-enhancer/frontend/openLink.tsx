import { asJson } from './bridge';
import { showCursorMenu } from './cursorMenu';
import { isShortcutApp } from './matchStore';
import { getCurrentAppid } from './pageWatcher';
import { linkHandlingFor } from './prefs';

/**
 * Shared link-opening logic for every button in this plugin.
 *
 * History (see dev notes): opening links through `BrowserView`/`CreatePopup` was dropped (storeSignIn.tsx shows a working view);
 * `SteamClient.URL.ExecuteSteamURL("steam://...")` does (in-window nav), and
 * `window.open(url, ...)` from the library window opens a tab in the MAIN
 * Steam window (log: `pathname -> /browser/`) -- that is what "open in Steam"
 * means for an arbitrary web page. `SteamClient.WebChat.OpenURLInClient` does
 * not exist in this client build, and middle-click doesn't reach our handlers
 * the way it does on web pages, so the interaction model is now:
 *   left-click  = the user's chosen default (Steam or browser; a setting)
 *   right-click = a context menu offering every option
 */

export type LinkDescriptor = {
	label: string;
	/** Always a plain https:// URL -- the browser target, and what a Steam browser tab loads. */
	httpUrl: string;
	/** A real `steam://` command, when one exists -- enables true in-window navigation via ExecuteSteamURL. */
	steamUrl?: string;
	/** Steam has a view of its own for it (a post opens over the page): used instead of a browser tab. */
	inSteam?: () => boolean;
	/** A link that starts a program or opens a file on this PC: the saved link it stands for. */
	file?: { name: string; url_template: string };
	/** The saved link a web address was filled in from. */
	from?: { name: string; url_template: string };
};

/** Which group of buttons a click belongs to: the native-style Store/Community/... row, the custom Links box, or News posts (each has its own default). */
export type LinkKind = 'native' | 'custom' | 'news';

const PREFERRED_METHOD_KEYS: Record<LinkKind, string> = {
	custom: 'gpe-preferred-open-method',
	native: 'gpe-preferred-open-method-native',
	news: 'gpe-preferred-open-method-news',
};
export type OpenMethod = 'browser' | 'steam';

/** localStorage: a pure client-side UI preference. Native-row buttons default to Steam, custom links too unless changed. */
export function getPreferredOpenMethod(kind: LinkKind = 'custom'): OpenMethod {
	try {
		return localStorage.getItem(PREFERRED_METHOD_KEYS[kind]) === 'browser' ? 'browser' : 'steam';
	} catch {
		return 'steam';
	}
}

/** What a left click does on the page that is open: the saved choice where link handling applies, else Steam's own way. */
export function clickMethod(kind: LinkKind = 'custom', shortcut = isShortcutApp(getCurrentAppid() ?? 0)): OpenMethod {
	return linkHandlingFor(shortcut) ? getPreferredOpenMethod(kind) : 'steam';
}

export function setPreferredOpenMethod(method: OpenMethod, kind: LinkKind = 'custom') {
	try {
		localStorage.setItem(PREFERRED_METHOD_KEYS[kind], method);
	} catch (e) {
		console.warn('[GamePageEnhancer] could not persist preferred open method: ' + String(e));
	}
}

type ClickLike = { currentTarget?: EventTarget | null };

/** The window of the clicked element's own document, like Steam's own link handler does. */
function resolveWindow(e: ClickLike): any {
	const ct = e?.currentTarget as (Node & { ownerDocument?: Document }) | null | undefined;
	return ct?.ownerDocument?.defaultView ?? window;
}

/** Candidate `SteamClient` objects, most reliable first: this plugin's own realm, then the clicked window's. */
function steamClients(e: ClickLike): any[] {
	const win = resolveWindow(e);
	return [(globalThis as any).SteamClient, win?.SteamClient].filter(Boolean);
}

/**
 * "Open in Steam" for an arbitrary web page (SteamDB, wikis, ...). Confirmed
 * by the user's logs/testing: `window.open(...)` from the library window
 * always handed https URLs to the OS browser. What Steam's own browser tab
 * does take is `MainWindowBrowserManager.ShowURL(url)` -- the call Steam
 * itself makes to show a page in the main window's browser, and the one the
 * installed `steam-librarian` plugin uses for exactly this (its "extra
 * options" open SteamDB pages that way). Order: ShowURL, then the
 * `steam://openurl/<url>` command, then window.open as a last resort.
 */
export function openInSteam(e: ClickLike, link: LinkDescriptor) {
	const win = resolveWindow(e);
	try {
		if (link.steamUrl) {
			for (const sc of steamClients(e)) {
				if (typeof sc?.URL?.ExecuteSteamURL === 'function') {
					console.log('[GamePageEnhancer] open in Steam: ExecuteSteamURL ' + link.steamUrl);
					sc.URL.ExecuteSteamURL(link.steamUrl);
					return;
				}
			}
		}
		const browserManager = [(globalThis as any).MainWindowBrowserManager, win?.MainWindowBrowserManager].find(
			(m) => typeof m?.ShowURL === 'function',
		);
		if (browserManager) {
			console.log('[GamePageEnhancer] open in Steam: MainWindowBrowserManager.ShowURL ' + link.httpUrl);
			browserManager.ShowURL(link.httpUrl);
			return;
		}
		for (const sc of steamClients(e)) {
			if (typeof sc?.URL?.ExecuteSteamURL === 'function') {
				console.log('[GamePageEnhancer] open in Steam: steam://openurl ' + link.httpUrl);
				sc.URL.ExecuteSteamURL(`steam://openurl/${link.httpUrl}`);
				return;
			}
		}
		console.log('[GamePageEnhancer] open in Steam: window.open ' + link.httpUrl);
		win.open(link.httpUrl, undefined, 'menubar,location,resizable,scrollbars,status,noopener');
	} catch (err) {
		console.warn('[GamePageEnhancer] openInSteam threw: ' + String(err));
	}
}

/**
 * Several routes, because a single one silently failed after the window-realm
 * change (left everything "opening in Steam"): the plugin realm's
 * `SteamClient.System.OpenInSystemBrowser` (confirmed working in the very
 * first round), then the clicked window's, then Steam's own
 * `steam://openurl_external/<url>` command (what `non-steam-linker` uses).
 */
export function openInBrowser(e: ClickLike, httpUrl: string) {
	try {
		for (const sc of steamClients(e)) {
			if (typeof sc?.System?.OpenInSystemBrowser === 'function') {
				console.log('[GamePageEnhancer] open in browser: OpenInSystemBrowser ' + httpUrl);
				sc.System.OpenInSystemBrowser(httpUrl);
				return;
			}
		}
		for (const sc of steamClients(e)) {
			if (typeof sc?.URL?.ExecuteSteamURL === 'function') {
				console.log('[GamePageEnhancer] open in browser: steam://openurl_external ' + httpUrl);
				sc.URL.ExecuteSteamURL(`steam://openurl_external/${httpUrl}`);
				return;
			}
		}
	} catch (err) {
		console.warn('[GamePageEnhancer] openInBrowser threw: ' + String(err));
	}
	console.warn('[GamePageEnhancer] open in browser: no Steam API available, falling back to window.open');
	resolveWindow(e).open(httpUrl, '_blank');
}

/** The same right-click menu our own link buttons use, opened from a native Steam button. */
export function showLinkMenuFor(e: { clientX: number; clientY: number }, anchor: HTMLElement, link: LinkDescriptor, kind: LinkKind = 'native') {
	showLinkMenu({ clientX: e.clientX, clientY: e.clientY, currentTarget: anchor }, link, kind);
}

/** Copies text from any of the plugin's windows: the async clipboard API, else the old textarea + execCommand way (Steam's popups do not always grant the first). */
export async function copyText(text: string, win: any = window): Promise<boolean> {
	try {
		if (win.navigator?.clipboard?.writeText) {
			await win.navigator.clipboard.writeText(text);
			return true;
		}
	} catch {
		/* fall through to the textarea */
	}
	try {
		const ta = win.document.createElement('textarea');
		ta.value = text;
		ta.style.cssText = 'position:fixed;opacity:0;left:-9999px';
		win.document.body.appendChild(ta);
		ta.select();
		const ok = win.document.execCommand('copy');
		ta.remove();
		return !!ok;
	} catch {
		return false;
	}
}

function copyLink(e: ClickLike, text: string) {
	void copyText(text, resolveWindow(e)).then((ok) => ok || console.warn('[GamePageEnhancer] copy failed'));
}

/** Starts the program of a saved link, or opens the folder it is in. What went wrong is said where it can be read: in a toast. */
export function openFile(file: { name: string }, folder = false): Promise<boolean> {
	return backend.open_link_file(file.name, folder).then(asJson<{ ok: boolean; error?: string }>).then(
		(r) => {
			if (!r.ok && r.error !== 'cancelled') void import('./importer').then((m) => m.toast(`Could not open ${file.name}`, r.error ?? '', '', undefined, null));
			return r.ok;
		},
		() => false,
	);
}

function openWithMethod(e: ClickLike, method: OpenMethod, link: LinkDescriptor): void {
	if (link.file) return void openFile(link.file);
	if (method === 'steam') link.inSteam?.() || openInSteam(e, link);
	else openInBrowser(e, link.httpUrl);
}

function showLinkMenu(e: { clientX: number; clientY: number; currentTarget: EventTarget | null }, link: LinkDescriptor, kind: LinkKind) {
	const file = link.file;
	if (file)
		return showCursorMenu(e, [
			{ label: 'Open', tag: 'Default', onSelect: () => void openFile(file) },
			{ label: 'Open Folder', onSelect: () => void openFile(file, true) },
			{ label: 'Copy Path', onSelect: () => copyLink(e, /^"([^"]+)"/.exec(file.url_template)?.[1] ?? '') },
		]);
	const preferred = clickMethod(kind);
	showCursorMenu(e, [
		{ label: 'Open in Steam', tag: preferred === 'steam' ? 'Default' : undefined, onSelect: () => openWithMethod(e, 'steam', link) },
		{ label: 'Open in Browser', tag: preferred === 'browser' ? 'Default' : undefined, onSelect: () => openWithMethod(e, 'browser', link) },
		{ label: 'Copy Link', onSelect: () => copyLink(e, link.httpUrl) },
	]);
}

/**
 * Left click = the default action (a setting). Right click = a context menu
 * with every option. Keyboard Enter/Space = the default action.
 */
export function makeLinkHandlers(link: LinkDescriptor, kind: LinkKind = 'custom') {
	return {
		onClick: (e: React.MouseEvent) => {
			e.preventDefault();
			openWithMethod(e, clickMethod(kind), link);
		},
		onContextMenu: (e: React.MouseEvent) => {
			e.preventDefault();
			try {
				showLinkMenu(e, link, kind);
			} catch (err) {
				console.warn('[GamePageEnhancer] context menu failed, opening the other option instead: ' + String(err));
				openWithMethod(e, clickMethod(kind) === 'steam' ? 'browser' : 'steam', link);
			}
		},
		onKeyDown: (e: React.KeyboardEvent) => {
			if (e.key === 'Enter' || e.key === ' ') {
				e.preventDefault();
				openWithMethod(e, clickMethod(kind), link);
			}
		},
	};
}
