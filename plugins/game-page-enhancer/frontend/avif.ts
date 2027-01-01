/**
 * An animated picture as AVIF, which keeps only what changes from frame to frame. Against the same frames as animated WebP: 16.7 MB became 4.2,
 * 15.4 became 2.6, the page shows it in 15 ms instead of 1 s, and playing it takes about half the work (measured 2027-01-01, same look side by side).
 * Steam's own Chromium writes the frames (WebCodecs, AV1); the file around them is put together here. Only for pictures without see-through parts.
 */
import { breaks } from './diag/breaks';

/** 0 is best, 63 worst. */
const QUANTIZER = 24;
const KEY_EVERY = 240;

const te = new TextEncoder();
const be = (v: number, n: number): number[] => Array.from({ length: n }, (_, i) => Math.floor(v / 2 ** (8 * (n - 1 - i))) & 255);
type Part = number[] | Uint8Array | string;
function join(parts: Part[]): Uint8Array {
	const all = parts.map((p) => (typeof p === 'string' ? te.encode(p) : p));
	const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
	let o = 0;
	for (const p of all) (out.set(p, o), (o += p.length));
	return out;
}
const box = (id: string, ...parts: Part[]): Uint8Array => {
	const body = join(parts);
	return join([be(body.length + 8, 4), id, body]);
};
const full = (id: string, version: number, flags: number, ...parts: Part[]): Uint8Array => box(id, [version, ...be(flags, 3)], ...parts);

/** The pieces ("OBU") of one written frame: type, and the bytes with their head. */
function pieces(a: Uint8Array): { type: number; all: Uint8Array; body: Uint8Array }[] {
	const out = [];
	for (let i = 0; i < a.length; ) {
		const start = i;
		const type = (a[i] >> 3) & 15;
		const ext = a[i] & 4;
		const sized = a[i] & 2;
		i += ext ? 2 : 1;
		let size = a.length - i;
		if (sized) {
			size = 0;
			for (let s = 0; s < 8; s++) {
				const b = a[i++];
				size += (b & 127) * 2 ** (7 * s);
				if (!(b & 128)) break;
			}
		}
		out.push({ type, all: a.subarray(start, i + size), body: a.subarray(i, i + size) });
		i += size;
	}
	return out;
}

/** What a player has to know before the first frame, from the sequence header; null when it has parts we do not expect. */
function av1C(head: { all: Uint8Array; body: Uint8Array }): Uint8Array | null {
	let at = 0;
	const bits = (n: number): number => {
		let v = 0;
		for (; n--; at++) v = v * 2 + ((head.body[at >> 3] >> (7 - (at & 7))) & 1);
		return v;
	};
	const profile = bits(3);
	bits(1);
	if (profile || bits(1) || bits(1)) return null; // another profile, a short header, timing info
	bits(1 + 5 + 12);
	const level = bits(5);
	const tier = level > 7 ? bits(1) : 0;
	return box('av1C', [0x81, level, (tier << 7) | 0x0c, 0], head.all);
}

export type AvifFrame = { data: Uint8Array; ms: number; key: boolean };
/** The file: one track of frames, played again and again. */
/** `matrix`: the formula the colours were turned with, 6 = BT.601 (what Chromium 126 does with a canvas), 1 = BT.709. */
export function muxAvif(w: number, h: number, frames: AvifFrame[], matrix = 6): Uint8Array | null {
	if (breaks.avifcut) frames = frames.slice(1);
	const head = pieces(frames[0].data).find((p) => p.type === 1);
	const conf = head && av1C(head);
	if (!conf) return null;
	const data = frames.map((f) => join(pieces(f.data).filter((p) => p.type !== 2).map((p) => p.all))); // without the time marks
	const total = frames.reduce((n, f) => n + f.ms, 0);
	const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].flatMap((v) => be(v, 4));
	const FOREVER = Array(8).fill(255) as number[];
	const steps: [number, number][] = [];
	for (const f of frames) steps.length && steps[steps.length - 1][1] === f.ms ? steps[steps.length - 1][0]++ : steps.push([1, f.ms]);
	const keys = frames.flatMap((f, i) => (f.key ? [i + 1] : []));
	const ftyp = box('ftyp', 'avis', be(0, 4), 'avis', 'msf1', 'iso8', 'miaf');
	const moov = (at: number): Uint8Array =>
		box('moov',
			full('mvhd', 1, 0, be(0, 16), be(1000, 4), FOREVER, be(0x10000, 4), be(0x100, 2), be(0, 10), MATRIX, be(0, 24), be(2, 4)),
			box('trak',
				full('tkhd', 1, 3, be(0, 16), be(1, 4), be(0, 4), FOREVER, be(0, 16), MATRIX, be(w * 65536, 4), be(h * 65536, 4)),
				box('edts', full('elst', 1, 1, be(1, 4), be(total, 8), be(0, 8), be(0x10000, 4))),
				box('mdia',
					full('mdhd', 1, 0, be(0, 16), be(1000, 4), be(total, 8), [0x55, 0xc4, 0, 0]),
					full('hdlr', 0, 0, be(0, 4), 'pict', be(0, 12), [0]),
					box('minf',
						full('vmhd', 0, 1, be(0, 8)),
						box('dinf', full('dref', 0, 0, be(1, 4), full('url ', 0, 1))),
						box('stbl',
							full('stsd', 0, 0, be(1, 4), box('av01', be(0, 6), be(1, 2), be(0, 16), be(w, 2), be(h, 2), be(0x480000, 4), be(0x480000, 4), be(0, 4), be(1, 2), be(0, 32), be(24, 2), [255, 255], conf, box('colr', 'nclx', be(1, 2), be(13, 2), be(matrix, 2), [0]), full('ccst', 0, 0, [0x7c, 0, 0, 0]))),
							full('stts', 0, 0, be(steps.length, 4), ...steps.map(([n, ms]) => [...be(n, 4), ...be(ms, 4)])),
							full('stsc', 0, 0, be(1, 4), be(1, 4), be(frames.length, 4), be(1, 4)),
							full('stsz', 0, 0, be(0, 4), be(frames.length, 4), ...data.map((d) => be(d.length, 4))),
							full('stco', 0, 0, be(1, 4), be(at, 4)),
							full('stss', 0, 0, be(keys.length, 4), ...keys.map((k) => be(k, 4))),
						),
					),
				),
			),
		);
	const first = ftyp.length + moov(0).length + 8;
	return join([ftyp, moov(first), box('mdat', ...data)]);
}
const conf = (w: number, h: number): Record<string, unknown> => ({ codec: 'av01.0.12M.08', width: w, height: h, framerate: 30, bitrateMode: 'quantizer', latencyMode: 'quality', hardwareAcceleration: 'prefer-software', alpha: 'discard' });
export async function canAvif(w: number, h: number): Promise<boolean> {
	const g = globalThis as any;
	if (!g.VideoEncoder || !g.VideoFrame || !(await g.ImageDecoder?.isTypeSupported('image/avif'))) return false;
	return !!(await g.VideoEncoder.isConfigSupported(conf(w, h)).catch((): null => null))?.supported;
}

/** Writes the canvas as it stands at each `add`. */
export function avifWriter(w: number, h: number) {
	const g = globalThis as any;
	const frames: AvifFrame[] = [];
	const lengths: number[] = [];
	let bad: unknown = null;
	let matrix = 6;
	let time = 0;
	const enc = new g.VideoEncoder({
		output: (c: any, m: any) => {
			if (m?.decoderConfig?.colorSpace?.matrix === 'bt709') matrix = 1;
			const data = new Uint8Array(c.byteLength);
			c.copyTo(data);
			frames.push({ data, ms: lengths[frames.length], key: c.type === 'key' });
		},
		error: (e: unknown) => (bad = e),
	});
	enc.configure(conf(w, h));
	return {
		async add(canvas: OffscreenCanvas, ms: number): Promise<void> {
			if (bad) throw bad;
			const n = lengths.push(Math.max(1, Math.round(ms))) - 1;
			const f = new g.VideoFrame(canvas, { timestamp: time, duration: ms * 1000, alpha: 'discard' });
			time += Math.round(ms * 1000);
			enc.encode(f, { keyFrame: n % KEY_EVERY === 0, av1: { quantizer: QUANTIZER } });
			f.close();
			while (enc.encodeQueueSize > 4 && !bad) await new Promise((r) => setTimeout(r, 4));
		},
		async end(): Promise<Uint8Array | null> {
			await enc.flush();
			if (bad) throw bad;
			return frames.length === lengths.length ? muxAvif(w, h, frames, matrix) : null;
		},
		close: (): void => void (enc.state !== 'closed' && enc.close()),
	};
}
