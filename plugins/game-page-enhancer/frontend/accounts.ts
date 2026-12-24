import { createElement } from 'react';
import { asJson } from './bridge';
import { holdWhileFullscreen, OWN_TOAST_KEY } from './fullscreenToasts';
import { dropStoreCookies } from './storeSignIn';

/**
 * Store sign-ins as the UI sees them: who is signed in, never a token (the backend keeps those, accounts.lua). A shared cache so Settings
 * and the Setup window show the same thing, and the background pass that keeps the sign-ins alive (at start, then every few hours).
 */

export type StoreId = 'epic' | 'gog' | 'itch';
/** Every shop that can be opened and added from; Xbox has no sign-in of ours yet. */
export type ShopId = StoreId | 'xbox';
export type AccountState = { signedIn: boolean; needsSignIn: boolean; available: boolean; name?: string; since?: number; byKey?: boolean };
export type Accounts = Record<StoreId, AccountState>;

export const STORE_NAMES: Record<ShopId, string> = { epic: 'Epic Games', gog: 'GOG', itch: 'itch.io', xbox: 'Xbox' };

const FIRST_MS = 30_000;
const EVERY_MS = 3 * 3600_000;

let cache: Accounts | null = null;
const listeners = new Set<() => void>();
const told = new Set<StoreId>(); // one "sign in again" notice per store and UI session

export const getAccounts = () => cache;
/** The same, read from the backend when nothing was read yet (right after a start). */
export const accountsNow = async () => cache ?? take(await backend.accounts_status());

export function onAccounts(cb: () => void): () => void {
	listeners.add(cb);
	return () => void listeners.delete(cb);
}

/** Takes a status answer into the cache; a failed answer ({ ok: false }) changes nothing. */
function take(raw: string): Accounts | null {
	const v = asJson<Accounts & { ok?: boolean }>(raw);
	if (!v || !v.epic) return cache;
	cache = v;
	for (const id of Object.keys(STORE_NAMES) as StoreId[]) {
		if (v[id]?.needsSignIn && !told.has(id)) {
			told.add(id);
			signInAgainToast(id);
		} else if (v[id]?.signedIn) told.delete(id);
	}
	listeners.forEach((l) => l());
	return cache;
}

function signInAgainToast(id: StoreId) {
	const show = () =>
		((globalThis as any).__TOASTER_INSTANCE as { toast: (d: Record<string, unknown>) => unknown } | undefined)?.toast({
			title: `${STORE_NAMES[id]}: sign in again`,
			body: createElement('span', null, `${STORE_NAMES[id]} ended the sign-in. Nothing was removed.`),
			duration: 10000,
			showNewIndicator: false,
			onClick: () => (globalThis as any).__gpeSettings?.open?.('stores.acc'),
			[OWN_TOAST_KEY]: true,
		});
	void holdWhileFullscreen({ name: `${STORE_NAMES[id]} sign-in`, later: show }).then((held) => !held && show());
}

export async function loadAccounts(): Promise<Accounts | null> {
	return take(await backend.accounts_status());
}

export async function refreshAccounts(force = false): Promise<Accounts | null> {
	return take(await backend.accounts_refresh(force));
}

export async function signOut(id: StoreId): Promise<void> {
	take(await backend.accounts_sign_out(id));
	await dropStoreCookies(id);
}

export function startAccounts() {
	const run = (): void => void refreshAccounts().catch((e): void => console.warn('[GamePageEnhancer] account refresh: ' + String(e)));
	setTimeout(run, FIRST_MS);
	setInterval(run, EVERY_MS);
}

(globalThis as any).__gpeAccounts = {
	state: getAccounts,
	load: loadAccounts,
	refresh: (force = true) => refreshAccounts(force),
	signOut,
	setItchClient: async (id: string) => {
		await backend.accounts_set_itch_client(id);
		return loadAccounts();
	},
};
