import { useEffect, useState } from 'react';
import { asJson } from './bridge';
import { readDetails } from './launchOptions';
import { getDisplayName, isShortcutApp } from './matchStore';
import type { LinkDescriptor } from './openLink';
import { onAppPage } from './pageWatcher';
import { isStoreGame, onKindsChanged } from './gameType';
import { getStoreLookup } from './prefs';

/**
 * Which store a non-Steam shortcut came from (backend: stores.lua). The backend keeps one result per shortcut, with the exe / start folder /
 * options it was read from, and reads again whenever those change or a folder goes away; this module holds a copy for synchronous use
 * (realShortcutExe, the About card, the links row) and asks again on every visit to a shortcut's page, so a store marker that appears later
 * (a game re-installed through its store) is picked up by itself.
 */

export type StoreOrigin = {
	store?: string;
	/** the store's display name: "GOG", "Epic Games Store"... */
	name?: string;
	/** the store's id for the game (GOG product id, Epic app name, Xbox Store id, Ubisoft id, Battle.net code...) */
	id?: string;
	pfn?: string;
	title?: string;
	/** the game's real install folder / exe, when a record names them (always set for `folder` when found) */
	folder?: string;
	exe?: string;
	/** launcher = the shortcut is a store link or store program; files = marker files in the folder; registry = the store's records; hint */
	via?: string;
	sure?: boolean;
	/** a store file left in the folder, not proof the shortcut is the store's: only used to find the Steam match */
	marker?: boolean;
	reason?: string;
	/** the shortcut starts the game through another program (conhost, explorer, a store launcher): its exe / start folder are not the game's */
	stub?: boolean;
	launcher?: string;
	url?: string;
};
export type StoreDetails = { ok: boolean; title?: string; url?: string; steam?: number[]; offline?: boolean };

/**
 * How a store is shown: `sure` = proven by the launch form, the store's files or a checked record; `hedged` = only the store's registry
 * names the folder (a copy put over a GOG install keeps its entry), shown as "GOG (registry only)"; null = not shown (other hints).
 */
export function storeShown(o?: StoreOrigin): 'sure' | 'hedged' | null {
	if (!o?.store || o.store === 'steam') return null;
	if (o.sure !== false) return 'sure';
	return o.via === 'registry' ? 'hedged' : null;
}

/** The store's name as shown in Game Info: "GOG", or "GOG (registry only)" for a hedged one. */
export function storeLabel(o?: StoreOrigin): string {
	const name = o?.name ?? o?.store ?? '';
	return storeShown(o) === 'hedged' ? `${name} (registry only)` : name;
}

/** What the backend said, as it said it; `origins` is the same through the import-record rule. */
const raw = new Map<number, StoreOrigin>();
const origins = new Map<number, StoreOrigin>();
const details = new Map<string, Promise<StoreDetails>>();
const listeners = new Set<() => void>();
const pending = new Map<number, Promise<StoreOrigin | null>>();

const emit = () => listeners.forEach((f) => f());
const unq = (s?: string) => (s ?? '').trim().replace(/^"|"$/g, '');

/** Programs that only start something else (mirrors stores.lua `is_stub`, for the moment before the backend has answered). */
const STUBS = /\\(conhost|explorer|cmd|powershell|pwsh|rundll32|wscript|cscript|epicgameslauncher|legendary|gpe_store|heroic|galaxyclient|upc|uplay|ubisoftconnect|battle\.net|battle\.net launcher|eadesktop|origin|amazon games|itch|riotclientservices)\.exe$/i;
/** The folder our own store helper lives in: never a game's folder. */
export const isHelperDir = (p?: string) => /\\appdata\\local\\steam nativefier\\?$/i.test(unq(p).replace(/\//g, '\\'));
export function isStubExe(exe?: string): boolean {
	const e = unq(exe).replace(/\//g, '\\');
	if (!e) return false;
	return STUBS.test(e) || /^[a-z]:\\windows(\\|$)/i.test(e);
}

/**
 * A store counts only with an import record (gameType.ts). Without one, whatever the backend saw (launch form, files, registry) stays a
 * hint: kept for finding the Steam match, never shown, linked or badged.
 */
export function strictOrigin(appid: number, o: StoreOrigin, has: (appid: number) => boolean = isStoreGame): StoreOrigin {
	if (!o.store || o.store === 'steam' || o.sure === false || has(appid)) return o;
	return { ...o, sure: false, via: 'hint', marker: true };
}

// the import records arrived (or changed) after a lookup: a hint can become sure again, a store can lose its record
onKindsChanged(() => {
	let any = false;
	for (const [id, r] of raw) {
		const o = strictOrigin(id, r);
		if (!same(origins.get(id), o)) {
			origins.set(id, o);
			any = true;
		}
	}
	if (any) emit();
});

/** What is known now, without waiting. */
export function storeOrigin(appid: number): StoreOrigin | undefined {
	return origins.get(appid >>> 0);
}

/** Behind a Steam AppID in what is kept per copy of a game (backend ach_key): a copy from a store is its own, every other one shares. */
export function copyKey(appid: number): string {
	const o = storeOrigin(appid);
	return o?.store && o.store !== 'steam' && o.sure !== false ? '_' + o.store : '';
}
export function onStoreOrigin(f: () => void): () => void {
	listeners.add(f);
	return () => listeners.delete(f);
}

const same = (a?: StoreOrigin, b?: StoreOrigin) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Reads the shortcut and asks the backend (cached there; `force` reads the files again). */
export function identifyStore(appid: number, force = false): Promise<StoreOrigin | null> {
	const id = appid >>> 0;
	const running = pending.get(id);
	if (running && !force) return running;
	const p: Promise<StoreOrigin | null> = (async () => {
		const d = await readDetails(id);
		if (!d) return null;
		const r = asJson<{ ok: boolean; r?: StoreOrigin }>(await backend.store_identify(id, unq(d.strShortcutExe), unq(d.strShortcutStartDir), d.strShortcutLaunchOptions ?? '', force));
		if (!r.ok || !r.r) return null;
		if (pending.get(id) !== p) return origins.get(id) ?? null; // asked again since (just linked or unlinked): that answer counts
		raw.set(id, r.r);
		const o = strictOrigin(id, r.r);
		const was = origins.get(id);
		origins.set(id, o);
		if (!same(was, o)) emit();
		return o;
	})()
		.catch(() => null)
		.finally(() => void (pending.get(id) === p && pending.delete(id)));
	pending.set(id, p);
	return p;
}

/** Title, store page and Steam ids from GOG's games database (GOG and Epic only), cached by the backend. */
export function storeDetails(o?: StoreOrigin): Promise<StoreDetails> {
	if (!o?.store || !o.id || (o.store !== 'gog' && o.store !== 'epic') || o.sure === false) return Promise.resolve({ ok: false });
	const online = getStoreLookup();
	const key = o.store + ':' + o.id + ':' + online;
	let p = details.get(key);
	if (!p) {
		p = Promise.resolve(backend.store_details(o.store, o.id, online))
			.then((s) => asJson<StoreDetails>(s))
			.catch(() => ({ ok: false }));
		details.set(key, p);
	}
	return p;
}

/**
 * A copy from GOG or Epic whose store is proven (launch form, store files, checked record) is matched by its store id before any guess by
 * name: GOG's games database lists the Steam appids of the same game, and the backend keeps the one Steam calls a game (or the one with
 * the store's title). Resolves the match it set, or null. Never for a hint, never over a match that exists (the backend checks).
 */
export async function matchByStoreId(appid: number, displayName: string): Promise<{ appid: number; name?: string } | null> {
	const o = await identifyStore(appid);
	if (!o?.id || (o.sure === false && !o.marker) || (o.store !== 'gog' && o.store !== 'epic')) return null;
	const r = asJson<{ ok: boolean; applied?: boolean; appid?: number; name?: string; why?: string }>(await backend.store_match(appid >>> 0, o.store, o.id, displayName, getStoreLookup()));
	console.log('[GamePageEnhancer] store id match ' + o.store + ':' + o.id + ' -> ' + (r.applied ? r.appid + ' ' + r.name : 'none (' + (r.why ?? 'error') + ')'));
	return r.ok && r.applied && r.appid ? { appid: r.appid, name: r.name } : null;
}

const enc = encodeURIComponent;

/**
 * The store's page for the game: the exact page when one is known, else the store's own search for the title. Web pages only. A hedged
 * store (registry only) gets the search: its record does not prove which game the folder holds.
 */
export function storeLink(appid: number, o: StoreOrigin | undefined, d?: StoreDetails): LinkDescriptor | null {
	const shown = storeShown(o);
	if (!o?.store || !shown) return null;
	const title = (shown === 'sure' && d?.title) || o.title || getDisplayName(appid) || '';
	const label = ({ xbox: 'Xbox Store' } as Record<string, string>)[o.store] ?? o.name ?? o.store;
	const exact = shown === 'sure' && [o.url, d?.url].find((u) => u && /^https:\/\//.test(u));
	if (exact) return { label, httpUrl: exact };
	if (!title) return null;
	const search: Record<string, string> = {
		gog: `https://www.gog.com/en/games?query=${enc(title)}`,
		epic: `https://store.epicgames.com/browse?q=${enc(title)}&sortBy=relevancy&sortDir=DESC`,
		itch: `https://itch.io/search?q=${enc(title)}`,
		xbox: `https://www.xbox.com/en-US/search/results/games?q=${enc(title)}`,
	};
	return search[o.store] ? { label, httpUrl: search[o.store] } : null;
}

/** The store link for a page, kept current as the origin and the store details arrive (links row). */
export function useStoreLink(appid: number): LinkDescriptor | null {
	const [, bump] = useState(0);
	const [d, setD] = useState<StoreDetails | undefined>();
	useEffect(() => onStoreOrigin(() => bump((n) => n + 1)), []);
	const o = storeOrigin(appid);
	useEffect(() => {
		let live = true;
		void storeDetails(o).then((x) => live && setD(x));
		return () => {
			live = false;
		};
	}, [o?.store, o?.id]);
	return storeLink(appid, o, d);
}

export async function startStoreOrigin() {
	try {
		const r = asJson<{ ok: boolean; games?: Record<string, StoreOrigin> }>(await backend.store_cache());
		for (const [k, v] of Object.entries(r.games ?? {})) if (/^\d+$/.test(k) && v && typeof v === 'object') origins.set(Number(k) >>> 0, v);
		if (origins.size) emit();
		// results of shortcuts removed since are dropped (the backend would otherwise keep them for good)
		const live = new Set<number>(((globalThis as any).appStore?.allApps ?? []).map((x: any) => x.appid >>> 0));
		const gone = live.size ? [...origins.keys()].filter((id) => !live.has(id)) : [];
		if (gone.length) {
			gone.forEach((id) => origins.delete(id));
			void backend.store_forget(gone.join(','));
		}
	} catch {
		/* the page visits fill it */
	}
	onAppPage((appid) => {
		if (isShortcutApp(appid)) void identifyStore(appid);
	});
}

(window as any).__gpeStores = {
	get: (appid: number) => storeOrigin(appid),
	identify: (appid: number, force = true) => identifyStore(appid, force),
	details: (appid: number) => storeDetails(storeOrigin(appid)),
	size: () => origins.size,
};
