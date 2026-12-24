import { type ApplyResult, applyIconFile, getArtState, markFiller, SLOTS, viaBackend, viaBackendParts, writeArt, type ArtSlot } from './artwork';
import { asJson } from './bridge';
import { DEFAULT_FILTERS, loadPictures, searchGames } from './sgdb';

/**
 * Art for a shortcut with no Steam game behind it: SteamGridDB's top picture when one game there surely has this name, else the
 * store's cover, framed to the slot's shape (the logo: its title, drawn). Only empty slots are written, and each is tagged as filler, so official art replaces it
 * once the game is matched to Steam (artwork the user picks themselves is never touched).
 */

/** The store cover is drawn whole on a blurred copy of itself (what Steam does for games with no vertical capsule). */
const FRAMES: Partial<Record<ArtSlot, [number, number]>> = { capsule: [600, 900], wide: [920, 430], hero: [1920, 620] };

const plain = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/**
 * The SteamGridDB game with exactly this name (0: none, or several and not exactly one of them verified); null: no answer.
 * A one-word title ("Welcome") is never looked up: too often another game of the same name.
 */
async function sgdbGame(title: string): Promise<number | null> {
	if (title.split(/[^\p{L}\p{N}]+/u).filter(Boolean).length < 2) return 0;
	const r = await searchGames(title);
	if (!r.ok) return null;
	const same = r.data.filter((g) => plain(g.name) === plain(title));
	const sure = same.length > 1 ? same.filter((g) => g.verified) : same;
	return sure.length === 1 ? sure[0].id : 0;
}

function framed(img: HTMLImageElement, [w, h]: [number, number]): { b64: string; ext: string } | null {
	const c = document.createElement('canvas');
	c.width = w;
	c.height = h;
	const ctx = c.getContext('2d');
	if (!ctx) return null;
	const draw = (scale: number) => ctx.drawImage(img, (w - img.width * scale) / 2, (h - img.height * scale) / 2, img.width * scale, img.height * scale);
	ctx.filter = 'blur(32px) brightness(0.5)';
	draw(Math.max(w / img.width, h / img.height) * 1.2);
	ctx.filter = 'none';
	draw(Math.min(w / img.width, h / img.height));
	return { b64: c.toDataURL('image/jpeg', 0.92).split(',')[1], ext: 'jpg' };
}

/** The title as a logo (transparent, white on a soft shadow), for a game nobody made one for. At most three lines, as even as they get. */
function titleLogo(title: string): { b64: string; ext: string } | null {
	const words = title.trim().split(/\s+/).filter(Boolean);
	const c = document.createElement('canvas');
	const ctx = c.getContext('2d');
	if (!ctx || !words.length) return null;
	const size = 150;
	const font = `800 ${size}px "Bahnschrift", "Segoe UI Black", "Arial Black", sans-serif`;
	ctx.font = font;
	const width = (s: string) => ctx.measureText(s).width;
	const longest = Math.max(...words.map(width));
	const count = Math.min(3, words.length, Math.ceil(width(words.join(' ')) / 1000));
	// the narrowest width that still fits into that many lines
	const wrap = (max: number) => words.reduce<string[]>((l, w) => (l.length && width(`${l[l.length - 1]} ${w}`) <= max ? [...l.slice(0, -1), `${l[l.length - 1]} ${w}`] : [...l, w]), []);
	let max = longest;
	while (wrap(max).length > count) max += 20;
	const lines = wrap(max);
	const pad = 36;
	const step = size * 1.02;
	c.width = Math.ceil(Math.max(...lines.map(width)) + pad * 2);
	c.height = Math.ceil(step * lines.length + pad * 2);
	ctx.font = font; // a new size resets the context
	ctx.textBaseline = 'middle';
	ctx.fillStyle = '#fff';
	ctx.shadowColor = 'rgba(0,0,0,.75)';
	ctx.shadowBlur = 22;
	ctx.shadowOffsetY = 5;
	lines.forEach((l, i) => ctx.fillText(l, pad, pad + step * (i + 0.5)));
	return { b64: c.toDataURL('image/png').split(',')[1], ext: 'png' };
}

async function loadCover(url: string): Promise<HTMLImageElement | null> {
	const pic = await viaBackend(url);
	if (!pic) return null;
	const img = new Image();
	img.src = `data:image/${pic.ext === 'jpg' ? 'jpeg' : pic.ext};base64,${pic.b64}`;
	try {
		await img.decode();
		return img;
	} catch {
		return null;
	}
}

/**
 * The list icon of an itch.io game with no Steam match: the one inside its program, else the middle of its itch.io cover (a game not
 * downloaded yet would show our helper's). Returns where it came from.
 */
export async function fillIcon(appid: number, exe?: string, coverUrl?: string): Promise<'exe' | 'cover' | ''> {
	type R = { ok: boolean; path?: string };
	if (exe) {
		const r = asJson<R>(await backend.itch_icon(appid, exe, ''));
		if (r.ok && r.path) return (await applyIconFile(appid, r.path)) ? 'exe' : '';
	}
	const img = coverUrl ? await loadCover(coverUrl) : null;
	const c = document.createElement('canvas');
	c.width = c.height = 256;
	const ctx = c.getContext('2d');
	if (!img || !ctx) return '';
	const side = Math.min(img.width, img.height);
	ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256);
	const r = asJson<R>(await backend.itch_icon(appid, '', c.toDataURL('image/png').split(',')[1]));
	return r.ok && r.path && (await applyIconFile(appid, r.path)) ? 'cover' : '';
}

const asDataUrl = (pic: { b64: string; ext: string }) => `data:image/${pic.ext === 'jpg' ? 'jpeg' : 'png'};base64,${pic.b64}`;

/** The icon Replace writes when the store cover is all there is: the same centre crop `fillIcon` sends. */
function squareCover(img: HTMLImageElement): { b64: string; ext: string } | null {
	const c = document.createElement('canvas');
	c.width = c.height = 256;
	const ctx = c.getContext('2d');
	if (!ctx) return null;
	const side = Math.min(img.width, img.height);
	ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256);
	return { b64: c.toDataURL('image/png').split(',')[1], ext: 'png' };
}

/**
 * The pictures Replace would write for a store game with no Steam match, without writing them.
 * Same choice as `fillArt`: SteamGridDB's top picture for this name, else the store cover framed to the slot (the logo: the title).
 */
export async function refillPreview(title: string, coverUrl?: string): Promise<Partial<Record<ArtSlot, string>>> {
	const game = await sgdbGame(title);
	const out: Partial<Record<ArtSlot, string>> = {};
	let cover: HTMLImageElement | null | undefined;
	for (const slot of SLOTS) {
		let pic: { b64: string; ext: string } | null = null;
		// The icon is the one from the game's program (shown by the panel). This preview only supplies the cover crop, for when that icon was not found.
		if (game && slot.slot !== 'icon') {
			const r = await loadPictures(slot.slot, { by: 'game', id: game }, { ...DEFAULT_FILTERS, humor: false, animatedArt: false }, 0);
			if (r.ok && r.data[0]) pic = await viaBackendParts(r.data[0].url);
		}
		const frame = FRAMES[slot.slot];
		if (!pic && frame && coverUrl) {
			if (cover === undefined) cover = await loadCover(coverUrl);
			if (cover) pic = framed(cover, frame);
		}
		if (!pic && slot.slot === 'icon' && coverUrl) {
			if (cover === undefined) cover = await loadCover(coverUrl);
			if (cover) pic = squareCover(cover);
		}
		if (!pic && slot.slot === 'logo') pic = titleLogo(title);
		if (pic) out[slot.slot] = asDataUrl(pic);
	}
	return out;
}

/** Puts one picture back to what `fillArt` gives the game, over whatever is there now. */
export async function refillArt(appid: number, title: string, slot: ArtSlot, coverUrl?: string): Promise<ApplyResult> {
	const before = filledSlots;
	const ok = await fillArt(appid, title, coverUrl, slot);
	return filledSlots > before ? 'applied' : ok ? 'missing' : 'failed';
}

let filledSlots = 0;

/** False when something could not be fetched: worth another try later. `only`: that slot alone, also when it has a picture. */
export async function fillArt(appid: number, title: string, coverUrl?: string, only?: ArtSlot, own: Partial<Record<ArtSlot, string>> = {}): Promise<boolean> {
	const state = await getArtState(appid);
	if (!state) return false;
	const empty = SLOTS.filter((s) => (only ? s.slot === only : s.slot !== 'icon' && !state[s.slot]));
	if (!empty.length) return true;
	const game = await sgdbGame(title);
	let ok = game !== null;
	let cover: HTMLImageElement | null | undefined;
	for (const slot of empty) {
		let pic: { b64: string; ext: string } | null = null;
		if (game) {
			const r = await loadPictures(slot.slot, { by: 'game', id: game }, { ...DEFAULT_FILTERS, humor: false, animatedArt: false }, 0);
			if (r.ok && r.data[0]) {
				pic = await viaBackendParts(r.data[0].url);
				ok = ok && !!pic;
			} else ok = ok && r.ok;
		}
		// the store's own picture for this place: better than the cover on a blurred ground
		const url = own[slot.slot];
		if (!pic && url) pic = await viaBackendParts(url);
		const frame = FRAMES[slot.slot];
		if (!pic && frame && coverUrl) {
			if (cover === undefined) cover = await loadCover(coverUrl);
			if (cover) pic = framed(cover, frame);
			else ok = false;
		}
		if (!pic && slot.slot === 'logo' && ok) pic = titleLogo(title);
		if (!pic) continue;
		// Steam only serves .png / .jpg names as pictures (the browser reads the content, whatever the name says)
		const ext = pic.ext === 'png' || pic.ext === 'jpg' ? pic.ext : 'png';
		await writeArt(appid, slot, pic.b64, ext, !!state[slot.slot], state[slot.slot]);
		markFiller(appid, slot.slot, ext);
		filledSlots++;
	}
	return ok;
}

// debugging aid (CDP): `await __gpeFiller.sgdbGame('Title')`, `await __gpeFiller.fillArt(appid, title, coverUrl)`
(globalThis as any).__gpeFiller = { sgdbGame, fillArt };
