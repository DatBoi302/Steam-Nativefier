import { useEffect, useRef, type RefObject } from 'react';
import { breaks } from './diag/breaks';
import { picSources } from './gamePic';
import { getOverride, isShortcutApp } from './matchStore';
import { missedPicture, startAt } from './pics';

/**
 * The artwork of the game that is pointed at, faded into the right end of its line. One picture at a time, asked for only when the pointer stays on a line, so a
 * list of hundreds loads nothing for it. A line takes part with `data-art`: the game's id, or `0:STEAMID` for one that is not in the library yet.
 * The picture is no part of React's tree: it stands last in the line and goes with it.
 */
const REST = 70;
const CLASS = 'gw-rart';

export function sourcesOf(art: string): string[] {
	const [id, steam] = art.split(':').map(Number);
	if (!id) return steam ? picSources(0, steam, 'hero') : [];
	return isShortcutApp(id) ? picSources(id, getOverride(id) ?? 0, 'hero') : picSources(0, id, 'hero');
}

function drop(row: HTMLElement | null): void {
	for (const p of row?.querySelectorAll<HTMLElement>(`:scope > .${CLASS}`) ?? []) {
		p.classList.remove('on');
		setTimeout(() => p.remove(), 260);
	}
}

function show(row: HTMLElement, urls: string[], alive: () => boolean): void {
	const doc = row.ownerDocument;
	const box = doc.createElement('span');
	box.className = CLASS;
	box.setAttribute('aria-hidden', 'true');
	const img = doc.createElement('img');
	img.alt = '';
	img.draggable = false;
	let n = startAt(urls);
	const next = (): void => {
		if (n >= urls.length || !alive()) return;
		const url = (img.src = urls[n++]);
		// unpacked before it is put in, so nothing waits for it and it never appears in halves
		img.decode().then(() => {
			if (!alive()) return;
			box.appendChild(img);
			row.appendChild(box);
			void box.offsetWidth; // it starts unseen
			box.classList.add('on');
		}, () => (img.naturalWidth || missedPicture(url), next()));
	};
	next();
}

/** Spread what comes back over the list: `<div ref={list} {...useRowArt(list)}>`. */
export function useRowArt(list: RefObject<HTMLElement | null>) {
	const at = useRef<HTMLElement | null>(null);
	const timer = useRef(0);
	const to = (row: HTMLElement | null): void => {
		if (row === at.current) return;
		clearTimeout(timer.current);
		drop(at.current);
		at.current = row;
		const urls = row && !breaks.rowart ? sourcesOf(row.dataset.art!) : [];
		if (row && urls.length) timer.current = window.setTimeout(() => show(row, urls, () => at.current === row && row.isConnected), REST);
	};
	useEffect(() => () => clearTimeout(timer.current), []);
	const from = (e: { target: EventTarget }): HTMLElement | null => {
		const row = (e.target as HTMLElement).closest<HTMLElement>('[data-art]');
		return row && list.current?.contains(row) ? row : null;
	};
	return { onPointerOver: (e: { target: EventTarget }) => to(from(e)), onPointerLeave: () => to(null) };
}
