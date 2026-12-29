import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Collapse } from './ui';
import { breaks } from './diag/breaks';

/**
 * The moving parts every menu of the plugin shares, so nothing jumps and it all moves alike:
 *   useSlider    the marker that slides to the chosen tab / segment (`jelly`: it stretches over, squashes against the edge and settles)
 *   Grow         a box whose height follows its content smoothly (another tab, an editor that opens, results that arrive)
 *   Drop         a heading that folds its content open (instead of <details>, which snaps)
 *   useLast      keeps the last value of something for as long as its exit animation runs
 * Colours, hover and press are plain CSS (source-v6.css, pageMenuCss.ts). Reduced motion switches the movement off; Run diagnostics checks all of it (ui.feel).
 */

/** The observer of the window the element is in: the plugin's own runs in Steam's hidden window, where nothing is ever drawn and it never reports. */
const sizes = (el: Element | null, cb: () => void): ResizeObserver | null => {
	const RO = (el?.ownerDocument.defaultView as any)?.ResizeObserver as typeof ResizeObserver | undefined;
	if (!el || !RO) return null;
	const ro = new RO(cb);
	ro.observe(el);
	return ro;
};
const still = (el: Element) => !!el.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * All markers are measured together, then moved together: measuring between two moves makes the browser restyle the whole window each time, which froze
 * pages with many selectors for seconds. They move by animation only, never by inline style: Steam has a rule that looks at every `style` in the page.
 */
const waiting = new Set<() => (() => void) | undefined>();
export function soon(measure: () => (() => void) | undefined): void {
	if (!waiting.size)
		queueMicrotask(() => {
			const all = [...waiting];
			waiting.clear();
			for (const move of all.map((f) => f())) move?.();
		});
	waiting.add(measure);
}

/** Put `box` on the strip and `bar` on an absolutely placed element in it (left / top 0, transform-origin 0 0): the bar takes the place of the strip's `.on`. `strip`: changes when the strip is a new element. */
/** Stretched over both places, pressed against the far edge, one small swing back. Never outside the place it goes to, so a tight strip cuts nothing off. */
function jellyFrames(from: { pos: number; size: number }, pos: number, size: number): Keyframe[] {
	const right = pos > from.pos;
	const span = Math.max(from.pos + from.size, pos + size) - Math.min(from.pos, pos);
	const at = (x: number, w: number, flat: number, offset: number): Keyframe => ({ offset, translate: `${x}px ${((1 - flat) * 50).toFixed(1)}%`, scale: `${w / size} ${flat}`, easing: 'cubic-bezier(.3,.1,.4,1)' });
	const edge = (w: number): number => (right ? pos + size - w : pos); // held at the edge it runs into
	return [at(from.pos, from.size, 1, 0), at(Math.min(from.pos, pos), span * 0.96, 0.8, 0.34), at(edge(size * 0.8), size * 0.8, 1, 0.62), at(edge(size), size, 0.93, 0.82), at(pos, size, 1, 1)];
}

export function useSlider(strip?: unknown, down = false, jelly = false) {
	const box = useRef<HTMLDivElement>(null);
	const bar = useRef<HTMLElement>(null);
	const at = useRef<{ el: HTMLElement; pos: number; size: number; slide?: Animation } | null>(null);
	const measure = useCallback(() => {
		const p = bar.current;
		const on = box.current?.querySelector<HTMLElement>('button.on');
		if (!p) return undefined;
		const pos = on ? (down ? on.offsetTop : on.offsetLeft) : 0;
		const size = on ? (down ? 1 : on.offsetWidth) : 0;
		const was = at.current?.el === p ? at.current : null; // a new element takes its first place without sliding in from the edge
		const same = !!was && was.pos === pos && was.size === size;
		// caught halfway: it goes on from where it is seen
		let from = was;
		if (was && !same && size && was.slide?.playState === 'running') {
			const now = p.getBoundingClientRect();
			const strip = box.current!.getBoundingClientRect();
			const k = strip.width / (box.current!.offsetWidth || 1) || 1;
			from = { el: p, pos: (down ? now.top - strip.top : now.left - strip.left) / k, size: down ? 1 : now.width / k };
		}
		return () => {
			p.classList.toggle('off', !size); // nothing chosen (another filter is on)
			if (!size || same) return;
			const move = (n: number) => (down ? `0 ${n}px` : `${n}px 0`);
			was?.slide?.cancel();
			p.animate([down ? { translate: move(pos) } : { translate: move(pos), width: `${size}px` }], { duration: 0, fill: 'forwards' });
			const slide = from && !still(p) ? jelly && !down ? p.animate(jellyFrames(from, pos, size), { duration: 440 }) : p.animate([{ translate: move(from.pos), scale: `${from.size / size} 1` }, { translate: move(pos), scale: '1 1' }], { duration: 320, easing: 'cubic-bezier(.16,1,.3,1)' }) : undefined;
			at.current = { el: p, pos, size, slide };
		};
	}, [down, jelly]);
	useLayoutEffect(() => soon(measure));
	useEffect(() => {
		// fonts, counts and the layout settle after the first paint
		const ro = sizes(box.current, () => soon(measure));
		box.current?.querySelectorAll('button').forEach((b) => ro?.observe(b));
		return () => ro?.disconnect();
	}, [measure, strip]);
	return { box, bar };
}

export function Grow({ children, className }: { children: ReactNode; className?: string }) {
	const out = useRef<HTMLDivElement>(null);
	const inn = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const o = out.current;
		const i = inn.current;
		if (!o || !i || still(o)) return undefined;
		let h = 0;
		let w = 0;
		let run: Animation | null = null;
		const ro = sizes(i, () => {
			const to = i.offsetHeight;
			const from = run ? o.getBoundingClientRect().height : h;
			const sideways = i.offsetWidth !== w; // the window is being resized: follow at once
			h = to;
			w = i.offsetWidth;
			if (sideways) return run?.cancel();
			// a part that folds open inside moves the height by itself
			const folding = i.getAnimations({ subtree: true }).some((a) => (a as CSSTransition).transitionProperty === 'grid-template-rows');
			if (!from || folding || Math.abs(to - from) < 3) return;
			run?.cancel();
			const mine = o.animate([{ height: `${from}px`, overflow: 'clip' }, { height: `${to}px`, overflow: 'clip' }], { duration: 260, easing: 'cubic-bezier(.16,1,.3,1)' });
			run = mine;
			mine.onfinish = mine.oncancel = () => {
				if (run === mine) run = null;
			};
		});
		return () => {
			ro?.disconnect();
			run?.cancel();
		};
	}, []);
	return (
		<div ref={out} className={className}>
			<div ref={inn}>{children}</div>
		</div>
	);
}

/** Styled by its own class: `.<className> > .gpe-drop` is the heading, `.open` is on the outer element while it is open. */
export function Drop({ className = '', head, children }: { className?: string; head: ReactNode; children: ReactNode }) {
	const [open, setOpen] = useState(false);
	return (
		<div className={`${className} ${open ? 'open' : ''}`}>
			<button type="button" className="gpe-drop" aria-expanded={open} onClick={() => setOpen(!open)}>
				{head}
			</button>
			<Collapse open={open}>{children}</Collapse>
		</div>
	);
}

/** `[what to draw, is it on its way out]` */
export function useLast<T>(v: T | null, ms = 170): [T | null, boolean] {
	const last = useRef<T | null>(null);
	const [, drop] = useState(0);
	if (v) last.current = v;
	useEffect(() => {
		if (v) return undefined;
		const t = setTimeout(() => {
			last.current = null;
			drop((n) => n + 1);
		}, ms);
		return () => clearTimeout(t);
	}, [v, ms]);
	return [last.current, !v && !!last.current];
}

/**
 * Brings `el` into view by moving the nearest list that scrolls, only as far as needed. The browser's own scrollIntoView may also move every box around it
 * that hides what runs over (the settings window itself, Steam's page).
 */
export function reveal(el: HTMLElement | null | undefined, block: 'nearest' | 'center' = 'nearest', smooth = false): void {
	const view = el?.ownerDocument.defaultView;
	if (!el || !view) return;
	let list = el.parentElement;
	while (list && !(/auto|scroll/.test(view.getComputedStyle(list).overflowY) && list.scrollHeight > list.clientHeight + 1)) list = list.parentElement;
	if (!list) return;
	const a = el.getBoundingClientRect();
	const b = list.getBoundingClientRect();
	const by = block === 'center' || breaks.pushup ? (a.top + a.bottom - b.top - b.bottom) / 2 : a.top < b.top || a.height > b.height ? a.top - b.top : Math.max(0, a.bottom - b.bottom);
	if (Math.abs(by) > 1) list.scrollBy({ top: by, behavior: smooth ? 'smooth' : 'auto' });
}

/** Children marked `data-s` slide from where they were to where they are now (the play bar's stats, the links). One with `data-held` is in the user's hand and is left alone. */
export function useSlide(ref: { current: HTMLElement | null }): void {
	const was = useRef(new Map<string, [number, number]>());
	useLayoutEffect(() => {
		const now = new Map<string, [number, number]>();
		for (const e of ref.current?.querySelectorAll<HTMLElement>('[data-s]') ?? []) {
			const k = e.dataset.s!;
			const at: [number, number] = [e.offsetLeft, e.offsetTop];
			const old = was.current.get(k);
			now.set(k, at);
			if (still(e) || !was.current.size || e.dataset.held !== undefined) continue;
			if (!old) e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250, easing: 'ease-out' });
			else if (old[0] !== at[0] || old[1] !== at[1]) e.animate([{ translate: `${old[0] - at[0]}px ${old[1] - at[1]}px` }, { translate: '0 0' }], { duration: 300, easing: 'cubic-bezier(.2, 0, 0, 1)' });
		}
		was.current = now;
	});
}

/**
 * Like useSlide, for a list whose lines also open and shut: things glide only when told so. Call what comes back right before the change; the next draw
 * takes everything marked `data-s` from where the eye last saw it (also in the middle of a glide) to its new place. `ref` must be what they are placed in.
 */
export function useGlide(ref: { current: HTMLElement | null }): () => void {
	const was = useRef<Map<string, number> | null>(null);
	useLayoutEffect(() => {
		const old = was.current;
		was.current = null;
		if (!old) return;
		for (const e of ref.current?.querySelectorAll<HTMLElement>('[data-s]') ?? []) {
			if (still(e) || e.dataset.held !== undefined) continue;
			const from = old.get(e.dataset.s!);
			if (from === undefined) e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250, easing: 'ease-out' });
			else if (Math.abs(from - e.offsetTop) > 0.6) e.animate([{ translate: `0 ${from - e.offsetTop}px` }, { translate: '0 0' }], { duration: 260, easing: 'cubic-bezier(.2, 0, 0, 1)' });
		}
	});
	return () => {
		const b = ref.current;
		if (!b) return;
		const top = b.getBoundingClientRect().top - b.scrollTop;
		was.current = new Map([...b.querySelectorAll<HTMLElement>('[data-s]')].map((e) => [e.dataset.s!, e.getBoundingClientRect().top - top]));
	};
}
