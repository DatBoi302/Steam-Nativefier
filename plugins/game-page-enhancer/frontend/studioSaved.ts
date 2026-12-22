import { useEffect, useState } from 'react';
import { asJson } from './bridge';
import type { ArtSlot } from './artwork';
import type { SgdbItem } from './sgdb';
import { onCoversReleased, workBlobUrl, type Look } from './stylizer';

/**
 * The art studio's "Saved" library: pictures from SteamGridDB and covers from the Stylizer a user bookmarked for a game, kept for later (the list lives in
 * the plugin folder, backend/vhs.lua `saved_*`). A saved cover is a PNG of its own (the work folder is cleaned up, so the original file is not enough);
 * a saved picture is only remembered by its address and its details, SteamGridDB serves it again.
 */

export type SavedItem = {
	id: string;
	kind: 'pic' | 'cover';
	slot: ArtSlot;
	at: number;
	label: string;
	/** pictures: the SteamGridDB entry as it was listed */
	pic?: SgdbItem;
	/** covers: what made it (shown on the card, and what "Apply" records so Edit look can open it again) */
	cover?: { family: string; seed: number; wear?: string; look?: Look };
};

/** A library appid, or `g<SteamGridDB game id>` for a game browsed that is not in the library (0: none yet). */
export type SavedKey = number | string;

const rpc = <T>(p: Promise<unknown>): Promise<T> => Promise.resolve(p).then((v) => asJson<T>(v as string));

export async function loadSaved(appid: SavedKey): Promise<SavedItem[]> {
	try {
		const r = await rpc<{ ok: boolean; items?: SavedItem[] }>((backend as any).studio_saved_list(appid));
		return r.ok && Array.isArray(r.items) ? r.items.filter((x) => x && typeof x.id === 'string') : [];
	} catch {
		return [];
	}
}

/** Adds an entry (a cover also names its PNG in the work folder). Resolves to an error text, or '' when it worked. */
export async function putSaved(appid: SavedKey, item: SavedItem, workFile = ''): Promise<string> {
	try {
		const r = await rpc<{ ok: boolean; error?: string }>((backend as any).studio_saved_put(appid, JSON.stringify(item), workFile));
		return r.ok ? '' : r.error ?? 'Could not save it';
	} catch (e) {
		return String(e);
	}
}

/** Moves bookmarks made before the game was in the library (by its titles) into its own list. */
export async function adoptSaved(appid: number, names: string[]): Promise<number> {
	try {
		return (await rpc<{ ok: boolean; moved: number }>((backend as any).studio_saved_adopt(appid, JSON.stringify(names.filter(Boolean))))).moved ?? 0;
	} catch {
		return 0;
	}
}

export async function removeSaved(appid: SavedKey, id: string): Promise<boolean> {
	try {
		return !!(await rpc<{ ok: boolean }>((backend as any).studio_saved_remove(appid, id))).ok;
	} catch {
		return false;
	}
}

/** Copies a saved cover into the work folder and returns its work name (so the cover calls can read / apply it). */
export async function openSavedCover(appid: SavedKey, id: string): Promise<string | null> {
	try {
		const r = await rpc<{ ok: boolean; name?: string }>((backend as any).studio_saved_open(appid, id));
		return r.ok && r.name ? r.name : null;
	} catch {
		return null;
	}
}

export const picId = (item: SgdbItem, slot: ArtSlot) => `p${item.id}_${slot}`;
export const newCoverId = () => `c${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;

const coverUrls = new Map<string, string>(); // saved cover id -> picture URL (valid until the studio closes)
onCoversReleased(() => coverUrls.clear());

/** Saved covers whose picture could not be read (id -> the game key it was looked up by), for the card and Run diagnostics. */
const missing = new Map<string, SavedKey>();
export const savedCoverGone = (id: string) => missing.has(id);

async function loadCover(appid: SavedKey, id: string): Promise<void> {
	const file = await openSavedCover(appid, id);
	const url = file ? await workBlobUrl(file).catch(() => null) : null;
	if (url) {
		coverUrls.set(id, url);
		missing.delete(id);
	} else missing.set(id, appid);
}

// debugging aid and Run diagnostics (saved.covers)
(globalThis as any).__gpeSaved = { missing: () => [...missing], load: loadCover, forget: (id: string) => missing.delete(id) };

/** The picture URL of a saved cover (null while it loads, when it is gone, and for anything that is not a saved cover). */
export function useSavedCover(appid: SavedKey, sv: SavedItem | undefined): string | null {
	const id = sv?.kind === 'cover' ? sv.id : null;
	const [, setLoaded] = useState(0);
	useEffect(() => {
		if (!id || coverUrls.has(id)) return undefined;
		let dead = false;
		void loadCover(appid, id).then(() => {
			if (!dead) setLoaded((n) => n + 1);
		});
		return () => {
			dead = true;
		};
	}, [appid, id]);
	return id ? coverUrls.get(id) ?? null : null;
}
