/**
 * Makes big artwork light before Steam stores it. A 43 MB animated hero (241 frames saved lossless) made the first visit of its page
 * take 5-10 s; the same frames saved as lossy WebP at quality 0.75 are ~10 MB and look the same side by side.
 * Done with what Steam's own Chromium has: ImageDecoder reads the frames (animated WebP, GIF, APNG or a still), a canvas encodes each one as
 * WebP, and the frames are put back into an animated WebP file here (the container is a few RIFF chunks). No program, no download.
 * An animation without see-through parts becomes AVIF instead (avif.ts): four to six times smaller again, and lighter to play.
 * Any failure returns null and the caller writes the original: a picture is never lost because of this.
 */

import { avifWriter, canAvif } from './avif';

/** Pictures above this are worth the work (a typical hero is 0.5-3 MB). */
export const SLIM_FROM = 8 * 1024 * 1024;
/** "Make lighter" is offered for files above this. */
export const LIGHTEN_FROM = SLIM_FROM;
const QUALITY = 0.75;
/** Never wider than this (Steam shows the hero at most ~2560 px wide on a 4K screen at 150 %); height follows. A logo never fills the header. */
export const MAX_W = 2560;
export const MAX_LOGO = 1440;

const b64ToBytes = (b64: string): Uint8Array => {
	const bin = atob(b64);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
	return out;
};
const bytesToB64 = (a: Uint8Array): string => {
	let s = '';
	for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000) as unknown as number[]);
	return btoa(s);
};

function mimeOf(a: Uint8Array): string | null {
	const t = (o: number, n: number) => String.fromCharCode(...a.subarray(o, o + n));
	if (t(0, 4) === 'RIFF' && t(8, 4) === 'WEBP') return 'image/webp';
	if (t(0, 4) === 'GIF8') return 'image/gif';
	if (a[0] === 0x89 && t(1, 3) === 'PNG') return 'image/png';
	if (a[0] === 0xff && a[1] === 0xd8) return 'image/jpeg';
	if (t(4, 4) === 'ftyp' && /^avi[fs]$/.test(t(8, 4))) return 'image/avif';
	return null;
}

/** The chunks of a single-image WebP file the canvas wrote, minus its VP8X header: ALPH (if any) + VP8 / VP8L. */
function frameChunks(webp: Uint8Array): Uint8Array[] {
	const out: Uint8Array[] = [];
	const dv = new DataView(webp.buffer, webp.byteOffset, webp.byteLength);
	for (let o = 12; o + 8 <= webp.length; ) {
		const id = String.fromCharCode(...webp.subarray(o, o + 4));
		const size = dv.getUint32(o + 4, true);
		const end = o + 8 + size + (size & 1);
		if (id === 'ALPH' || id === 'VP8 ' || id === 'VP8L') out.push(webp.subarray(o, Math.min(end, webp.length)));
		o = end;
	}
	return out;
}

const u24 = (v: number): number[] => [v & 255, (v >> 8) & 255, (v >> 16) & 255];
function chunk(id: string, body: Uint8Array): Uint8Array {
	const pad = body.length & 1;
	const c = new Uint8Array(8 + body.length + pad);
	for (let i = 0; i < 4; i++) c[i] = id.charCodeAt(i);
	new DataView(c.buffer).setUint32(4, body.length, true);
	c.set(body, 8);
	return c;
}
const concat = (parts: Uint8Array[]): Uint8Array => {
	const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
	let o = 0;
	for (const p of parts) (out.set(p, o), (o += p.length));
	return out;
};

/** Animated WebP from full-canvas frames (each frame replaces the last: no blending, no disposal needed). */
function muxAnimated(w: number, h: number, loops: number, frames: { data: Uint8Array[]; ms: number }[], alpha: boolean): Uint8Array {
	const vp8x = chunk('VP8X', new Uint8Array([0x02 | (alpha ? 0x10 : 0), 0, 0, 0, ...u24(w - 1), ...u24(h - 1)]));
	const anim = chunk('ANIM', new Uint8Array([0, 0, 0, 0, loops & 255, (loops >> 8) & 255]));
	const anmf = frames.map((f) =>
		chunk('ANMF', concat([new Uint8Array([...u24(0), ...u24(0), ...u24(w - 1), ...u24(h - 1), ...u24(Math.max(0, Math.min(0xffffff, Math.round(f.ms)))), 0x02]), ...f.data])),
	);
	const body = concat([new TextEncoder().encode('WEBP'), vp8x, anim, ...anmf]);
	const riff = new Uint8Array(8);
	riff.set(new TextEncoder().encode('RIFF'));
	new DataView(riff.buffer).setUint32(4, body.length, true);
	return concat([riff, body]);
}

export interface Slim {
	b64: string;
	before: number;
	after: number;
	frames: number;
}

/**
 * A lighter copy of `b64`, or null when it is small already, cannot be read, or would not get at least 25 % smaller.
 * `onProgress(done, total)` is called per frame (a 241-frame hero takes ~15-30 s).
 */
export async function slimPicture(b64: string, onProgress?: (done: number, total: number) => void, maxW = MAX_W): Promise<Slim | null> {
	return (await asAvif(b64, onProgress, maxW)) ?? (await asWebp(b64, onProgress, maxW));
}

/** null: not an animation, see-through, or Steam cannot write it here. */
async function asAvif(b64: string, onProgress: ((done: number, total: number) => void) | undefined, maxW: number): Promise<Slim | null> {
	const g = globalThis as any;
	let dec: any;
	let to: ReturnType<typeof avifWriter> | undefined;
	try {
		if (!g.ImageDecoder || !g.OffscreenCanvas) return null;
		const bytes = b64ToBytes(b64);
		if (bytes.length < SLIM_FROM) return null;
		const type = mimeOf(bytes);
		if (!type || type === 'image/avif' || !(await g.ImageDecoder.isTypeSupported(type))) return null;
		dec = new g.ImageDecoder({ data: bytes, type });
		await dec.tracks.ready;
		await dec.completed;
		const total: number = dec.tracks.selectedTrack?.frameCount ?? 1;
		if (total < 2) return null;
		let canvas: OffscreenCanvas | null = null;
		let ctx: OffscreenCanvasRenderingContext2D;
		const small = new OffscreenCanvas(160, 90); // enough to see that something is see-through
		const look = small.getContext('2d', { willReadFrequently: true })!;
		for (let i = 0; i < total; i++) {
			const { image } = await dec.decode({ frameIndex: i });
			try {
				look.clearRect(0, 0, 160, 90);
				look.drawImage(image, 0, 0, 160, 90);
				const px = look.getImageData(0, 0, 160, 90).data;
				for (let p = 3; p < px.length; p += 4) if (px[p] < 250) return null;
				if (!canvas) {
					const s = Math.min(1, maxW / image.displayWidth);
					const even = (n: number): number => Math.max(2, Math.round((n * s) / 2) * 2);
					canvas = new OffscreenCanvas(even(image.displayWidth), even(image.displayHeight));
					if (!(await canAvif(canvas.width, canvas.height))) return null;
					ctx = canvas.getContext('2d')!;
					to = avifWriter(canvas.width, canvas.height);
				}
				ctx!.drawImage(image, 0, 0, canvas.width, canvas.height);
				await to!.add(canvas, (image.duration ?? 100000) / 1000);
			} finally {
				image.close();
			}
			onProgress?.(i + 1, total);
		}
		const out = await to!.end();
		if (!out || out.length > bytes.length * 0.75) return null;
		// read it back whole, the last frame too: what Steam cannot show is never handed to it
		const check = new g.ImageDecoder({ data: out, type: 'image/avif' });
		try {
			await check.tracks.ready;
			await check.completed;
			if (check.tracks.selectedTrack?.frameCount !== total) return null;
			(await check.decode({ frameIndex: total - 1 })).image.close();
		} finally {
			check.close();
		}
		return { b64: bytesToB64(out), before: bytes.length, after: out.length, frames: total };
	} catch (e) {
		console.warn('[GamePageEnhancer] no AVIF of this picture: ' + String(e));
		return null;
	} finally {
		to?.close();
		dec?.close();
	}
}

async function asWebp(b64: string, onProgress: ((done: number, total: number) => void) | undefined, maxW: number): Promise<Slim | null> {
	try {
		const g = globalThis as any;
		if (!g.ImageDecoder || !g.OffscreenCanvas) return null;
		const bytes = b64ToBytes(b64);
		if (bytes.length < SLIM_FROM) return null;
		const type = mimeOf(bytes);
		if (!type || !(await g.ImageDecoder.isTypeSupported(type))) return null;
		const dec = new g.ImageDecoder({ data: bytes, type });
		try {
			await dec.tracks.ready;
			const track = dec.tracks.selectedTrack;
			const total: number = track?.frameCount ?? 1;
			const loops = track && Number.isFinite(track.repetitionCount) ? Math.min(0xffff, track.repetitionCount) : 0;
			const frames: { data: Uint8Array[]; ms: number }[] = [];
			let canvas: OffscreenCanvas | null = null;
			let ctx: OffscreenCanvasRenderingContext2D | null = null;
			let alpha = false;
			for (let i = 0; i < total; i++) {
				const { image } = await dec.decode({ frameIndex: i });
				try {
					if (!canvas) {
						const s = Math.min(1, maxW / image.displayWidth);
						canvas = new OffscreenCanvas(Math.max(1, Math.round(image.displayWidth * s)), Math.max(1, Math.round(image.displayHeight * s)));
						ctx = canvas.getContext('2d');
						if (!ctx) return null;
					}
					ctx!.clearRect(0, 0, canvas.width, canvas.height);
					ctx!.drawImage(image, 0, 0, canvas.width, canvas.height);
					const enc = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality: QUALITY })).arrayBuffer());
					const data = frameChunks(enc);
					if (!data.length) return null;
					if (data.some((c) => c[0] === 0x41 /* ALPH */)) alpha = true;
					frames.push({ data, ms: (image.duration ?? 100000) / 1000 });
				} finally {
					image.close();
				}
				onProgress?.(i + 1, total);
			}
			if (!canvas || !frames.length) return null;
			let out: Uint8Array;
			if (frames.length === 1) {
				// a still: a plain WebP holding the one frame (VP8X only when it has an alpha channel)
				const f = frames[0].data;
				const body = alpha
					? concat([new TextEncoder().encode('WEBP'), chunk('VP8X', new Uint8Array([0x10, 0, 0, 0, ...u24(canvas.width - 1), ...u24(canvas.height - 1)])), ...f])
					: concat([new TextEncoder().encode('WEBP'), ...f]);
				const riff = new Uint8Array(8);
				riff.set(new TextEncoder().encode('RIFF'));
				new DataView(riff.buffer).setUint32(4, body.length, true);
				out = concat([riff, body]);
			} else out = muxAnimated(canvas.width, canvas.height, loops, frames, alpha);
			if (out.length > bytes.length * 0.75) return null;
			// read it back: a file Chromium cannot decode is never handed to Steam
			const check = new g.ImageDecoder({ data: out, type: 'image/webp' });
			try {
				await check.tracks.ready;
				if ((check.tracks.selectedTrack?.frameCount ?? 0) !== frames.length) return null;
				(await check.decode({ frameIndex: frames.length - 1 })).image.close();
			} finally {
				check.close();
			}
			return { b64: bytesToB64(out), before: bytes.length, after: out.length, frames: frames.length };
		} finally {
			dec.close();
		}
	} catch (e) {
		console.warn('[GamePageEnhancer] could not make the picture lighter: ' + String(e));
		return null;
	}
}

(globalThis as any).__gpeSlim = { slimPicture };
