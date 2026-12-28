import { useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * A list that changes what it shows (a filter, a new answer): rows that stay in their column glide to their new place, new ones come up one after the other, the others
 * fade where they stood. `shot()` right before the change; `key` says that the list changed. Rows need a `data-k` of their own.
 */
const EASE = 'cubic-bezier(.2, .8, .2, 1)';
const GHOSTS = 'gpe-ghosts';

let left: { copy: HTMLElement; w: number; h: number; top: number } | undefined;

/**
 * Two tabs with the same skeleton: the one that goes stays on top as a picture of itself and fades, so what both have does not move or blink; the rows of the new list
 * come up below it. The tab needs `morph` (settingsSchema.tsx), or its pane slides in on top of this.
 */
export function useHandover(page: RefObject<HTMLElement | null>, list: string): void {
	useLayoutEffect(() => {
		const el = page.current;
		if (!el) return undefined;
		const old = left;
		left = undefined;
		if (old && !el.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches) {
			const { copy } = old;
			copy.classList.add(GHOSTS);
			copy.setAttribute('aria-hidden', 'true');
			copy.inert = true;
			copy.style.cssText += `;position:absolute;left:0;top:0;z-index:3;margin:0;pointer-events:none;width:${old.w}px;height:${old.h}px`;
			el.appendChild(copy);
			const was = copy.querySelector(list);
			if (was) was.scrollTop = old.top;
			const gone = copy.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: 'ease-out', fill: 'forwards' });
			gone.onfinish = gone.oncancel = () => copy.remove();
			const box = el.querySelector(list)?.getBoundingClientRect();
			let n = 0;
			for (const row of Array.from(el.querySelector(list)?.querySelectorAll<HTMLElement>('[data-k]') ?? [])) {
				if (row.getBoundingClientRect().top > box!.bottom) break;
				row.animate([{ opacity: 0, translate: '0 14px' }, { opacity: 1, translate: '0 0' }], { duration: 300, delay: 50 + 25 * Math.min(n++, 10), easing: EASE, fill: 'backwards' });
			}
		}
		return () => {
			// still in the document here: React takes a page out after its layout effects are undone
			const at = el.getBoundingClientRect();
			const mine = { copy: el.cloneNode(true) as HTMLElement, w: at.width, h: at.height, top: el.querySelector(list)?.scrollTop ?? 0 };
			mine.copy.querySelectorAll('.' + GHOSTS).forEach((g) => g.remove());
			left = mine;
			setTimeout((): void => {
				if (left === mine) left = undefined;
			}, 0); // no tab took it: the window was closed or another page opened
		};
	}, []); // eslint-disable-line react-hooks/exhaustive-deps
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
		let n = 0;
		for (const row of rows()) {
			row.getAnimations().forEach((a) => a.cancel()); // one still on its way starts again from where it was seen
			const to = row.getBoundingClientRect();
			const was = old.get(row.dataset.k!)?.at;
			// into another column or another size it fades: rows crossing each other are a mess
			const from = was && Math.abs(was.left - to.left) < 2 && Math.abs(was.width - to.width) < 2 ? was : undefined;
			if (from && seen(to, box)) old.delete(row.dataset.k!);
			if (!seen(to, box)) continue;
			if (!from) row.animate([{ opacity: 0, translate: '0 14px' }, { opacity: 1, translate: '0 0' }], { duration: 300, delay: 50 + 25 * Math.min(n++, 10), easing: EASE, fill: 'backwards' });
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
