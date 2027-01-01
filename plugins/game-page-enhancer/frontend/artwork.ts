import { refreshShortcutIcon } from './appOverviewRefresh';
import { asJson } from './bridge';
import { forgetIcon, rememberNewIcon } from './libraryList';
import { breaks } from './diag/breaks';
import { getSlimArt, isIconLocked } from './prefs';
import { MAX_LOGO, MAX_W, SLIM_FROM, slimPicture } from './slimArt';
import { setSteamIcon } from './steamIcon';
import { resolveSteamId3 } from './steamUser';

/**
 * Default artwork for a game: the OFFICIAL pictures Steam's own store serves for a Steam game, applied to a non-Steam
 * shortcut through the same call Steam's own "Set custom artwork" dialog uses (`SteamClient.Apps.SetCustomArtworkForApp`).
 * Nothing is applied unless the user asks, and a slot that already holds custom art is never replaced without an explicit
 * "replace" (see artworkPanel.tsx).
 *
 * Asset types of that call: 0 vertical capsule, 1 hero, 2 logo, 3 wide capsule. There is NO icon type: any other number
 * silently writes the wide-capsule file (checked live: types 4 and 5 both produced `<id>.jpg`, which would have replaced the
 * wide capsule with the icon). A shortcut's icon is set the way Steam's own Properties dialog does it:
 * `SteamClient.Apps.SetShortcutIcon(appid, <file on disk>)`. The store CDN (`shared.fastly.steamstatic.com`) sends CORS
 * headers, so the four pictures are fetched right here; the icon lives on the community CDN, which does not, so the backend
 * downloads that one to a file.
 */

export type ArtSlot = 'capsule' | 'wide' | 'hero' | 'logo' | 'icon';

export type SlotInfo = {
	slot: ArtSlot;
	/** SetCustomArtworkForApp asset type (-1: the icon, which has its own call) */
	type: number;
	label: string;
	hint: string;
	/** Candidate official URLs, best first (the icon has none: the backend looks it up). */
	urls: (appid: number) => string[];
	/** preview box (px) used in the list */
	preview: { w: number; h: number };
	/** the big hover preview: frame width / height, and the widest one card may be */
	peek: { ratio: number; maxW: number };
};

const STORE = 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/';

export const SLOTS: SlotInfo[] = [
	{ slot: 'capsule', type: 0, label: 'Library Capsule', hint: 'The cover in your library grid', urls: (id) => [`${STORE}${id}/library_600x900_2x.jpg`, `${STORE}${id}/library_600x900.jpg`], preview: { w: 30, h: 45 }, peek: { ratio: 2 / 3, maxW: 260 } },
	{ slot: 'wide', type: 3, label: 'Wide Capsule', hint: 'The wide picture in Recent Games', urls: (id) => [`${STORE}${id}/header.jpg`], preview: { w: 68, h: 32 }, peek: { ratio: 460 / 215, maxW: 460 } },
	{ slot: 'hero', type: 1, label: 'Page Header (Hero)', hint: 'Background of the game page', urls: (id) => [`${STORE}${id}/library_hero.jpg`], preview: { w: 76, h: 25 }, peek: { ratio: 1920 / 620, maxW: 620 } },
	{ slot: 'logo', type: 2, label: 'Game Logo', hint: 'The title logo over the page header', urls: (id) => [`${STORE}${id}/logo.png`], preview: { w: 68, h: 32 }, peek: { ratio: 16 / 9, maxW: 420 } },
	{ slot: 'icon', type: -1, label: 'Icon', hint: 'The small icon in your game list', urls: () => [], preview: { w: 32, h: 32 }, peek: { ratio: 1, maxW: 160 } },
];

export type ArtState = Partial<Record<ArtSlot, string>>;

/** Byte sizes of a game's custom art files, by slot ({} when unknown). */
export async function getArtSizes(appid: number): Promise<Partial<Record<ArtSlot, number>>> {
	try {
		const id3 = await resolveSteamId3();
		if (!id3) return {};
		return asJson<{ sizes?: Partial<Record<ArtSlot, number>> }>(await backend.art_sizes(id3, appid)).sizes ?? {};
	} catch {
		return {};
	}
}

/** A custom picture as Steam has it now. */
async function readCustom(file: string): Promise<string | null> {
	const res = await fetch(`https://steamloopback.host/customimages/${file.replace(/^.*[\\/]/, '')}?t=${Date.now()}`);
	if (!res.ok) return null;
	const a = new Uint8Array(await res.arrayBuffer());
	let bin = '';
	for (let i = 0; i < a.length; i += 0x8000) bin += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000) as unknown as number[]);
	return btoa(bin);
}
const widest = (slot: SlotInfo): number => (slot.slot === 'logo' ? MAX_LOGO : MAX_W);

/**
 * Replaces a big custom art file the game already has with a lighter copy (same file name). The original is copied to the plugin's
 * `art_originals` folder first; nothing is written when that copy fails or the picture would not get smaller.
 */
export async function lightenArt(target: number, slot: SlotInfo, file: string, onProgress?: (done: number, total: number) => void): Promise<'done' | 'small' | 'failed'> {
	try {
		const name = file.replace(/^.*[\\/]/, '');
		const was = await readCustom(name);
		if (!was) return 'failed';
		const s = await slimPicture(was, onProgress, widest(slot));
		if (!s) return 'small';
		const id3 = await resolveSteamId3();
		if (!id3 || !asJson<{ ok: boolean }>(await backend.art_keep_original(id3, name, false)).ok) return 'failed';
		const ext = name.split('.').pop() ?? 'png';
		await sc().Apps.SetCustomArtworkForApp(target, s.b64, ext, slot.type);
		noteWrite(target, { slot, b64: s.b64, ext });
		return 'done';
	} catch (e) {
		console.warn('[GamePageEnhancer] could not make ' + slot.slot + ' lighter: ' + String(e));
		return 'failed';
	}
}

export async function getArtState(appid: number): Promise<ArtState | null> {
	// null = unknown (no account folder, backend not answering): NEVER the same as {} ("no custom art"), or a failed read would let "Apply all" overwrite custom artwork without asking
	try {
		const id3 = await resolveSteamId3();
		if (!id3) return null;
		const r = asJson<{ ok: boolean; slots?: ArtState }>(await backend.art_state(id3, appid));
		return r.ok ? r.slots ?? {} : null;
	} catch (e) {
		console.warn('[GamePageEnhancer] art_state failed: ' + String(e));
		return null;
	}
}


// ---- which slots hold the official picture THIS plugin applied (so they are not treated as the user's own custom art) ------------

const KEY_APPLIED = 'gpe-art-applied-v1';
type AppliedRec = { sig: string; ext: string; real: number; at: number };

function appliedAll(): Record<string, Record<string, AppliedRec>> {
	try {
		const raw = JSON.parse(localStorage.getItem(KEY_APPLIED) ?? '{}');
		return raw && typeof raw === 'object' ? raw : {};
	} catch {
		return {};
	}
}

/** A cheap fingerprint of a picture (length + a 32-bit hash of the base64 text). */
export function sigOf(b64: string): string {
	let h = 5381;
	for (let i = 0; i < b64.length; i++) h = ((h << 5) + h + b64.charCodeAt(i)) | 0;
	return `${b64.length}:${(h >>> 0).toString(36)}`;
}

function markApplied(target: number, slot: string, rec: AppliedRec) {
	const all = appliedAll();
	(all[String(target)] ??= {})[slot] = rec;
	try {
		localStorage.setItem(KEY_APPLIED, JSON.stringify(all));
	} catch {
		/* storage full: the slot simply counts as custom */
	}
}

export function unmarkApplied(target: number, slot: string) {
	const all = appliedAll();
	if (!all[String(target)]?.[slot]) return;
	delete all[String(target)][slot];
	if (!Object.keys(all[String(target)]).length) delete all[String(target)];
	try {
		localStorage.setItem(KEY_APPLIED, JSON.stringify(all));
	} catch {
		/* ignore */
	}
}

export const getApplied = (target: number): Record<string, AppliedRec> => appliedAll()[String(target)] ?? {};

/**
 * True when the file now in `slot` is the official picture this plugin applied (same file type as then): it is "Official", not the
 * user's own art, so it can be replaced or refreshed without the second click. A slot someone else changed since (another file type) counts as custom.
 */
export function isOurOfficial(target: number, slot: string, file?: string): boolean {
	const rec = getApplied(target)[slot];
	if (!rec?.real || !file) return false; // real 0 is filler (below), not official art
	if (slot === 'icon') return true;
	return file.toLowerCase().endsWith('.' + rec.ext);
}

/** An icon has no file of its own to look at: it is Steam's only while the last icon put there was the official one of this very game. */
export const iconIsOfficial = (target: number, real: number): boolean => !!real && getApplied(target).icon?.real === real;

/** A stand-in picture for a game with no Steam match (fillerArt.ts): official art replaces it once the game is matched. */
export const markFiller = (target: number, slot: string, ext: string) => markApplied(target, slot, { sig: '', ext, real: 0, at: Date.now() });

const sc = () => (globalThis as any).SteamClient;

/** Where the icon of a Steam game can be fetched from / shown from (null when Steam has none on record). */
export async function getIconUrls(real: number): Promise<{ fetch: string; show: string } | null> {
	try {
		const r = asJson<{ ok: boolean; fetch?: string; show?: string }>(await backend.art_icon_url(real));
		return r.ok && r.fetch && r.show ? { fetch: r.fetch, show: r.show } : null;
	} catch {
		return null;
	}
}

type Picture = { b64: string; ext: string };

async function viaWindow(url: string): Promise<Picture | null> {
	try {
		const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
		if (!res.ok) return null;
		const blob = await res.blob();
		if (!/^image\/(jpeg|png)$/.test(blob.type)) return null;
		const dataUrl: string = await new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => resolve(String(reader.result));
			reader.onerror = () => reject(reader.error);
			reader.readAsDataURL(blob);
		});
		return { b64: dataUrl.slice(dataUrl.indexOf('base64,') + 7), ext: blob.type === 'image/png' ? 'png' : 'jpg' };
	} catch {
		return null;
	}
}

/** Like `viaBackend`, for pictures too big for one answer (animated art: Millennium caps an RPC answer at 8 MiB): fetched in 3 MiB parts and joined. */
export async function viaBackendParts(url: string): Promise<Picture | null> {
	try {
		const bits: string[] = [];
		let ext = '';
		let parts = 1;
		for (let i = 0; i < parts; i++) {
			const r = asJson<{ ok: boolean; b64?: string; ext?: string; parts?: number; error?: string }>(await backend.art_fetch_part(url, i));
			if (!r.ok || !r.b64) {
				(globalThis as any).__gpeArtErr = r.error ?? 'no answer'; // debug aid (CDP): why the last download failed
				return null;
			}
			parts = r.parts ?? 1;
			ext = r.ext ?? ext;
			bits.push(r.b64);
		}
		(globalThis as any).__gpeArtErr = '';
		return ext ? { b64: bits.join(''), ext } : null;
	} catch (e) {
		(globalThis as any).__gpeArtErr = 'threw: ' + String(e);
		return null;
	}
}

export async function viaBackend(url: string): Promise<Picture | null> {
	try {
		const r = asJson<{ ok: boolean; b64?: string; ext?: string; error?: string }>(await backend.art_fetch(url));
		(globalThis as any).__gpeArtErr = r.ok ? '' : (r.error ?? 'no answer'); // debug aid (CDP): why the last download failed
		return r.ok && r.b64 && r.ext ? { b64: r.b64, ext: r.ext } : null;
	} catch (e) {
		(globalThis as any).__gpeArtErr = 'threw: ' + String(e);
		return null;
	}
}

// ---- the real asset paths -------------------------------------------------------------------------------------------------
// Games published or re-uploaded since ~2024 keep their pictures in a hash folder (`apps/<id>/<hash>/library_capsule_2x.jpg`), so the
// fixed `apps/<id>/library_600x900_2x.jpg` 404s for them. Steam's key-less store API names the real files.

const STORE_ROOT = 'https://shared.fastly.steamstatic.com/store_item_assets/';
const ASSET_KEYS: Partial<Record<ArtSlot, string[]>> = {
	capsule: ['library_capsule_2x', 'library_capsule'],
	wide: ['header_2x', 'header'],
	hero: ['library_hero_2x', 'library_hero'],
	logo: ['library_logo'],
};
const storeUrlCache = new Map<number, { at: number; ok: boolean; urls: Promise<Partial<Record<ArtSlot, string[]>>> }>();

/** Candidate URLs per slot as Steam lists them for game `real` (best first). Empty when the store API does not answer (retried after a minute). The promise is cached, so slots asking at the same moment share one request. */
export function resolveStoreUrls(real: number): Promise<Partial<Record<ArtSlot, string[]>>> {
	const hit = storeUrlCache.get(real);
	if (hit && Date.now() - hit.at < (hit.ok ? 6 * 3600_000 : 60_000)) return hit.urls;
	const entry = { at: Date.now(), ok: false, urls: Promise.resolve<Partial<Record<ArtSlot, string[]>>>({}) };
	entry.urls = (async () => {
		const urls: Partial<Record<ArtSlot, string[]>> = {};
		try {
			const input = JSON.stringify({ ids: [{ appid: real }], context: { language: 'english', country_code: 'US' }, data_request: { include_assets: true } });
			const res = await fetch('https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=' + encodeURIComponent(input), { signal: AbortSignal.timeout(20_000) });
			if (res.ok) {
				const assets = (await res.json())?.response?.store_items?.[0]?.assets;
				const fmt: unknown = assets?.asset_url_format;
				if (assets && typeof fmt === 'string' && fmt.includes('${FILENAME}')) {
					entry.ok = true;
					for (const [slot, keys] of Object.entries(ASSET_KEYS)) {
						const list = (keys ?? []).map((k) => assets[k]).filter((f): f is string => typeof f === 'string' && /^[\w\/.\-]+$/.test(f)).map((f) => STORE_ROOT + fmt.replace('${FILENAME}', f));
						if (list.length) urls[slot as ArtSlot] = list;
					}
				}
			}
		} catch {
			/* offline / blocked: the fixed paths are still tried */
		}
		// Steam's own app details name every library picture, the logo included (the store API above lists no logo at all, which is why newer games
		// showed none): `libraryAssets.strLogoImage` = "<hash>/logo.png". Works for games the user does not own too (RequestAppDetails).
		try {
			const store = (globalThis as any).appDetailsStore;
			if (store?.RequestAppDetails) {
				await Promise.race([store.RequestAppDetails(real), new Promise((r) => setTimeout(r, 5000))]);
				const la = store.GetAppDetails?.(real)?.libraryAssets;
				const files: Partial<Record<ArtSlot, unknown>> = { capsule: la?.strCapsuleImage, wide: la?.strHeaderImage, hero: la?.strHeroImage, logo: la?.strLogoImage };
				for (const [slot, f] of Object.entries(files)) {
					if (typeof f !== 'string' || !/^[\w\/.\-]+$/.test(f)) continue;
					const url = `${STORE_ROOT}steam/apps/${real}/${f}`;
					urls[slot as ArtSlot] = [...new Set([...(urls[slot as ArtSlot] ?? []), url])];
					entry.ok = true;
				}
			}
		} catch {
			/* no app details: what the store API gave stays */
		}
		return urls;
	})();
	storeUrlCache.set(real, entry);
	return entry.urls;
}

/** Every URL worth trying for a slot: Steam's own listing first, the fixed paths as the fallback. */
export async function candidateUrls(slot: SlotInfo, real: number): Promise<string[]> {
	const found = (await resolveStoreUrls(real))[slot.slot] ?? [];
	return [...new Set([...found, ...slot.urls(real)])];
}

/** The official picture for a slot of Steam game `real`, or null when Steam has none for it. */
export async function fetchOfficial(slot: SlotInfo, real: number): Promise<Picture | null> {
	if (slot.slot === 'icon') {
		const icon = await getIconUrls(real);
		return icon ? viaBackend(icon.fetch) : null;
	}
	for (const url of await candidateUrls(slot, real)) {
		const pic = (await viaWindow(url)) ?? (await viaBackend(url));
		if (pic) return pic;
	}
	return null;
}

/** The standard-size file beside a double-size one ("header_2x.jpg" -> "header.jpg"; each can sit in a hash folder of its own), '' when there is none. Pure. */
export function smallTwin(urls: string[]): string {
	const name = (u: string): string => u.replace(/[?#].*$/, '').replace(/^.*\//, '');
	const big = name(urls[0] ?? '');
	return /_2x\.\w+$/.test(big) ? (urls.find((u) => name(u) === big.replace(/_2x(\.\w+)$/, '$1')) ?? '') : '';
}

/**
 * Is Steam's picture still the one we set (`sig`)? "sharper": the same picture, which Steam also has in double size (set before the plugin asked for
 * those): that is no news for the user. "new": Steam really shows another picture now.
 */
export async function officialNews(slot: SlotInfo, real: number, sig: string): Promise<'same' | 'sharper' | 'new'> {
	const now = await fetchOfficial(slot, real);
	if (!now || sigOf(now.b64) === sig) return 'same';
	const twin = breaks.artsharp ? '' : smallTwin(await candidateUrls(slot, real));
	const small = twin ? ((await viaWindow(twin)) ?? (await viaBackend(twin))) : null;
	return small && sigOf(small.b64) === sig ? 'sharper' : 'new';
}

/** Is the file in this slot, by its size, still the one the record is about? (another picture put there since can have the same file type) */
export const stillOurs = (sig: string, bytes: number | undefined): boolean => !!bytes && Math.ceil(bytes / 3) * 4 === Number(sig.split(':')[0]);

export type ApplyResult = 'applied' | 'missing' | 'failed' | 'locked';

/**
 * Steam's custom-image URLs carry `?v=<rt_custom_image_mtime>`, in whole SECONDS and shared by every slot of a game. Two writes
 * inside one second (Apply all writes four) keep one URL: the page loads the header after the FIRST write, still the old file, and
 * keeps that picture under the URL even when the new file lands (seen: Apply all leaving the old header until a page change). So
 * whenever writes collide, the last picture is written once more in a fresh second: every URL changes and the page loads the final
 * files.
 */
const lastSet = new Map<number, { at: number; slot: SlotInfo; b64: string; ext: string }>();
const touchTimers = new Map<number, ReturnType<typeof setTimeout>>();
const lastAnyWrite = new Map<number, number>();
function noteWrite(target: number, set?: { slot: SlotInfo; b64: string; ext: string }, cleared?: SlotInfo) {
	const now = Date.now();
	const prev = lastSet.get(target);
	const prevAt = lastAnyWrite.get(target) ?? 0;
	lastAnyWrite.set(target, now);
	if (set) lastSet.set(target, { at: now, ...set });
	else if (cleared && prev?.slot.slot === cleared.slot) lastSet.delete(target); // never write back a picture that was just removed
	if (now - prevAt > 1100) {
		// no collision: nothing to write again later, so the picture is not kept in memory
		if (!touchTimers.has(target)) lastSet.delete(target);
		return;
	}
	clearTimeout(touchTimers.get(target));
	touchTimers.set(
		target,
		setTimeout(() => {
			touchTimers.delete(target);
			const last = lastSet.get(target);
			lastSet.delete(target);
			if (last) void sc().Apps.SetCustomArtworkForApp(target, last.b64, last.ext, last.slot.type).catch((): void => undefined);
		}, 1150),
	);
}

/**
 * Writes one slot's custom art. Set alone overwrites a file of the same type, so the old file is cleared only when the extension
 * changes (Steam prefers a .jpg over a .png of the same slot, both would stay).
 */
export async function writeArt(target: number, slot: SlotInfo, b64: string, ext: string, replacing: boolean, current?: string, onSlim?: (done: number, total: number) => void): Promise<void> {
	if (slot.slot !== 'icon' && b64.length > (SLIM_FROM * 4) / 3 && getSlimArt()) {
		const s = await slimPicture(b64, onSlim, widest(slot));
		if (s) {
			console.log(`[GamePageEnhancer] ${slot.slot} of ${target} made lighter: ${Math.round(s.before / 1048576)} MB -> ${Math.round(s.after / 1048576)} MB (${s.frames} frames)`);
			b64 = s.b64;
		}
	}
	let old: { b64: string; ext: string } | null = null; // cleared before the new one is written: it comes back if Steam refuses that one
	if (replacing) {
		const want = ext.toLowerCase() === 'jpeg' ? 'jpg' : ext.toLowerCase();
		// the caller usually knows the file already (the artwork panel holds the slot list): no extra backend call then
		const cur = current ?? (await getArtState(target))?.[slot.slot];
		if (!cur || cur.split('.').pop()?.toLowerCase() !== want) {
			const was = cur ? await readCustom(cur).catch(() => null) : null;
			if (was) old = { b64: was, ext: cur!.split('.').pop()!.toLowerCase() };
			await sc().Apps.ClearCustomArtworkForApp(target, slot.type);
			noteWrite(target, undefined, slot);
		}
	}
	try {
		await sc().Apps.SetCustomArtworkForApp(target, b64, ext, slot.type);
	} catch (e) {
		if (old && !breaks.artgone) {
			await sc().Apps.SetCustomArtworkForApp(target, old.b64, old.ext, slot.type);
			noteWrite(target, { slot, ...old });
		}
		throw e;
	}
	noteWrite(target, { slot, b64, ext });
}

/**
 * Sets the official artwork of Steam game `real` as the custom artwork of `target`. The old custom file is cleared first
 * only when the caller says the slot is being replaced, so a failed download never costs the user their art.
 */
export async function applyOfficial(slot: SlotInfo, target: number, real: number, replacing: boolean, current?: string): Promise<ApplyResult> {
	if (slot.slot === 'icon') return applyIcon(target, real);
	const pic = await fetchOfficial(slot, real);
	if (!pic) return 'missing';
	try {
		await writeArt(target, slot, pic.b64, pic.ext, replacing, current);
		markApplied(target, slot.slot, { sig: sigOf(pic.b64), ext: pic.ext === 'png' ? 'png' : 'jpg', real, at: Date.now() });
		return 'applied';
	} catch (e) {
		console.warn('[GamePageEnhancer] could not set ' + slot.slot + ' artwork: ' + String(e));
		return 'failed';
	}
}

const SHORTCUT_MIN = 0x80000000; // shortcut app ids have the high bit set

/** The picture file we just handed to SetShortcutIcon, read back from disk (no second download). */
async function viaFile(path: string): Promise<Picture | null> {
	try {
		const r = asJson<{ ok: boolean; mime?: string; b64?: string }>(await backend.read_picture_file(path));
		return r.ok && r.b64 ? { b64: r.b64, ext: r.mime === 'image/png' ? 'png' : 'jpg' } : null;
	} catch {
		return null; // backend busy or restarting: the caller tries again
	}
}

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * After SetShortcutIcon: Steam only reads the new picture at its next start, so the library gets it from us now. The picture comes from the
 * file on disk first (the web copy only as a fallback) and is tried three times, so a busy backend or a slow network no longer leaves the old
 * icon (or Steam's placeholder for an uninstalled game) until Steam restarts. Resolves false when every try failed.
 */
async function showShortcutIcon(target: number, file: string | undefined, url: string): Promise<boolean> {
	for (let attempt = 0; attempt < 3; attempt++) {
		const pic = (file ? await viaFile(file) : null) ?? (url ? await viaBackend(url) : null);
		if (pic) {
			const dataUrl = `data:image/${pic.ext === 'png' ? 'png' : 'jpeg'};base64,${pic.b64}`;
			refreshShortcutIcon(target, dataUrl);
			// Steam draws a placeholder for a game whose exe is gone, whatever its icon says: the list shows our own copy there
			if (await rememberNewIcon(target, dataUrl)) return true;
		}
		await pause(1500 * (attempt + 1));
	}
	forgetIcon(target); // the kept copy is of the old icon: better remembered again from what Steam draws than shown wrong
	console.warn('[GamePageEnhancer] the new icon of ' + target + ' could not be shown before Steam restarts');
	return false;
}

/** Sets the official icon of Steam game `real` as the list icon of shortcut `target` (Steam converts and keeps it as `<id>_icon.jpg`). */
async function applyIcon(target: number, real: number): Promise<ApplyResult> {
	if (isIconLocked(target)) return 'locked'; // "do not replace this icon"
	try {
		const r = asJson<{ ok: boolean; path?: string; error?: string }>(await backend.art_icon_file(real));
		// "missing" only when Steam really has no icon for the game; a download that did not work is a failure to try again
		if (!r.ok || !r.path) return /has no icon on record/i.test(r.error ?? '') ? 'missing' : 'failed';
		await sc().Apps.SetShortcutIcon(target, r.path);
		markApplied(target, 'icon', { sig: '', ext: 'ico', real, at: Date.now() });
		await showShortcutIcon(target, r.path, (await getIconUrls(real))?.fetch ?? '');
		return 'applied';
	} catch (e) {
		console.warn('[GamePageEnhancer] could not set the icon: ' + String(e));
		return 'failed';
	}
}

/** Sets a picture file as the list icon of shortcut `target`. */
export async function applyIconFile(target: number, path: string): Promise<boolean> {
	if (isIconLocked(target)) return false;
	await sc().Apps.SetShortcutIcon(target, path);
	unmarkApplied(target, 'icon');
	const shown = await showShortcutIcon(target, path, '');
	window.dispatchEvent(new CustomEvent('gpe-art-changed', { detail: { appid: target } }));
	return shown;
}

/** Steam serves the files of `userdata/<id>/config/grid` here (what a game's custom art is). */
export const customArtUrl = (file: string | undefined, stamp: number) => (file ? `https://steamloopback.host/customimages/${file.replace(/^.*[\\/]/, '')}?t=${stamp}` : null);

/** Sets a picture from SteamGridDB (downloaded through the backend) as the custom artwork of `target`: the user's own art, so it is not tracked as "official". */
export async function applySgdbPicture(slot: SlotInfo, target: number, url: string, replacing: boolean): Promise<ApplyResult> {
	const pic = await viaBackendParts(url);
	const dbg = ((globalThis as any).__gpeArtLast = { url, got: !!pic, ext: pic?.ext, size: pic?.b64.length, error: '' }); // debug aid (CDP)
	if (!pic) return 'failed';
	try {
		// Steam's own server (`steamloopback.host/customimages`) only serves .png / .jpg names as pictures: a .webp file is kept but answered as a
		// 40-byte placeholder. An animated webp is therefore stored under the name `.png` (the browser decodes by content, so it still plays).
		await writeArt(target, slot, pic.b64, pic.ext === 'webp' || pic.ext === 'gif' ? 'png' : pic.ext, replacing);
		unmarkApplied(target, slot.slot);
		window.dispatchEvent(new Event('gpe-art-changed'));
		return 'applied';
	} catch (e) {
		dbg.error = String(e);
		console.warn('[GamePageEnhancer] could not set ' + slot.slot + ' artwork: ' + String(e));
		return 'failed';
	}
}

/** Sets a SteamGridDB picture as the list icon of shortcut `target`. */
export async function applySgdbIcon(target: number, url: string, download: () => Promise<{ ok: boolean; path?: string; error?: string }>): Promise<ApplyResult> {
	if (isIconLocked(target)) return 'locked';
	if (target < SHORTCUT_MIN) {
		// a real Steam game has no "set icon" call: its cached icon files are replaced (with a backup), see steamIcon.ts
		const pic = await viaBackend(url);
		if (!pic || !(await setSteamIcon(target, `data:image/${pic.ext === 'jpg' ? 'jpeg' : pic.ext};base64,${pic.b64}`)).ok) return 'failed';
		window.dispatchEvent(new Event('gpe-art-changed'));
		return 'applied';
	}
	try {
		const r = await download();
		if (!r.ok || !r.path) return 'failed';
		await sc().Apps.SetShortcutIcon(target, r.path);
		unmarkApplied(target, 'icon');
		await showShortcutIcon(target, r.path, url);
		window.dispatchEvent(new Event('gpe-art-changed'));
		return 'applied';
	} catch (e) {
		console.warn('[GamePageEnhancer] could not set the icon: ' + String(e));
		return 'failed';
	}
}

/** Removes the custom artwork of one slot (Steam then shows its own default again, or the plain title for a non-Steam game). */
export async function clearArtwork(slot: SlotInfo, target: number): Promise<boolean> {
	if (slot.type < 0) return false; // an icon has nothing to clear: apply another one
	unmarkApplied(target, slot.slot);
	try {
		await sc().Apps.ClearCustomArtworkForApp(target, slot.type);
		noteWrite(target, undefined, slot);
		return true;
	} catch (e) {
		console.warn('[GamePageEnhancer] could not clear ' + slot.slot + ' artwork: ' + String(e));
		return false;
	}
}

// debugging aid (CDP): `await __gpeArt.getArtState(appid)`, `__gpeArt.applyOfficial(__gpeArt.SLOTS[1], target, real, false)` ...
(globalThis as any).__gpeArt = { SLOTS, resolveStoreUrls, candidateUrls, getArtState, fetchOfficial, applyOfficial, clearArtwork, getIconUrls };

/** A game that had stand-in art has a Steam match now: official art takes those slots (once per session for the ones Steam has no picture for). */
const unfilled = new Set<string>();
export async function replaceFiller(target: number, real: number) {
	const applied = getApplied(target);
	const slots = SLOTS.filter((s) => applied[s.slot]?.real === 0);
	if (!slots.length || unfilled.has(target + ':' + real)) return;
	unfilled.add(target + ':' + real);
	const state = await getArtState(target);
	for (const info of slots) {
		// another file type than the stand-in's: the user's own picture since
		if (state?.[info.slot]?.toLowerCase().endsWith('.' + applied[info.slot].ext)) await applyOfficial(info, target, real, true);
	}
	window.dispatchEvent(new CustomEvent('gpe-art-changed', { detail: { appid: target } }));
}

/** Refreshes the slots holding official art this plugin applied when Steam's picture changed; at most once per game per 12 hours. */
const autoChecked = new Map<number, number>();
export async function autoUpdateOfficial(target: number, real: number) {
	const now = Date.now();
	if (now - (autoChecked.get(target) ?? 0) < 12 * 3600_000) return;
	autoChecked.set(target, now);
	const applied = getApplied(target);
	const state = await getArtState(target);
	if (!state) return;
	const sizes = await getArtSizes(target);
	for (const info of SLOTS) {
		if (info.slot === 'icon' || !isOurOfficial(target, info.slot, state[info.slot]) || !stillOurs(applied[info.slot].sig, sizes[info.slot])) continue;
		if ((await officialNews(info, real, applied[info.slot].sig)) !== 'same') await applyOfficial(info, target, real, true);
	}
}
