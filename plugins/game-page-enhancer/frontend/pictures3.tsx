import { useEffect, useRef, useState } from 'react';
import { asJson } from './bridge';
import { coverOf, Img } from './coverFan';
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
const load = (src: string, read = true): Promise<HTMLImageElement | null> =>
	new Promise((ok) => {
		const i = new Image();
		if (read) i.crossOrigin = 'anonymous'; // only needed to read the pixels; a server that does not allow that still shows its picture
		i.onload = () => ok(i);
		i.onerror = () => ok(null);
		i.src = src;
	});

type Pair = { appid: number; before: string; now: string; /** what `before` is */ was: 'Original' | 'Official' };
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
		return score < 22 ? null : { appid, before, now: b.src, was: 'Original', score }; // a tape has a visibly worn rim; without one this may be a plain cover
	} catch {
		return null;
	}
}

const KEY_PAIRS = 'gpe-tape-pairs'; // games whose before and after turned out to show well
const goodPairs = (): number[] => {
	try {
		const a = JSON.parse(localStorage.getItem(KEY_PAIRS) ?? '[]');
		return Array.isArray(a) ? a.filter((x) => typeof x === 'number') : [];
	} catch {
		return [];
	}
};
const notePair = (appid: number, good: boolean) => {
	const a = goodPairs().filter((x) => x !== appid);
	localStorage.setItem(KEY_PAIRS, JSON.stringify(good ? [appid, ...a].slice(0, 60) : a));
};
let lastStart = 0;
/** The tape the page starts with: another one every time and known at once (nothing is searched, so nothing appears late). Games known to have a good before and after come first. */
export function randomTape(): number | undefined {
	const apps = looksApps();
	const good = goodPairs().filter((a) => apps.includes(a));
	const from = (good.length >= 4 ? good : apps).filter((a) => a !== lastStart);
	lastStart = from[Math.floor(Math.random() * from.length)] ?? apps[0] ?? 0;
	return lastStart || undefined;
}

/** The before and after of one game: its kept original, else Steam's official cover; null when there is nothing to compare it with. */
async function pairOf(appid: number): Promise<Pair | null> {
	const good = await candidate(appid);
	notePair(appid, !!good);
	if (good) return good;
	const now = coverOf(appid);
	const b = (await load(now)) ?? (await load(now.replace(/p\.png$/, 'p.jpg')));
	const real = getOverride(appid) ?? 0;
	if (!b || !real) return null;
	for (const u of (await candidateUrls(SLOTS.find((x) => x.slot === 'capsule')!, real).catch(() => [] as string[])).slice(0, 3)) if (await load(u, false)) return { appid, before: u, now: b.src, was: 'Official' };
	return null;
}

/** The before and after slider of `appid` (undefined: still choosing one). */
export function StylizerSlider({ appid, name }: { appid?: number; name?: string }) {
	const [pair, setPair] = useState<Pair | null | undefined>(undefined);
	const [at, setAt] = useState(50);
	const box = useRef<HTMLDivElement | null>(null);
	useEffect(() => {
		if (!appid) return undefined;
		let dead = false;
		void pairOf(appid).then(
			(p) => !dead && (setPair(p), setAt(50)),
			() => !dead && setPair(null),
		);
		return () => void (dead = true);
	}, [appid]);
	const move = (x: number) => {
		const r = box.current?.getBoundingClientRect();
		if (r) setAt(Math.max(0, Math.min(100, ((x - r.left) / r.width) * 100)));
	};
	if (!appid) return <div className="gwv-sty"><div className="gwv-one" /></div>;
	if (!pair || pair.appid !== appid) {
		return (
			<div className="gwv-sty" data-app={appid}>
				<div className="gwv-one">
					<Img src={coverOf(appid)} fallback={coverOf(appid).replace(/p\.png$/, 'p.jpg')} />
				</div>
				<p className="gwv-cap">{name}</p>
			</div>
		);
	}
	return (
		<div className="gwv-sty" data-app={appid}>
			<div
				className="gwv-cmp"
				ref={box}
				onFocus={(e) => e.currentTarget.classList.toggle('kf', e.target.matches(':focus-visible'))}
				onBlur={(e) => e.currentTarget.classList.remove('kf')}
				onPointerDown={(e) => ((e.currentTarget as HTMLElement).setPointerCapture(e.pointerId), move(e.clientX))}
				onPointerMove={(e) => (e.buttons ? move(e.clientX) : undefined)}
			>
				<img src={pair.now} alt="" draggable={false} />
				<img className="gwv-bef" src={pair.before} alt="" draggable={false} style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }} />
				<i className="gwv-hd" style={{ left: `${at}%` }} />
				<span className="gwv-lb l">{pair.was}</span>
				<span className="gwv-lb r">Tape</span>
				<input type="range" aria-label={`${pair.was} and tape`} min={0} max={100} value={Math.round(at)} onChange={(e) => setAt(+e.target.value)} className="gwv-rg" />
			</div>
			<p className="gwv-cap">{name}</p>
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
