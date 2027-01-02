import { breaks } from './diag/breaks';
import { getMovePace, type PageMove } from './prefs';

/**
 * How a page of the settings goes and the next one comes. Two pages are never see-through over each other: they stand edge to edge, or the first is gone before the
 * second comes. Only `translate`, `scale`, `transform` and `opacity` of whole parts move, so the browser needs no new drawing for a frame.
 *   frame   the box that stays and cuts off what is outside it (`data-gpe-moving` holds its scroll bar back)
 *   inside  what moves in it
 * Which of the three it is, and how fast, is a setting (About, Effects).
 */
export type Way = { x: number; y: number; deep?: number };
export type Side = { frame: HTMLElement; inside: HTMLElement[] };

/** A spring: how much of the way is left at `t` (0 to 1). `bounce` 1 = none, less = it goes past its place a little and comes back. Nothing is left at the end. */
function spring(bounce: number, stiff = 7): (t: number) => number {
	const w = stiff / bounce;
	const d = w * Math.sqrt(Math.max(1e-6, 1 - bounce * bounce));
	return (t) => Math.exp(-stiff * t) * (Math.cos(d * t) + (stiff / d) * Math.sin(d * t)) * (t < 0.7 ? 1 : 1 - ((t - 0.7) / 0.3) ** 2);
}
const GLIDE = spring(0.84);
const TOSS = spring(0.68, 6.5);

type Step = { offset: number; left: number; easing?: string };
/**
 * The way home in steps. Between two pixels every letter and box is rounded by itself, so a page that creeps through its last pixel has parts that stand a pixel
 * off until it rests, and then they jump (at 95 % UI scale: nearly all of them). So the last `near` pixels go in whole pixels of the screen, all parts alike; for a
 * size there are no whole pixels: it is right from there on.
 *   px   how long the way is, in pixels of the screen
 */
function steps(left: (t: number) => number, px: number, whole: boolean, near = whole ? 3 : 1): Step[] {
	const N = 240;
	if (breaks.tailhop) return [...Array.from({ length: 40 }, (_, i) => ({ offset: i / 40, left: left(i / 40) })), { offset: 1, left: 0 }];
	let last = N;
	while (last > 0 && Math.abs(left(last / N) * px) <= near) last--;
	const turn = Math.min(N, last + 1);
	const at = (i: number): number => (whole ? Math.round(left(i / N) * px) / px || 0 : 0);
	const end = at(turn);
	const easing = `linear(${Array.from({ length: 31 }, (_, i) => (i === 30 ? 1 : (1 - left((turn / N) * (i / 30))) / (1 - end || 1)).toFixed(4)).join(',')})`;
	const out: Step[] = [{ offset: 0, left: 1, easing }, { offset: turn / N, left: end, easing: 'step-end' }];
	for (let i = turn + 1; i < N; i++) if (at(i) !== out[out.length - 1].left) out.push({ offset: i / N, left: at(i), easing: 'step-end' });
	if (turn < N) out.push({ offset: 1, left: 0 });
	return out;
}

let running: { all: Animation[]; end: () => void } | null = null;
/** The move that is on its way is over at once (the next click does not wait for it). */
export const settle = (): void => running?.end();
/** Everything takes its time times this. */
export const pace = (): number => ({ slow: 1.35, normal: 1, fast: 0.75 })[getMovePace()];
/** ms until a page stands still. */
export const moveTime = (): number => 670 * pace();
/** ms until the page that goes is gone, before the next one comes (`deal`). */
export const GONE = 80;

/** Where something on its way is seen right now. */
export function offsetOf(el: Element | null | undefined): { x: number; y: number } {
	const [x, y] = (el ? el.ownerDocument.defaultView!.getComputedStyle(el).translate : '').split(' ').map(parseFloat);
	return { x: x || 0, y: y || 0 };
}

/** Measures now and gives back what starts the move, so that everything on the page is measured before the first thing changes (`soon`, motion.tsx). */
export function plan(move: PageMove, old: Side, now: Side, way: Way, gone: () => void, from = { x: 0, y: 0 }): () => void {
	settle();
	const k = pace();
	const all: Animation[] = [];
	const dpr = now.frame.ownerDocument.defaultView!.devicePixelRatio || 1;
	const go = (el: HTMLElement, frames: Keyframe[], ms: number, easing = 'linear', delay = 0): Animation => {
		const a = el.animate(frames, { duration: ms * k, delay: delay * k, easing, fill: 'both', id: 'gpe-move' });
		all.push(a);
		return a;
	};
	const w = now.frame.clientWidth;
	const h = now.frame.clientHeight;
	// a box that has room for all it holds: what is thrown in it reaches past its edge for a moment, and a scroll bar would push everything aside
	const calm: HTMLElement[] = [];
	const pieces = move === 'deal' ? deal(now, calm) : [];
	// a page longer than its frame is as high as the frame while it moves, or what is out of sight would lie over the other page
	const cut = new Map<HTMLElement, string>();
	if (move === 'slide' && !breaks.slidelong)
		for (const { frame, inside } of [old, now]) {
			const f = frame.getBoundingClientRect();
			for (const e of inside) {
				const r = e.getBoundingClientRect();
				const k1 = r.height / (e.offsetHeight || r.height) || 1;
				if (r.bottom > f.bottom + 1 || r.top < f.top - 1) cut.set(e, `inset(${Math.max(0, f.top - r.top) / k1}px -60px ${Math.max(0, r.bottom - f.bottom) / k1}px -60px)`);
			}
		}
	const within = (e: HTMLElement): Keyframe => (cut.has(e) ? { clipPath: cut.get(e) } : {});
	return () => {
		if (!breaks.twoghosts) settle(); // two that were measured together: only one can be on its way
		old.frame.dataset.gpeMoving = now.frame.dataset.gpeMoving = '1';
		if (!breaks.movebar) for (const e of calm) e.style.overflowY = 'hidden';
		if (move === 'slide') {
			const x = way.x * (w + 24);
			const y = way.y * (h + 24);
			const way2 = { x: from.x + x, y: from.y + y };
			const home = steps(GLIDE, Math.max(1, Math.abs(way2.x), Math.abs(way2.y)) * dpr, true);
			const slide = (e: HTMLElement, dx: number, dy: number): Animation => go(e, home.map(({ offset, left, easing }) => ({ offset, easing, translate: `${way2.x * left - dx}px ${way2.y * left - dy}px`, ...within(e) })), 500);
			for (const e of old.inside) slide(e, x, y);
			for (const e of now.inside) slide(e, 0, 0);
		} else if (move === 'cube') {
			const side = way.x ? w : h;
			const turn = (deg: number): string => `perspective(${side * 2.4}px) translateZ(${-side / 2}px) ${way.x ? 'rotateY' : 'rotateX'}(${deg}deg) translateZ(${side / 2}px)`;
			const to = way.x ? -90 * way.x : 90 * way.y;
			for (const [f, a, b] of [[old.frame, 0, to], [now.frame, -to, 0]] as const) {
				go(f, [{ transform: turn(a), backfaceVisibility: 'hidden' }, { transform: turn(b), backfaceVisibility: 'hidden' }], 520, 'cubic-bezier(.45,.05,.15,1)');
				go(f, [{ scale: 1 }, { scale: 0.88, offset: 0.4 }, { scale: 1 }], 520, 'ease-in-out');
			}
		} else {
			const { deep = 0 } = way;
			for (const e of old.inside) go(e, [{ opacity: 1, translate: '0px 0px', scale: 1 }, { opacity: 0, translate: deep ? '0px 0px' : `${way.x * -44}px ${way.y * -44}px`, scale: deep ? 1 + deep * 0.05 : 1 }], breaks.seethrough ? 300 : GONE, 'ease-in');
			const small = deep ? deep * 0.1 : 0.03;
			const home = deep ? steps(TOSS, (Math.abs(small) * Math.max(w, h) * dpr) / 2, false) : steps(TOSS, 72 * dpr, true);
			// (the size is right when the whole pixels begin: it would move the letters sideways)
			const toss = home.map(({ offset, left, easing }, i): Keyframe => ({ offset, easing, translate: deep ? '0px 0px' : `${way.x * 72 * left}px ${way.y * 72 * left}px`, scale: 1 - small * (deep || !i || breaks.tailhop ? left : 0) }));
			// the first piece follows right behind the page that goes, however empty the page is
			const places = pieces.map((p) => (way.x + way.y < 0 && !deep ? 1 - p.at(way) : p.at(way)));
			const least = Math.min(...places);
			const span = Math.max(...places) - least || 1;
			for (const [i, { el, flat, seen }] of pieces.entries()) {
				const wait = GONE + 170 * ((places[i] - least) / span);
				go(el, [{ opacity: 0 }, { opacity: breaks.fadefull ? 1 : seen }], flat ? 160 : 90, 'linear', wait);
				if (!flat) go(el, toss, 420, 'linear', wait);
			}
		}
		if (!breaks.latelayer) layers(now.frame, all);
		const mine = {
			all,
			end: () => {
				if (running !== mine) return;
				running = null;
				gone();
				if (breaks.latelayer) layers(now.frame, all);
				all.forEach((a) => a.cancel());
				for (const e of calm) e.style.overflowY = '';
				delete now.frame.dataset.gpeMoving;
			},
		};
		running = mine;
		if (!breaks.twoghosts) setTimeout(mine.end, moveTime() + 400); // also when the browser draws no frames (Steam is covered): the page that came must not stay unseen
		// the page that went is taken out as soon as it is out of sight
		void Promise.all(all.filter((a) => old.frame.contains((a.effect as KeyframeEffect).target)).map((a) => a.finished)).then(gone, () => undefined);
		void Promise.all(all.map((a) => a.finished)).then(mine.end, () => undefined);
	};
}

/**
 * The parts of the page that comes are layers from the first frame and stay it. Steam's UI scale (Accessibility, 50 to 200 %) puts nearly everything between two
 * pixels, and where a part is rounded to depends on what is a layer around it. Made one when the move is over (or no longer one), parts of the page jump by a pixel
 * just as it comes to rest. Also those that only fade in: the others stand in them. (hops.py compares the last moment with the rest: 0 pixels.)
 */
function layers(frame: HTMLElement, all: Animation[]): void {
	if (breaks.landhop) return;
	for (const a of all) {
		const el = (a.effect as KeyframeEffect).target as HTMLElement | null;
		if (el && frame.contains(el)) el.style.willChange = 'translate, scale';
	}
}

type Piece = { el: HTMLElement; at: (w: Way) => number; /** a surface with things on it: it only comes up, they are thrown */ flat: boolean; /** how much it is seen through when it stands */ seen: string };
/** What a page is made of, as the eye sees it: headings, cards, rows. A part that fills much of the page is taken apart. */
function deal({ frame, inside }: Side, calm: HTMLElement[], part = 0.2): Piece[] {
	const box = frame.getBoundingClientRect();
	const view = frame.ownerDocument.defaultView!;
	const out: Piece[] = [];
	const look = (el: HTMLElement, depth: number): void => {
		const r = el.getBoundingClientRect();
		if (!r.width || !r.height || r.bottom < box.top || r.top > box.bottom || out.length > 60) return;
		const kids = Array.from(el.children).filter((k) => k instanceof (view as any).HTMLElement) as HTMLElement[];
		const add = (flat: boolean): void => {
			// a part that fades in by itself when it is new is still unseen now: the move brings it in, and its own strength is the one it has afterwards
			if (!breaks.rowpop) for (const a of el.getAnimations()) if ('animationName' in a && a.effect?.getComputedTiming().endTime !== Infinity) a.finish();
			const y = Math.min(1, Math.max(0, (r.top - box.top) / box.height));
			const x = Math.min(1, Math.max(0, (r.left - box.left) / box.width));
			out.push({ el, flat, seen: view.getComputedStyle(el).opacity, at: (w) => (w.x && !w.deep ? x * 0.65 + y * 0.35 : y * 0.85 + x * 0.15) });
		};
		const seen = Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top);
		// (a row of a list is one piece, not looked into: its inside may not be laid out yet, and asking for it does that)
		if (depth < 7 && kids.length && !el.dataset.k && !/^(BUTTON|P|H\d|LABEL)$/.test(el.tagName) && seen > box.height * part) {
			const c = view.getComputedStyle(el);
			if (/auto|scroll/.test(c.overflowY) && el.scrollHeight <= el.clientHeight) calm.push(el);
			if (!/, 0\)$|transparent/.test(c.backgroundColor) || c.boxShadow !== 'none' || parseFloat(c.borderTopWidth)) add(true);
			for (const k of kids) look(k, depth + 1);
		} else add(false);
	};
	for (const e of inside) look(e, 0);
	return out.length > 36 && part < 0.6 ? deal({ frame, inside }, (calm.splice(0), calm), part * 1.7) : out; // each piece is a layer: a full page goes in larger parts
}
