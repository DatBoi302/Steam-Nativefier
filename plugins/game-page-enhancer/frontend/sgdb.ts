import { notifyPrefChanged } from './prefBus';
import { asJson } from './bridge';
import { applySgdbIcon, applySgdbPicture, type ApplyResult, type ArtSlot, type SlotInfo } from './artwork';

/**
 * SteamGridDB (https://www.steamgriddb.com): community artwork. The API key is the user's own (Settings -> Game Page -> API Keys, kept in
 * this app's storage only); every call goes through the backend (`sgdb.lua`: read endpoints only, cached, rests after a failure).
 * Thumbnails load straight from the CDN like any picture; applying downloads the full picture through the backend and hands it to Steam as
 * the game's custom artwork, which makes it the user's own art (never "official": the automatic refresh of official pictures leaves it alone).
 */

const KEY_STORAGE = 'gpe-key-sgdb';
export const getSgdbKey = (): string => {
	try {
		return (localStorage.getItem(KEY_STORAGE) ?? '').trim();
	} catch {
		return '';
	}
};
export const setSgdbKey = (k: string) => {
	try {
		if (k.trim()) localStorage.setItem(KEY_STORAGE, k.trim());
		else localStorage.removeItem(KEY_STORAGE);
		notifyPrefChanged();
	} catch (e) {
		console.warn('[GamePageEnhancer] could not save the SteamGridDB key: ' + String(e));
	}
};

export type SgdbItem = {
	id: number;
	score: number;
	style: string;
	width: number;
	height: number;
	nsfw: boolean;
	humor: boolean;
	epilepsy: boolean;
	url: string;
	thumb: string;
	mime: string;
	upvotes: number;
	downvotes: number;
	author?: { name?: string };
	/** set by `loadPictures`: it asks for the static and the animated pictures separately, so the two can be told apart (a png can be an animated png) */
	animated?: boolean;
};
export type SgdbGame = { id: number; name: string; verified?: boolean };
export type SgdbTarget = { by: 'steam' | 'game'; id: number };

export type Api<T> = { ok: true; data: T; page?: number; total?: number } | { ok: false; error: string; noKey?: boolean };

/** Debug aid (CDP): `__gpeSgdb.setMock(endpoint => jsonString)` answers the API calls locally, so the window can be tried without a key. */
let mock: ((endpoint: string) => string) | null = null;
(globalThis as any).__gpeSgdb = { setMock: (f: ((endpoint: string) => string) | null) => (mock = f) };

async function api<T>(endpoint: string): Promise<Api<T>> {
	if (mock) {
		const j = JSON.parse(mock(endpoint));
		return { ok: true, data: j.data as T, page: j.page, total: j.total };
	}
	const key = getSgdbKey();
	if (!key) return { ok: false, error: 'Add your SteamGridDB API key in the plugin settings (Game Page, API Keys).', noKey: true };
	try {
		const r = asJson<{ ok: boolean; status?: number; body?: string; error?: string }>(await backend.sgdb_call(endpoint, key));
		if (!r.ok || typeof r.body !== 'string') return { ok: false, error: r.error ?? 'SteamGridDB did not answer.', noKey: r.status === 401 || r.status === 403 };
		const j = JSON.parse(r.body);
		if (j && j.success === false) return { ok: false, error: String(j.errors?.[0] ?? 'SteamGridDB refused the request.') };
		return { ok: true, data: j.data as T, page: j.page, total: j.total };
	} catch (e) {
		return { ok: false, error: 'That did not work (is the plugin backend restarting?): ' + String(e) };
	}
}

/** Checks a key with one cheap call (the Settings "Test" button). */
export async function testSgdbKey(key?: string): Promise<{ ok: boolean; message: string }> {
	const k = (key ?? getSgdbKey()).trim();
	if (!k) return { ok: false, message: 'Enter a key first.' };
	try {
		const r = asJson<{ ok: boolean; status?: number; error?: string }>(await backend.sgdb_call('search/autocomplete/portal', k));
		return r.ok ? { ok: true, message: 'The key works.' } : { ok: false, message: r.error ?? 'The key was not accepted.' };
	} catch {
		return { ok: false, message: 'Could not test (is the plugin backend restarting?).' };
	}
}

export async function searchGames(term: string): Promise<Api<SgdbGame[]>> {
	return api<SgdbGame[]>(`search/autocomplete/${encodeURIComponent(term.trim())}`);
}

// ---- what each slot can ask for ---------------------------------------------------------------------------------------------

export type SlotSpec = { kind: 'grids' | 'heroes' | 'logos' | 'icons'; dims: string[]; styles: string[]; page: string };
export const SGDB_SPEC: Record<ArtSlot, SlotSpec> = {
	capsule: { kind: 'grids', dims: ['600x900', '342x482', '660x930'], styles: ['alternate', 'blurred', 'white_logo', 'material', 'no_logo'], page: 'grid' },
	wide: { kind: 'grids', dims: ['460x215', '920x430'], styles: ['alternate', 'blurred', 'white_logo', 'material', 'no_logo'], page: 'grid' },
	hero: { kind: 'heroes', dims: ['1920x620', '3840x1240', '1600x650'], styles: ['alternate', 'blurred', 'material'], page: 'hero' },
	logo: { kind: 'logos', dims: [], styles: ['official', 'white', 'black', 'custom'], page: 'logo' },
	icon: { kind: 'icons', dims: [], styles: ['official', 'custom'], page: 'icon' },
};

/** `styles` / `dims` per slot: a list of the ones to ask for (absent = all of them). */
export type SgdbFilters = { styles: Record<string, string[]>; dims: Record<string, string[]>; nsfw: boolean; humor: boolean; epilepsy: boolean; staticArt: boolean; animatedArt: boolean };
const FILTERS_KEY = 'gpe-sgdb-filters-v1';
export const DEFAULT_FILTERS: SgdbFilters = { styles: {}, dims: {}, nsfw: false, humor: true, epilepsy: false, staticArt: true, animatedArt: true };

/** Capsules, wide capsules and heroes can be animated; logos and icons are png only on SteamGridDB (no animated ones). */
export const canAnimate = (slot: ArtSlot) => slot === 'capsule' || slot === 'wide' || slot === 'hero';

export function loadFilters(): SgdbFilters {
	try {
		const raw = JSON.parse(localStorage.getItem(FILTERS_KEY) ?? 'null');
		return raw && typeof raw === 'object' ? { ...DEFAULT_FILTERS, ...raw } : { ...DEFAULT_FILTERS };
	} catch {
		return { ...DEFAULT_FILTERS };
	}
}
export function saveFilters(f: SgdbFilters) {
	try {
		localStorage.setItem(FILTERS_KEY, JSON.stringify(f));
	} catch {
		/* not kept */
	}
}

/**
 * One page (up to 50 pictures per kind) of a slot for a game. Static and animated pictures are asked for separately (so each one is known to
 * be animated or not) and merged by score; animated ones come as webp (or an animated png) and are only asked for where SteamGridDB has them.
 */
export async function loadPictures(slot: ArtSlot, target: SgdbTarget, f: SgdbFilters, page: number): Promise<Api<SgdbItem[]>> {
	const spec = SGDB_SPEC[slot];
	const base: string[] = [];
	const styles = f.styles[slot] ?? spec.styles;
	if (styles.length && styles.length < spec.styles.length) base.push('styles=' + styles.join(','));
	const dims = f.dims[slot] ?? spec.dims;
	if (spec.dims.length) base.push('dimensions=' + (dims.length ? dims : spec.dims).join(','));
	base.push(`nsfw=${f.nsfw ? 'any' : 'false'}`, `humor=${f.humor ? 'any' : 'false'}`, `epilepsy=${f.epilepsy ? 'any' : 'false'}`);
	if (page > 0) base.push('page=' + page);
	const ask = (kind: 'static' | 'animated') => {
		// logos and icons are png only on SteamGridDB: asking for jpeg there is a 400
		const mimes = spec.kind === 'logos' || spec.kind === 'icons' ? 'image/png' : kind === 'animated' ? 'image/webp,image/png' : 'image/png,image/jpeg';
		return api<SgdbItem[]>(`${spec.kind}/${target.by}/${target.id}?${[...base, `types=${kind}`, `mimes=${mimes}`].join('&')}`);
	};
	const wantAnimated = canAnimate(slot) && f.animatedArt;
	const wantStatic = f.staticArt || !wantAnimated;
	// one after the other, never together: the backend crashed once (0xC0000005) while two of these calls were in flight during a rebuild; the cause was not pinned down, one at a time costs little
	const a = wantStatic ? await ask('static') : null;
	const b = wantAnimated ? await ask('animated') : null;
	(globalThis as any).__gpeSgdb.lastRaw = [a, b]; // debug aid (CDP)
	if (a && !a.ok) return a;
	if (b && !b.ok && !a) return b;
	const out: SgdbItem[] = [...(a && a.ok ? a.data : []), ...(b && b.ok ? b.data.map((i) => ({ ...i, animated: true })) : [])];
	const sorted = out.sort((x, y) => y.score - x.score);
	(globalThis as any).__gpeSgdb.last = sorted; // debug aid (CDP): the items of the last page
	return { ok: true, data: sorted, page };
}

export const sgdbPageUrl = (slot: ArtSlot, item: SgdbItem) => `https://www.steamgriddb.com/${SGDB_SPEC[slot].page}/${item.id}`;

/** The game's own page on steamgriddb.com (a Steam AppID redirects to it). */
export const sgdbGameUrl = (t: SgdbTarget) => `https://www.steamgriddb.com/${t.by === 'game' ? 'game' : 'steam'}/${t.id}`;

// ---- applying -----------------------------------------------------------------------------------------------------------------

/** Downloads the full picture and sets it as the custom artwork of `target` (the user's own art from then on). */
export async function applySgdb(info: SlotInfo, target: number, item: SgdbItem, replacing: boolean): Promise<ApplyResult> {
	if (info.slot === 'icon') return applySgdbIcon(target, item.url, async () => asJson<{ ok: boolean; path?: string; error?: string }>(await backend.sgdb_icon_file(item.url)));
	return applySgdbPicture(info, target, item.url, replacing);
}

export function openPluginSettings() {
	try {
		const api = (window as any).MILLENNIUM_API;
		if (typeof api?.openQuickAccess === 'function') api.openQuickAccess({ plugin: 'dev.hudock.gamepageenhancer' });
		else (window as any).SteamUIStore?.Navigate?.('/millennium/settings');
	} catch (e) {
		console.warn('[GamePageEnhancer] could not open the plugin settings: ' + String(e));
	}
}
