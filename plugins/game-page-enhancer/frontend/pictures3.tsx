import { useEffect, useRef, useState } from 'react';
import { asJson } from './bridge';
import { coverOf, Img } from './coverFan';
import { useExampleGame } from './exampleGame';
import { builtinSoundUrl, isBuiltinSound } from './builtinSounds';
import { candidateUrls, SLOTS } from './artwork';
import { getOverride } from './matchStore';
import { looksApps } from './stylizer';

declare const backend: any;

/** Round 3, the rest: the Stylizer before/after slider, the sound waves, and the "When games are added" picture. */

// ---- Stylizer slider ------------------------------------------------------------------------------------------------------

const pix = (img: HTMLImageElement): Uint8ClampedArray | null => {
	try {
		const c = document.createElement('canvas');
		c.width = 24;
		c.height = 36;
		const x = c.getContext('2d', { willReadFrequently: true });
		if (!x) return null;
		x.drawImage(img, 0, 0, 24, 36);
		return x.getImageData(0, 0, 24, 36).data;
	} catch {
		return null; // a picture the page may not read
	}
};
const load = (src: string): Promise<HTMLImageElement | null> =>
	new Promise((ok) => {
		const i = new Image();
		i.crossOrigin = 'anonymous';
		i.onload = () => ok(i);
		i.onerror = () => ok(null);
		i.src = src;
	});

type Pair = { appid: number; before: string; now: string };
const gap = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => {
	let d = 0;
	for (let i = 0; i < a.length; i += 4) d += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
	return d / (a.length / 4) / 3;
};
/** 'near' = close to Steam's official cover, 'none' = the game has no official cover, 'far' = clearly something else, 'unsure' = could not read. */
async function againstOfficial(appid: number, orig: Uint8ClampedArray): Promise<'near' | 'none' | 'far' | 'unsure'> {
	const real = getOverride(appid) ?? 0;
	if (!real) return 'none';
	const urls = await candidateUrls(SLOTS.find((x) => x.slot === 'capsule')!, real);
	if (!urls.length) return 'none';
	for (const u of urls.slice(0, 3)) {
		const im = await load(u);
		const p = im && pix(im);
		if (p) return gap(orig, p) < 40 ? 'near' : 'far';
	}
	return 'unsure';
}

/** The outer ring of the thumbnail: a rental tape adds a worn rim the original never has. */
const rim = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => {
	let d = 0;
	let n = 0;
	for (let y = 0; y < 36; y++)
		for (let x = 0; x < 24; x++) {
			if (x > 1 && x < 22 && y > 1 && y < 34) continue;
			const i = (y * 24 + x) * 4;
			d += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
			n++;
		}
	return d / n / 3;
};

const pairCache: { v?: Pair | null } = {};

/** A game whose kept original and today's tape differ clearly. Skips nearly identical pairs (the original is itself a tape, or nothing changed). */
async function candidate(appid: number): Promise<(Pair & { score: number }) | null> {
	try {
		const r = asJson<{ ok: boolean; b64?: string; ext?: string }>(await backend.vhs_unstash(appid, 'capsule', false));
		if (!r.ok || !r.b64) return null;
		const before = `data:image/${r.ext === 'jpg' ? 'jpeg' : r.ext || 'png'};base64,${r.b64}`;
		const now = coverOf(appid);
		const [a, b] = await Promise.all([load(before), load(now).then((x) => x ?? load(now.replace(/p\.png$/, 'p.jpg')))]);
		if (!a || !b) return null;
		const pa = pix(a);
		const pb = pix(b);
		if (!pa || !pb) return null;
		if (gap(pa, pb) < 14) return null; // under ~5 % of the range: nearly identical
		const o = await againstOfficial(appid, pa);
		if (o === 'far' || o === 'unsure') return null; // a real original is close to the official cover (or the game has none); anything else may itself be a tape
		const score = rim(pa, pb);
		return score < 22 ? null : { appid, before, now: b.src, score }; // a tape has a visibly worn rim; without one this may be a plain cover
	} catch {
		return null;
	}
}

/** The kept original and today's tape that differ most clearly, looked for in a few games at once. */
async function findPair(): Promise<Pair | null> {
	const found = (await Promise.all(looksApps().slice(0, 12).map(candidate))).filter((x): x is Pair & { score: number } => !!x);
	return found.sort((x, y) => y.score - x.score)[0] ?? null;
}

export function StylizerSlider() {
	const [pair, setPair] = useState<Pair | null | undefined>(pairCache.v);
	const [at, setAt] = useState(50);
	const box = useRef<HTMLDivElement | null>(null);
	const ex = useExampleGame();
	useEffect(() => {
		let dead = false;
		if (pairCache.v === undefined) void findPair().then((p) => ((pairCache.v = p), !dead && setPair(p)));
		return () => void (dead = true);
	}, []);
	const move = (x: number) => {
		const r = box.current?.getBoundingClientRect();
		if (r) setAt(Math.max(0, Math.min(100, ((x - r.left) / r.width) * 100)));
	};
	if (!pair) {
		const src = looksApps()[0] ?? ex;
		return (
			<div className="gwv-sty">
				<div className="gwv-one">{src ? <Img src={coverOf(src)} fallback={coverOf(src).replace(/p\.png$/, 'p.jpg')} /> : null}</div>
				<p className="gwv-cap">{pair === undefined ? 'Looking for a game with a kept original…' : 'A cover made with the Stylizer. The before and after slider shows once a game has its original picture kept.'}</p>
			</div>
		);
	}
	return (
		<div className="gwv-sty">
			<div
				className="gwv-cmp"
				ref={box}
				onPointerDown={(e) => ((e.currentTarget as HTMLElement).setPointerCapture(e.pointerId), move(e.clientX))}
				onPointerMove={(e) => (e.buttons ? move(e.clientX) : undefined)}
			>
				<img src={pair.now} alt="" draggable={false} />
				<img className="gwv-bef" src={pair.before} alt="" draggable={false} style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }} />
				<i className="gwv-hd" style={{ left: `${at}%` }} />
				<span className="gwv-lb l">Original</span>
				<span className="gwv-lb r">Tape</span>
				<input type="range" aria-label="Original and tape" min={0} max={100} value={Math.round(at)} onChange={(e) => setAt(+e.target.value)} className="gwv-rg" />
			</div>
		</div>
	);
}

// ---- sounds with waves ----------------------------------------------------------------------------------------------------

const waves = new Map<string, number[]>();
export async function peaksOf(path: string): Promise<number[] | null> {
	const hit = waves.get(path);
	if (hit) return hit;
	let buf: ArrayBuffer | undefined;
	try {
		if (isBuiltinSound(path)) {
			const u = await builtinSoundUrl(path);
			if (u) buf = await (await fetch(u)).arrayBuffer();
		} else {
			const r = asJson<{ ok: boolean; mime?: string; b64?: string }>(await backend.read_sound_file(path));
			if (r.ok && r.b64) buf = await (await fetch(`data:${r.mime};base64,${r.b64}`)).arrayBuffer();
		}
		if (!buf) return null;
		const Off = (globalThis as any).OfflineAudioContext as typeof OfflineAudioContext | undefined;
		if (!Off) return null;
		const dec = await new Off(1, 1, 44100).decodeAudioData(buf); // decoding only: nothing is played, no context stays open
		const d = dec.getChannelData(0);
		const n = 56;
		const step = Math.max(1, Math.floor(d.length / n));
		const out: number[] = [];
		for (let i = 0; i < n; i++) {
			let m = 0;
			for (let j = i * step; j < Math.min(d.length, (i + 1) * step); j += 7) m = Math.max(m, Math.abs(d[j]));
			out.push(m);
		}
		const top = Math.max(...out, 0.001);
		const norm = out.map((v) => v / top);
		waves.set(path, norm);
		return norm;
	} catch {
		return null;
	}
}
