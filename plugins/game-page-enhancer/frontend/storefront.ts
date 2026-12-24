import { createElement } from 'react';
import { XBOX_HOME } from './xbox';
import { asJson } from './bridge';
import { accountsNow, STORE_NAMES, type ShopId, type StoreId } from './accounts';
import { holdWhileFullscreen, OWN_TOAST_KEY } from './fullscreenToasts';
import { askBrowser, browserGog, openStoreBrowser, type Prepare, type StoreBrowserResult } from './storeBrowser';
import { COOKIE_DOMAINS, hasStoreSession, SESSION_COOKIES, setGogSession } from './storeSignIn';

/**
 * The other stores' own shops (Store menu, Add games, free games). They open in the store browser (storeBrowser.tsx: an embedded Microsoft Edge
 * WebView2 laid over a panel in Steam's library), because Steam's own browser is too old for itch.io's and Epic's bot checks
 * (Docs/Itch-Findings.md). The plugin's own sign-in is handed over on the first visit when the shop is not signed in: Epic by a one-time code (its
 * launcher does the same), GOG by the login cookie its site gives for a launcher sign-in. itch.io has no such way: its Sign in runs in this
 * browser (storeSignIn.tsx). When the store browser cannot be used (WebView2 runtime or compiler missing), the shop opens in Steam's store view
 * as before and one line says why.
 */

const HOME: Record<ShopId, string> = { epic: 'https://store.epicgames.com/en-US/', gog: 'https://www.gog.com/en/', itch: 'https://itch.io/', xbox: XBOX_HOME };

/** The last address handed to Steam's own store view, and when (for Run diagnostics). */
let lastShown: { at: number; url: string } | null = null;
export const lastStorefrontShow = () => lastShown;

const show = (url: string) => {
	lastShown = { at: Date.now(), url };
	try {
		(globalThis as any).MainWindowBrowserManager?.ShowURL?.(url, 'store');
	} catch (e) {
		console.warn('[GamePageEnhancer] could not open the store: ' + String(e));
	}
};

const reasonToast = (why: string) => {
	const t = () =>
		((globalThis as any).__TOASTER_INSTANCE as { toast: (d: Record<string, unknown>) => unknown } | undefined)?.toast({
			title: 'Store browser not used',
			body: createElement('span', null, `Opened in Steam's own browser: ${why}.`),
			duration: 8000,
			showNewIndicator: false,
			[OWN_TOAST_KEY]: true,
		});
	void holdWhileFullscreen({ name: 'store browser', later: t }).then((held) => !held && t());
};

/** Whether the shop in the store browser has a signed-in visitor (cookie names only). */
async function shopSignedIn(store: StoreId): Promise<boolean> {
	const r = await askBrowser({ t: 'cookies', url: `https://${store === 'epic' ? 'store.epicgames.com' : 'www.' + COOKIE_DOMAINS[store]}/` });
	return !!r?.names?.some((n: string) => SESSION_COOKIES[store].test(n));
}
const handOver = (store: ShopId): Prepare => async (target) => {
	if (store === 'itch' || store === 'xbox') return undefined; // nothing of ours to hand over: signed in there, in the window itself
	const account = (await accountsNow())?.[store];
	if (!account?.signedIn || (await shopSignedIn(store))) return undefined;
	if (store === 'epic') {
		const r = asJson<{ ok: boolean; url?: string }>(await backend.accounts_web_url(store, target));
		return r.ok && r.url ? r.url : undefined;
	}
	const r = asJson<{ ok: boolean; value?: string }>(await backend.accounts_web_session(store));
	if (r.ok && r.value) await browserGog(r.value);
	return undefined;
};

/** The old way: Steam's store view, signed in when the plugin is. */
async function openInSteam(store: ShopId, url: string) {
	if (store === 'xbox') return show(url);
	try {
		const account = (await accountsNow())?.[store];
		if (store !== 'itch' && account?.signedIn && !(await hasStoreSession(store))) {
			if (store === 'epic') {
				const r = asJson<{ ok: boolean; url?: string }>(await backend.accounts_web_url(store, url));
				return show(r.ok && r.url ? r.url : url);
			}
			const r = asJson<{ ok: boolean; value?: string }>(await backend.accounts_web_session(store));
			if (r.ok && r.value) await setGogSession(r.value);
		}
	} catch (e) {
		console.warn('[GamePageEnhancer] store sign-in hand-over failed: ' + String(e));
	}
	show(url);
}

/** The last time the shop went to Steam's own browser instead (and the one line that said why): for Run diagnostics. */
let lastFallback: { at: number; store: ShopId; url: string; why: string } | null = null;
export const lastStorefrontFallback = () => lastFallback;

/** Opens a store's shop (or one page of it), signed in when the plugin is. */
export async function openStorefront(store: ShopId, page?: string) {
	const url = page ?? HOME[store];
	let r: StoreBrowserResult;
	try {
		r = await openStoreBrowser(store, url, handOver(store));
	} catch (e) {
		r = { ok: false, reason: String(e) };
	}
	if (r.ok) return;
	const why = r.reason ?? 'it did not start';
	if (why === 'closed') return;
	console.warn('[GamePageEnhancer] store browser not used: ' + why);
	lastFallback = { at: Date.now(), store, url, why };
	reasonToast(why);
	await openInSteam(store, url);
}

/** A game's page in its store: the known one, else the store's own search for its name. */
export function gameStorePage(store: string, title: string, page?: string): string | undefined {
	if (page) return page;
	const q = encodeURIComponent(title);
	if (store === 'epic') return `https://store.epicgames.com/en-US/browse?q=${q}&sortBy=relevancy&sortDir=DESC`;
	if (store === 'gog') return `https://www.gog.com/en/games?query=${q}`;
	if (store === 'itch') return `https://itch.io/search?q=${q}`;
	if (store === 'xbox') return `https://www.xbox.com/search/results/games?q=${q}`;
	return undefined;
}

// debugging aid (CDP)
(globalThis as any).__gpeStorefront = { open: openStorefront, session: hasStoreSession, names: STORE_NAMES };
