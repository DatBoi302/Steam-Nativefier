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

/** A spring as a CSS easing: `bounce` 1 = none, less = it goes past its place a little and comes back. */
function spring(bounce: number, stiff = 7): string {
	const w = stiff / bounce;
	const d = w * Math.sqrt(Math.max(1e-6, 1 - bounce * bounce));
	const at = (t: number): number => 1 - Math.exp(-stiff * t) * (Math.cos(d * t) + (stiff / d) * Math.sin(d * t));
	return `linear(${Array.from({ length: 41 }, (_, i) => (i === 40 ? 1 : at(i / 40)).toFixed(4)).join(',')})`;
}
const GLIDE = spring(0.84);
const TOSS = spring(0.68, 6.5);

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
	const go = (el: HTMLElement, frames: Keyframe[], ms: number, easing: string, delay = 0): Animation => {
		const a = el.animate(frames, { duration: ms * k, delay: delay * k, easing, fill: 'both', id: 'gpe-move' });
		all.push(a);
		return a;
	};
	const w = now.frame.clientWidth;
	const h = now.frame.clientHeight;
	const pieces = move === 'deal' ? deal(now) : [];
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
		if (move === 'slide') {
			const x = way.x * (w + 24);
			const y = way.y * (h + 24);
			for (const e of old.inside) go(e, [{ translate: `${from.x}px ${from.y}px`, ...within(e) }, { translate: `${from.x - x}px ${from.y - y}px`, ...within(e) }], 500, GLIDE);
			for (const e of now.inside) go(e, [{ translate: `${from.x + x}px ${from.y + y}px`, ...within(e) }, { translate: '0px 0px', ...within(e) }], 500, GLIDE);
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
			const first = { opacity: 0, translate: deep ? '0px 0px' : `${way.x * 72}px ${way.y * 72}px`, scale: deep ? 1 - deep * 0.1 : 0.97 };
			// the first piece follows right behind the page that goes, however empty the page is
			const places = pieces.map((p) => (way.x + way.y < 0 && !deep ? 1 - p.at(way) : p.at(way)));
			const least = Math.min(...places);
			const span = Math.max(...places) - least || 1;
			for (const [i, { el, flat }] of pieces.entries()) {
				const wait = GONE + 170 * ((places[i] - least) / span);
				go(el, [{ opacity: 0 }, { opacity: 1 }], flat ? 160 : 90, 'linear', wait);
				if (!flat) go(el, [{ translate: first.translate, scale: first.scale }, { translate: '0px 0px', scale: 1 }], 420, TOSS, wait);
			}
		}
		const mine = {
			all,
			end: () => {
				if (running !== mine) return;
				running = null;
				gone();
				land(now.frame, all);
				all.forEach((a) => a.cancel());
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
 * What moved stays the layer it was: Steam's UI scale (Accessibility, 50 to 200 %) puts nearly everything between two pixels, and a layer that ends with its
 * animation is drawn anew into the page, half a pixel further and in another sharpness. (hops.py: 11,571 pixels changed on Stores at 95 %, none since.)
 */
function land(frame: HTMLElement, all: Animation[]): void {
	if (breaks.landhop) return;
	for (const a of all) {
		const el = (a.effect as KeyframeEffect).target as HTMLElement | null;
		if (el && frame.contains(el)) el.style.willChange = 'translate, scale';
	}
}

type Piece = { el: HTMLElement; at: (w: Way) => number; /** a surface with things on it: it only comes up, they are thrown */ flat: boolean };
/** What a page is made of, as the eye sees it: headings, cards, rows. A part that fills much of the page is taken apart. */
function deal({ frame, inside }: Side, part = 0.2): Piece[] {
	const box = frame.getBoundingClientRect();
	const view = frame.ownerDocument.defaultView!;
	const out: Piece[] = [];
	const look = (el: HTMLElement, depth: number): void => {
		const r = el.getBoundingClientRect();
		if (!r.width || !r.height || r.bottom < box.top || r.top > box.bottom || out.length > 60) return;
		const kids = Array.from(el.children).filter((k) => k instanceof (view as any).HTMLElement) as HTMLElement[];
		const add = (flat: boolean): void => {
			const y = Math.min(1, Math.max(0, (r.top - box.top) / box.height));
			const x = Math.min(1, Math.max(0, (r.left - box.left) / box.width));
			out.push({ el, flat, at: (w) => (w.x && !w.deep ? x * 0.65 + y * 0.35 : y * 0.85 + x * 0.15) });
		};
		const seen = Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top);
		// (a row of a list is one piece, not looked into: its inside may not be laid out yet, and asking for it does that)
		if (depth < 7 && kids.length && !el.dataset.k && !/^(BUTTON|P|H\d|LABEL)$/.test(el.tagName) && seen > box.height * part) {
			const c = view.getComputedStyle(el);
			if (!/, 0\)$|transparent/.test(c.backgroundColor) || c.boxShadow !== 'none' || parseFloat(c.borderTopWidth)) add(true);
			for (const k of kids) look(k, depth + 1);
		} else add(false);
	};
	for (const e of inside) look(e, 0);
	return out.length > 36 && part < 0.6 ? deal({ frame, inside }, part * 1.7) : out; // each piece is a layer: a full page goes in larger parts
}
