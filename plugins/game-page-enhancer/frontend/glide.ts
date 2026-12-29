import { useLayoutEffect, useRef, type RefObject } from 'react';
import { breaks } from './diag/breaks';
import { soon } from './motion';
import { GONE, moveTime, offsetOf, pace, plan, settle, type Side, type Way } from './moves';
import { getPageMove } from './prefs';

/**
 * A list that changes what it shows (a filter, a new answer): rows that stay in their column glide to their new place, new ones come up one after the other, the others
 * fade where they stood. `shot()` right before the change; `key` says that the list changed. Rows need a `data-k` of their own.
 */
const EASE = 'cubic-bezier(.2, .8, .2, 1)';
const GHOSTS = 'gpe-ghosts';

let left: { copy: HTMLElement; h: number; top: number } | undefined;

/** Where the page goes to, in steps: a tab to the right is x 1, an area further down is y 1. Set while the new page is drawn. */
export type { Way } from './moves';
/** The settings window that is open: its scrolling box and where it goes to. */
export const stage: { body?: RefObject<HTMLElement | null>; way?: RefObject<Way> } = {};

const kids = (e: Element): HTMLElement[] => Array.from(e.children) as HTMLElement[];
const calm = (e: Element): boolean => !!e.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches;
const visible = (frame: HTMLElement): HTMLElement[] => {
	const box = frame.getBoundingClientRect();
	const out: HTMLElement[] = [];
	for (const k of kids(frame)) {
		const r = k.getBoundingClientRect();
		if (r.top > box.bottom) break;
		if (r.height && r.bottom > box.top) out.push(k);
	}
	return out;
};
/** A copy of something that is about to go: only a picture, nobody can press or read it. */
function ghost(el: HTMLElement, css: string): HTMLElement {
	const copy = el.cloneNode(true) as HTMLElement;
	copy.querySelectorAll('.' + GHOSTS).forEach((g) => g.remove());
	copy.classList.add(GHOSTS);
	copy.setAttribute('aria-hidden', 'true');
	copy.inert = true;
	copy.style.cssText += `;position:absolute;margin:0;pointer-events:none;${css}`;
	// whatever goes wrong with its move, a copy never outlives it
	if (!breaks.twoghosts) setTimeout(() => copy.remove(), moveTime() + 500);
	return copy;
}

/**
 * Two tabs with the same skeleton: what both have does not move, only the lists do. What is around them turns into the other; a panel full of its own things empties
 * first. The tab needs `morph` (settingsSchema.tsx), or its pane moves on top of this.
 */
export function useHandover(page: RefObject<HTMLElement | null>, list: string): void {
	useLayoutEffect(() => {
		const el = page.current;
		if (!el) return undefined;
		const old = left;
		left = undefined;
		const was = old?.copy.querySelector<HTMLElement>(list);
		const to = el.querySelector<HTMLElement>(list);
		if (old && was && to && stage.way?.current && !calm(el)) {
			el.appendChild(old.copy);
			const way = stage.way.current;
			soon(() => {
				was.scrollTop = old.top;
				const sides: Side[] = [was, to].map((frame) => ({ frame, inside: visible(frame) }));
				const full = old.h * 0.6;
				const k = pace();
				const fades: Array<() => void> = [];
				for (let a = was, b = to; a !== old.copy && b !== el; a = a.parentElement!, b = b.parentElement!)
					for (const [i, e] of kids(a.parentElement!).entries()) {
						if (e === a) continue;
						const panel = e.offsetHeight > full;
						fades.push(() => e.animate([{ opacity: 1 }, { opacity: 0 }], { duration: GONE * k, fill: 'forwards' }));
						let now = panel ? kids(b.parentElement!)[i] : undefined;
						while (now?.children.length === 1) now = now.firstElementChild as HTMLElement;
						for (const c of now ? kids(now) : []) fades.push(() => c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 * k, delay: GONE * k, fill: 'backwards' }));
					}
				const start = plan(getPageMove(), sides[0], sides[1], way, () => old.copy.remove());
				return () => (start(), fades.forEach((f) => f()));
			});
		}
		return () => {
			// still in the document here: React takes a page out after its layout effects are undone
			const at = el.getBoundingClientRect();
			const top = el.querySelector(list)?.scrollTop ?? 0;
			const mine = { copy: ghost(el, `background:none;left:0;top:0;z-index:3;width:${at.width}px;height:${at.height}px`), h: at.height, top };
			left = mine;
			setTimeout((): void => {
				if (left === mine) left = undefined;
			}, 0); // no tab took it: the window was closed or another page opened
		};
	}, []); // eslint-disable-line react-hooks/exhaustive-deps
}

const rise = (row: HTMLElement, n: number) => row.animate([{ opacity: 0, translate: '0 14px' }, { opacity: 1, translate: '0 0' }], { duration: 300, delay: 50 + 25 * Math.min(n, 10), easing: EASE, fill: 'backwards' });

let next: { copy: HTMLElement; part?: string; way: Way; from: { x: number; y: number }; tops: number[][] } | null = null;

/** A copy of the page as it stands is laid over it, before the page changes. */
function leave(box: HTMLElement, way: Way, part?: string): void {
	if (!box.isConnected || breaks.noexit || box.closest('.leaving') || calm(box)) return;
	// a part of a page that goes as a whole: `next` stands until the page that comes has taken it. Not by the clock: on a busy PC the first copy alone took longer
	// than any limit, a second one was made and the first stayed over the page for good.
	if (next && !breaks.twoghosts) return;
	const move = getPageMove();
	const host = box.parentElement!;
	// one that is still on its way: this one goes on from where it is seen
	const from = move === 'slide' ? offsetOf(part ? box.querySelector(part)?.firstElementChild : box.querySelector(':scope > .gw-pane')) : { x: 0, y: 0 };
	const tops = Array.from(box.querySelectorAll<HTMLElement>('*')).flatMap((e, i) => (e.scrollTop ? [[i, e.scrollTop]] : []));
	tops.push([-1, box.scrollTop]);
	const whole = move === 'cube' && !part; // a side of the cube has its surface
	const css = `z-index:2;${whole ? '' : 'background:none;border-color:transparent;'}left:${box.offsetLeft}px;top:${box.offsetTop}px;width:${box.offsetWidth}px;height:${box.offsetHeight}px`;
	settle();
	const copy = ghost(box, css);
	copy.querySelectorAll('img').forEach((i) => ((i.decoding = 'sync'), (i.loading = 'eager')));
	// what stays is there already: seen twice, see-through things light up for a moment
	const goes = part && breaks.pvtwice ? null : whole ? null : copy.querySelector<HTMLElement>(part ?? ':scope > .gw-pane');
	if (goes) (copy.style.visibility = 'hidden'), (goes.style.visibility = 'visible');
	host.appendChild(copy);
	const mine = { copy, part, way, from, tops };
	next = mine;
	setTimeout((): void => {
		if (next === mine) (next = null), copy.remove(); // no page took its place
	}, 0);
}

/** The page that came is in the document: both move. */
function enter(body: HTMLElement, top = true): (() => void) | undefined {
	const n = next;
	next = null;
	if (!n) return undefined;
	// scrolled here, not when it was copied: the browser lays out the copy and the new page in one go
	const all = n.copy.querySelectorAll<HTMLElement>('*');
	for (const [i, y] of n.tops) (i < 0 ? n.copy : all[i])?.scrollTo(0, y);
	const to = n.part ? body.querySelector<HTMLElement>(n.part) : body;
	const was = n.part ? n.copy.querySelector<HTMLElement>(n.part) : n.copy;
	if (!to || !was) return () => n.copy.remove();
	if (!n.part && top) body.scrollTop = 0;
	const side = (frame: HTMLElement): Side => ({ frame, inside: n.part ? visible(frame) : Array.from(frame.querySelectorAll<HTMLElement>(':scope > .gw-pane')) });
	return plan(getPageMove(), side(was), side(to), n.way, () => n.copy.remove(), n.from);
}

/** The page that is open makes the move by itself, to show what was just chosen. */
export function showMove(): void {
	const body = stage.body?.current;
	if (!body) return;
	leave(body, { x: 0, y: 1 });
	soon(() => enter(body, false));
}

/**
 * Makes the page it stands in go, and the next one come, as one move (moves.ts). `part` = only this box changes, what is around it stays where it is.
 * `step` = a page inside a page: 1 = in, -1 = back out.
 */
export function Leaves({ part, step }: { part?: string; step?: () => number }): null {
	useLayoutEffect(() => {
		const body = stage.body?.current;
		if (next && body) soon(() => enter(body)); // after the page has put its scroll and its parts in place
		return () => {
			// still in the document here: React takes a page out after its layout effects are undone
			const box = stage.body?.current;
			const way = step ? { x: step(), y: 0, deep: step() } : stage.way?.current;
			if (box && way) leave(box, way, part);
		};
	}, []); // eslint-disable-line react-hooks/exhaustive-deps
	return null;
}

export function useGlide(list: RefObject<HTMLElement | null>, key: string): () => void {
	const was = useRef<Map<string, { at: DOMRect; el: HTMLElement; look: string }> | null>(null);
	const rows = () => Array.from(list.current?.querySelectorAll<HTMLElement>('[data-k]') ?? []);
	const seen = (r: DOMRect, box: DOMRect) => r.bottom > box.top && r.top < box.bottom;

	useLayoutEffect(() => {
		const el = list.current;
		const old = was.current;
		was.current = null;
		if (!el || !old || el.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		const host = el.parentElement!;
		host.querySelector('.' + GHOSTS)?.remove();
		const box = el.getBoundingClientRect();
		const now = rows();
		for (const row of now) row.getAnimations().forEach((a) => a.cancel()); // one still on its way starts again from where it was seen
		const ends = now.map((row) => row.getBoundingClientRect()); // all are measured before the first one moves
		let n = 0;
		for (const [i, row] of now.entries()) {
			const to = ends[i];
			const was = old.get(row.dataset.k!)?.at;
			// into another column or another size it fades: rows crossing each other are a mess
			const from = was && Math.abs(was.left - to.left) < 2 && Math.abs(was.width - to.width) < 2 ? was : undefined;
			if (from && seen(to, box)) old.delete(row.dataset.k!);
			if (!seen(to, box)) continue;
			if (!from) rise(row, n++);
			else if (from.top !== to.top) row.animate([{ translate: `0 ${from.top - to.top}px` }, { translate: '0 0' }], { duration: 380, easing: EASE });
		}
		if (!old.size) return;
		const layer = el.ownerDocument.createElement('div');
		layer.className = `${old.values().next().value!.look} ${GHOSTS}`; // the look the list had: its rows are styled through it
		layer.setAttribute('aria-hidden', 'true');
		layer.inert = true;
		const base = host.getBoundingClientRect();
		layer.style.cssText = `position:absolute;margin:0;padding:0;overflow:hidden;pointer-events:none;left:${box.left - base.left}px;top:${box.top - base.top}px;width:${box.width}px;height:${box.height}px`;
		for (const { at, el: copy } of old.values()) {
			copy.style.cssText += `;position:absolute;margin:0;box-sizing:border-box;left:${at.left - box.left}px;top:${at.top - box.top}px;width:${at.width}px;height:${at.height}px`;
			layer.appendChild(copy);
		}
		host.appendChild(layer);
		const gone = layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, easing: 'ease-out', fill: 'forwards' });
		gone.onfinish = gone.oncancel = () => layer.remove();
	}, [key]); // eslint-disable-line react-hooks/exhaustive-deps

	return () => {
		const box = list.current?.getBoundingClientRect();
		if (!box) return;
		was.current = new Map();
		for (const row of rows()) {
			const at = row.getBoundingClientRect();
			if (seen(at, box)) was.current.set(row.dataset.k!, { at, el: row.cloneNode(true) as HTMLElement, look: list.current!.className });
		}
	};
}
