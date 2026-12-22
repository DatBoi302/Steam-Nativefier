import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Collapse } from './ui';

/**
 * The moving parts every menu of the plugin shares, so nothing jumps and it all moves alike:
 *   useSlider    the marker that slides to the chosen tab / segment
 *   Grow         a box whose height follows its content smoothly (another tab, an editor that opens, results that arrive)
 *   Drop         a heading that folds its content open (instead of <details>, which snaps)
 *   useLast      keeps the last value of something for as long as its exit animation runs
 *   fadePictures pictures fade in when they arrive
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

/** Put `box` on the strip and `bar` on an absolutely placed element in it: the bar takes the place of the strip's `button.on`. `strip`: changes when the strip is a new element. */
export function useSlider(strip?: unknown) {
	const box = useRef<HTMLDivElement>(null);
	const bar = useRef<HTMLElement>(null);
	const place = useCallback(() => {
		const p = bar.current;
		const on = box.current?.querySelector<HTMLElement>('button.on');
		if (p) p.style.opacity = on ? '' : '0'; // nothing chosen (another filter is on)
		if (!p || !on || !on.offsetWidth) return;
		const first = !p.dataset.init; // the first position is taken without sliding in from the edge
		if (first) p.style.transition = 'none';
		p.style.width = on.offsetWidth + 'px';
		p.style.translate = `${on.offsetLeft}px 0`;
		if (!first) return;
		p.dataset.init = '1';
		void p.offsetWidth;
		p.style.transition = '';
	}, []);
	useLayoutEffect(place);
	useEffect(() => {
		// fonts, counts and the layout settle after the first paint
		const t = setTimeout(place, 70);
		const ro = sizes(box.current, place);
		return () => {
			clearTimeout(t);
			ro?.disconnect();
		};
	}, [place, strip]);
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

/** Every picture under `host` fades in the first time it has loaded (one listener; it goes with the element). The live previews are left alone. */
export function fadePictures(host: HTMLElement): void {
	if (still(host)) return;
	const seen = new WeakSet<Element>();
	host.addEventListener(
		'load',
		(e) => {
			const i = e.target as HTMLElement;
			if (i.tagName !== 'IMG' || seen.has(i) || i.closest('.gwv')) return;
			seen.add(i);
			i.animate([{ opacity: 0 }, {}], { duration: 200, easing: 'ease-out' });
		},
		true,
	);
}
