import { asJson } from './bridge';
import { accountsNow, type StoreId } from './accounts';
import { hasStoreSession, setGogSession } from './storeSignIn';

/**
 * The other stores' own shops inside Steam's store view (Store menu, Add games, free games). Steam's browser keeps each store's login, so a
 * shop stays signed in once it was. The plugin's own sign-in is handed over on the first visit: Epic by a one-time code (its launcher does the
 * same), GOG by the login cookie its site gives for a launcher sign-in. itch.io has no such way and its login page did not get past the bot
 * check in Steam's browser, so its shop opens signed out; "Add to Steam" (storeAdd.ts) works there through the plugin's own sign-in.
 */

const HOME: Record<StoreId, string> = { epic: 'https://store.epicgames.com/en-US/', gog: 'https://www.gog.com/en/', itch: 'https://itch.io/' };

const show = (url: string) => {
	try {
		(globalThis as any).MainWindowBrowserManager?.ShowURL?.(url, 'store');
	} catch (e) {
		console.warn('[GamePageEnhancer] could not open the store: ' + String(e));
	}
};

/** Opens a store's shop (or one page of it) in Steam, signed in when the plugin is. */
export async function openStorefront(store: StoreId, page?: string) {
	const url = page ?? HOME[store];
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

/** A game's page in its store: the known one, else the store's own search for its name. */
export function gameStorePage(store: string, title: string, page?: string): string | undefined {
	if (page) return page;
	const q = encodeURIComponent(title);
	if (store === 'epic') return `https://store.epicgames.com/en-US/browse?q=${q}&sortBy=relevancy&sortDir=DESC`;
	if (store === 'gog') return `https://www.gog.com/en/games?query=${q}`;
	if (store === 'itch') return `https://itch.io/search?q=${q}`;
	return undefined;
}

// debugging aid (CDP)
(globalThis as any).__gpeStorefront = { open: openStorefront, session: hasStoreSession };
