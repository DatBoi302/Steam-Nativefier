import { asJson } from './bridge';
import { breaks } from './diag/breaks';
import { xboxPage, xboxProduct } from './xbox';
import type { AppInfo } from './matchStore';
import { getStoreLookup } from './prefs';
import { importRecords } from './importer';
import { identifyStore } from './storeOrigin';
import { retroInfo, retroLink } from './retro';

/**
 * Page facts for a non-Steam game with no Steam match (backend: storepage.lua): description, developers, publishers, genres, release date
 * and the store's pictures, in the shape of a matched game's facts (AppInfo), so Steam's Game Info drawer and our About panel show them the
 * same way. Asked by store id when the store is proven (GOG id / Epic app name), else by title. The backend keeps every page on disk with its
 * pictures; the user's switch "Look games up by their store id" off = only what is kept.
 */

export type StorePics = { cover?: string; background?: string; logo?: string };
export type StorePage = AppInfo & {
	key?: string;
	/** itch.io: the page's own text, tags, state ("In development") and rating */
	about?: string;
	tags?: string[];
	status?: string;
	rating?: { stars: number; count: number };
	store?: string;
	id?: string;
	url?: string;
	sources?: string[];
	steam?: number[];
	screenshots?: string[];
	/** the pictures' web addresses */
	images?: StorePics;
	/** the same pictures kept on disk */
	files?: StorePics;
};

const pages = new Map<string, Promise<StorePage>>();

/** The itch.io page of a game added from there, or undefined. */
export function itchPageOf(appid: number): string | undefined {
	const r = importRecords()[String(appid >>> 0)];
	return r?.store === 'itch' ? r.page?.match(/^https:\/\/[\w-]+\.itch\.io\/[\w-]+/)?.[0] : undefined;
}

/** The Xbox product of a game added from there. */
const xboxOf = (appid: number): string | undefined => {
	const r = importRecords()[String(appid >>> 0)];
	return r?.store === 'xbox' ? r.id : undefined;
};
/** Its own store describes it: no box asking for a Steam match (the card at the bottom still offers one). */
export const hasOwnPage = (appid: number): boolean => !!itchPageOf(appid) || (!!xboxOf(appid) && !breaks.xbox);

async function xboxStorePage(id: string): Promise<StorePage | null> {
	const p = getStoreLookup() ? await xboxProduct(id).catch(() => null) : null;
	if (!p) return null;
	const t = p.text;
	const list = (x?: string): string[] => (x ? [x] : []);
	return {
		ok: true, key: 'xbox:' + id, store: 'xbox', id, url: xboxPage(id), sources: ['Microsoft Store'], about: t.about, short_description: t.short, genres: t.genres, tags: t.tags, screenshots: t.shots,
		developers: list(t.made), publishers: t.published === t.made ? [] : list(t.published), release_date: t.released, rating: t.rating, images: { cover: p.cover, background: p.hero },
	} as StorePage;
}

/** The page for a shortcut, or null when no source knows the game. */
export async function getStorePage(appid: number, title: string): Promise<StorePage | null> {
	const link = retroLink(appid);
	if (link) {
		// a console game: what RetroAchievements says about it, never a PC game of the same name
		const i = await retroInfo(appid);
		return i ? { ok: true, key: 'retro:' + link.id, store: 'retro', id: String(link.id), screenshots: i.shots, genres: i.genre ? [i.genre] : [], developers: i.developer ? [i.developer] : [], publishers: i.publisher ? [i.publisher] : [], release_date: i.released } : null;
	}
	const xbox = xboxOf(appid);
	if (xbox) return xboxStorePage(xbox);
	const o = await identifyStore(appid);
	const itch = itchPageOf(appid);
	const byId = !!o?.id && o.sure !== false && (o.store === 'gog' || o.store === 'epic');
	const store = itch ? 'itch' : byId ? (o?.store ?? '') : '';
	const id = itch ?? (byId ? (o?.id ?? '') : '');
	const t = (byId && o?.title) || title;
	if (!id && !t) return null;
	const online = getStoreLookup();
	const key = `${store}:${id}:${t}:${online}`;
	let p = pages.get(key);
	if (!p) {
		p = Promise.resolve(backend.store_page(store, id, t, online))
			.then((s) => asJson<StorePage>(s))
			.catch((): StorePage => ({ ok: false }));
		pages.set(key, p);
	}
	const page = await p;
	return page.ok ? page : null;
}

const kept = new Map<string, Promise<{ b64: string; ext: string } | null>>();

/** A picture kept with the page, read through the backend (the page's own folder only). */
export function keptPicture(path?: string): Promise<{ b64: string; ext: string } | null> {
	if (!path) return Promise.resolve(null);
	let p = kept.get(path);
	if (!p) {
		p = Promise.resolve(backend.store_page_picture(path))
			.then((s) => asJson<{ ok: boolean; b64?: string; ext?: string }>(s))
			.then((r) => (r.ok && r.b64 && r.ext ? { b64: r.b64, ext: r.ext } : null))
			.catch(() => null);
		kept.set(path, p);
	}
	return p;
}

const dataUrl = (pic: { b64: string; ext: string } | null) => (pic ? `data:image/${pic.ext === 'jpg' ? 'jpeg' : pic.ext};base64,${pic.b64}` : null);

function loads(url: string): Promise<boolean> {
	return new Promise((done) => {
		const i = new Image();
		const t = setTimeout(() => done(false), 15_000);
		i.onload = () => (clearTimeout(t), done(i.naturalWidth > 0));
		i.onerror = () => (clearTimeout(t), done(false));
		i.src = url;
	});
}

/** The page's picture of one kind as an address that loads: the web address, else the kept file (offline, or the store moved it). */
export async function pagePicture(page: StorePage | null | undefined, kind: keyof StorePics): Promise<string | null> {
	const web = page?.images?.[kind];
	if (web && (await loads(web))) return web;
	return dataUrl(await keptPicture(page?.files?.[kind]));
}

/** Where the page's facts came from, for a tooltip ("GOG games database, GOG"). */
export const pageSources = (page?: StorePage | null) => (page?.sources ?? []).join(', ');
