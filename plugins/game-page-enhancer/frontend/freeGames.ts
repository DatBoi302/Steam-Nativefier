import { createElement } from 'react';
import { asJson } from './bridge';
import { allowToastOverFullscreen, holdWhileFullscreen, OWN_TOAST_KEY } from './fullscreenToasts';
import { getFreeDlc, getFreeGames, getFreeSeen, getFreeSound, getFreeStores, setFreeSeen } from './prefs';
import { playChoice } from './notifySound';
import { bringSteamToFront } from './windowFront';
import { afterFirstRun } from './firstRun';
import type { StoreId } from './accounts';
import { lastImportScan } from './importer';
import { openStorefront } from './storefront';
import { lettersOf } from './plainText';

/**
 * Free games of the Steam store (100 % off, "free to keep"): the backend reads the store's list of free promotions, this module keeps the
 * result, leaves out what is already in the library and tells the user once about each new one with a Steam-style toast. A click on the toast
 * (or "Open Store Page" in Settings > Steam) opens the store page, where "Add to Account" is one click. Nothing is claimed by itself.
 */

export type FreeItem = { appid: number; name: string; type?: string; owned: boolean; img?: string; store?: StoreId; url?: string; id?: string; ends?: string };
/** What a game is remembered by: its AppID on Steam, "epic:…" / "gog:…" / "itch:…" elsewhere. */
const seenKey = (i: FreeItem) => i.id ?? String(i.appid);
export const FREE_STORES: Record<StoreId, string> = { epic: 'Epic Games', gog: 'GOG', itch: 'itch.io' };
/** `failed`: stores that did not answer (or answered something unreadable) this time. */
export type FreeScan = { ok: boolean; items: FreeItem[]; at: number; error?: string; failed: string[] };

const EVENT = 'gpe-free-changed';
const EVERY_MS = 6 * 3600_000;
let last: FreeScan | null = null;
let busy = false;

export const getLastFreeScan = () => last;
export const onFreeChanged = (cb: () => void) => {
	window.addEventListener(EVENT, cb);
	return () => window.removeEventListener(EVENT, cb);
};

const storeUrl = (appid: number) => `https://store.steampowered.com/app/${appid}/`;
export const capsuleUrl = (appid: number, img?: string) => img || `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appid}/capsule_231x87.jpg`;

/** A sample of the toast a new free game raises, for the Settings button. */
export function showSampleFreeToast() {
	toastFor({ appid: 440, name: 'Sample Game (this is a test)', type: 'game', owned: false });
}

export function openStorePage(appid: number) {
	bringSteamToFront(); // a click on the toast may come while Steam is minimised or behind a game
	try {
		(globalThis as any).MainWindowBrowserManager?.ShowURL?.(storeUrl(appid), 'store');
	} catch (e) {
		console.warn('[GamePageEnhancer] could not open the store page: ' + String(e));
	}
}

/** The page where the game is claimed, in Steam. */
export function openFree(i: FreeItem) {
	if (!i.store) return openStorePage(i.appid);
	bringSteamToFront();
	(globalThis as any).__gpeSettings?.close?.();
	void openStorefront(i.store, i.url);
}

const plain = lettersOf;

type Given = { store: StoreId; id: string; name: string; url: string; img?: string; ends?: string };
/** What each other store gives away, and the stores that could not be read. One call per store: together they can outlast a backend call. */
export async function readOtherStores(force: boolean): Promise<{ items: Given[]; failed: StoreId[] }> {
	const items: Given[] = [];
	const failed: StoreId[] = [];
	for (const store of Object.keys(FREE_STORES) as StoreId[]) {
		try {
			const r = asJson<{ ok: boolean; items?: Given[] }>(await backend.free_games_other(force, store));
			if (Array.isArray(r.items)) items.push(...r.items); // an empty Lua list arrives as {}
			if (!r.ok) failed.push(store);
		} catch (e) {
			console.warn(`[GamePageEnhancer] free games of ${store}: ${String(e)}`);
			failed.push(store);
		}
	}
	return { items, failed };
}

/** The same with "owned" from the store libraries the importer knows. */
async function otherStores(force: boolean): Promise<{ items: FreeItem[]; failed: string[] }> {
	if (!getFreeStores()) return { items: [], failed: [] };
	const { items, failed } = await readOtherStores(force);
	const games = lastImportScan()?.games ?? [];
	return {
		items: items
			.map((i) => ({ ...i, appid: 0, type: 'game', owned: games.some((g) => g.store === i.store && plain(g.title) === plain(i.name)) }))
			.sort((x, y) => x.store.localeCompare(y.store) || Number(x.owned) - Number(y.owned) || x.name.localeCompare(y.name)),
		failed,
	};
}

const isOwnedApp = (appid: number) => !!(globalThis as any).appStore?.GetAppOverviewByAppID?.(appid);

/** A DLC is listed in the details of its game with a purchase date when it is in the library. */
async function ownsDlc(parent: number, dlc: number): Promise<boolean> {
	if (!isOwnedApp(parent)) return false;
	const sc = (globalThis as any).SteamClient;
	return new Promise((resolve) => {
		let done = false;
		let h: { unregister?: () => void } | undefined;
		const end = (v: boolean) => {
			if (done) return;
			done = true;
			try {
				h?.unregister?.();
			} catch {
				/* gone */
			}
			resolve(v);
		};
		try {
			h = sc?.Apps?.RegisterForAppDetails?.(parent, (d: { vecDLC?: Array<{ unAppID: number; rtPurchaseDate?: number }> }) => end(!!d?.vecDLC?.some((x) => x.unAppID === dlc && (x.rtPurchaseDate ?? 0) > 0)));
		} catch {
			end(false);
		}
		setTimeout(() => end(false), 3000);
	});
}

async function isOwned(it: { appid: number; type?: string; parent?: number }): Promise<boolean> {
	if (isOwnedApp(it.appid)) return true;
	return it.parent ? ownsDlc(it.parent, it.appid) : false;
}

/** Games are always wanted; DLC and software only when the user asked for them (the library does not tell whether a DLC is owned). */
const wanted = (type?: string) => type === 'game' || (getFreeDlc() && (type === 'dlc' || type === 'software' || type === undefined || type === ''));

type Toaster = { toast: (data: Record<string, unknown>) => unknown };

function toastFor(item: FreeItem) {
	const toaster = (globalThis as any).__TOASTER_INSTANCE as Toaster | undefined;
	if (!toaster) return;
	allowToastOverFullscreen(10000 + 1500);
	// Steam's own sound unless another was chosen: then the toast is silent and the chosen one plays
	const sound = getFreeSound();
	if (sound !== 'native') void playChoice(sound);
	toaster.toast({
		...(sound !== 'native' ? { sound: 0 } : {}),
		title: `Free on ${item.store ? FREE_STORES[item.store] : 'Steam'}`,
		body: item.name,
		subtext: item.type === 'dlc' ? 'Free DLC · click to open the store page' : 'Free to keep · click to open the store page',
		logo: createElement('img', { src: item.store ? item.img : capsuleUrl(item.appid, item.img), alt: '', style: { width: '100%', height: '100%', borderRadius: 3, objectFit: 'cover', display: 'block' } }),
		duration: 10000,
		showNewIndicator: false,
		onClick: () => openFree(item),
		[OWN_TOAST_KEY]: true,
	});
}

/** Reads the store's free promotions. `notify`: tell the user about the ones not seen before (the scheduled run; "Check Now" does not). */
export async function scanFreeGames(force: boolean, notify: boolean): Promise<FreeScan> {
	if (busy && last) return last;
	busy = true;
	try {
		const r = asJson<{ ok: boolean; items: Array<{ appid: number; name: string; type?: string; parent?: number; img?: string }>; at?: number; error?: string }>(await backend.free_games_scan(force));
		const wantedItems = (r.items ?? []).filter((i) => wanted(i.type));
		const items: FreeItem[] = [];
		for (const i of wantedItems) items.push({ appid: i.appid, name: i.name, type: i.type, owned: await isOwned(i), img: i.img });
		const others = await otherStores(force);
		items.push(...others.items);
		last = { ok: !!r.ok || items.length > 0, items, at: Date.now(), error: r.error, failed: [...(r.ok ? [] : ['steam']), ...others.failed] };
		if (last.ok && notify) {
			const seen = getFreeSeen();
			const month = Date.now() - 30 * 24 * 3600_000;
			for (const k of Object.keys(seen)) if (seen[k] < month) delete seen[k];
			const fresh = items.filter((i) => !i.owned && i.store !== 'itch' && !seen[seenKey(i)]);
			fresh.slice(0, 3).forEach((i) => void holdWhileFullscreen({ name: i.name, later: () => toastFor(i) }).then((held) => !held && toastFor(i)));
			if (fresh.length > 3) {
				const more = () => {
					const toaster = (globalThis as any).__TOASTER_INSTANCE as Toaster | undefined;
					toaster?.toast({ title: 'Free games', body: `${fresh.length - 3} more free games`, subtext: 'See Settings > Steam > Free Games', duration: 8000, showNewIndicator: false, [OWN_TOAST_KEY]: true });
				};
				// held back over a fullscreen game like the three before it
				void holdWhileFullscreen({ name: 'More free games', later: more }).then((held) => !held && more());
			}
			for (const i of items) seen[seenKey(i)] = seen[seenKey(i)] ?? Date.now();
			setFreeSeen(seen);
		}
		window.dispatchEvent(new Event(EVENT));
		return last;
	} catch (e) {
		last = { ok: false, items: [], at: Date.now(), error: String(e), failed: ['steam', ...Object.keys(FREE_STORES)] };
		return last;
	} finally {
		busy = false;
	}
}

/** Two minutes after start and then every six hours, when "Look for Free Games" is on. */
export function startFreeGames() {
	const run = () =>
		afterFirstRun(() => {
			if (getFreeGames()) void scanFreeGames(false, true);
		});
	setTimeout(run, 120_000);
	setInterval(run, EVERY_MS);
}

// debugging aid (CDP): `await __gpeFree.scan(true, false)`
(globalThis as any).__gpeFree = { scan: scanFreeGames, last: () => last };
