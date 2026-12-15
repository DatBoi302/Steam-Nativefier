import { asJson } from './bridge';
import { accountsNow, type StoreId } from './accounts';
import { hasStoreSession } from './storeSignIn';

/**
 * The other stores' own shops inside Steam's store view (Store menu, Add games, free games). Steam's browser keeps each store's login, so a
 * shop stays signed in once it was. The plugin's own sign-in is a launcher sign-in, which a website does not know: Epic has a one-time
 * hand-over for that (its launcher uses it too); GOG and itch.io have none, so there the first visit opens the store's login page.
 */

const HOME: Record<StoreId, string> = { epic: 'https://store.epicgames.com/en-US/', gog: 'https://www.gog.com/en/', itch: 'https://itch.io/' };
const LOGIN: Partial<Record<StoreId, string>> = { gog: 'https://www.gog.com/en/##openlogin', itch: 'https://itch.io/login' };
const asked = new Set<StoreId>(); // the login page is offered once per Steam start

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
		if (account?.signedIn && !(await hasStoreSession(store))) {
			if (store === 'epic') {
				const r = asJson<{ ok: boolean; url?: string }>(await backend.accounts_web_url(store, url));
				return show(r.ok && r.url ? r.url : url);
			}
			if (!page && !asked.has(store)) {
				asked.add(store);
				return show(LOGIN[store] ?? url);
			}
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
