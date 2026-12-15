import { getArtState, markFiller, SLOTS, viaBackend, viaBackendParts, writeArt, type ArtSlot } from './artwork';
import { DEFAULT_FILTERS, loadPictures, searchGames } from './sgdb';

/**
 * Art for a shortcut with no Steam game behind it: SteamGridDB's top picture when one game there surely has this name, else the
 * store's cover, framed to the slot's shape. Only empty slots are written, and each is tagged as filler, so official art replaces it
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

/** False when something could not be fetched: worth another try later. */
export async function fillArt(appid: number, title: string, coverUrl?: string): Promise<boolean> {
	const state = await getArtState(appid);
	if (!state) return false;
	const empty = SLOTS.filter((s) => s.slot !== 'icon' && !state[s.slot]);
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
		const frame = FRAMES[slot.slot];
		if (!pic && frame && coverUrl) {
			if (cover === undefined) cover = await loadCover(coverUrl);
			if (cover) pic = framed(cover, frame);
			else ok = false;
		}
		if (!pic) continue;
		// Steam only serves .png / .jpg names as pictures (the browser reads the content, whatever the name says)
		const ext = pic.ext === 'png' || pic.ext === 'jpg' ? pic.ext : 'png';
		await writeArt(appid, slot, pic.b64, ext, false);
		markFiller(appid, slot.slot, ext);
	}
	return ok;
}

// debugging aid (CDP): `await __gpeFiller.sgdbGame('Title')`, `await __gpeFiller.fillArt(appid, title, coverUrl)`
(globalThis as any).__gpeFiller = { sgdbGame, fillArt };
