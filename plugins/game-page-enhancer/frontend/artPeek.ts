import { breaks } from './diag/breaks';
import { ensureStyles, getLibraryDocument } from './dom';
import { getCurrentPath } from './pageWatcher';

/**
 * The big hover preview of the Game Artwork rows: a floating card to the left of the settings panel (roughly the middle left of the
 * Steam window) that shows what the slot holds NOW next to the official picture it could be replaced with, so nothing has to
 * be flipped or applied to compare. It pops out of the thumbnail with a "genie" motion (squeezed to the thumbnail's spot, then
 * easing out to full size) and folds back into it. Plain DOM in the library window; it never takes the pointer, so hovering the
 * thumbnail stays stable.
 */

export type PeekCard = {
	label: string;
	/** A few quiet words beside the label */
	note?: string;
	/** null: nothing to show (the dashed placeholder says `empty`) */
	url: string | null;
	empty?: string;
	/** `current` / `official` tints the label */
	kind?: 'current' | 'official';
};

export type PeekOptions = {
	title: string;
	cards: PeekCard[];
	/** width / height of the picture's frame, and the widest a single card may get (px) */
	fit: { ratio: number; maxW: number };
	/** Show the cards centred over this area (a window of the page) instead of to the left of the settings panel; `stack` lays them out left to right or top to bottom. */
	area?: () => DOMRect | undefined;
	stack?: 'row' | 'column';
	/** Free space kept around the card inside `area` (px). */
	pad?: number;
	/** A see-through picture (a logo, an icon): it gets some air around it */
	bare?: boolean;
};

let el: HTMLElement | undefined;
let showTimer: ReturnType<typeof setTimeout> | undefined;
let hideTimer: ReturnType<typeof setTimeout> | undefined;
let anim: Animation | undefined;
let token = 0;
let watching: ReturnType<typeof setInterval> | undefined;

/** Leaving the page takes the small picture away from under the mouse, and then nothing says "the mouse left": the big one stayed on the screen. */
function watch(anchor: Element, card: HTMLElement): void {
	clearInterval(watching);
	const path = getCurrentPath();
	watching = setInterval(() => {
		if (el !== card) return clearInterval(watching);
		if (breaks.peek || (anchor.isConnected && anchor.getClientRects().length && getCurrentPath() === path)) return;
		clearInterval(watching);
		hidePeek();
	}, 120);
}

const reduce = (doc: Document) => !!doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function build(doc: Document, o: PeekOptions, w: number, h: number): HTMLElement {
	const root = doc.createElement('div');
	root.className = `gpe-peek ${o.stack === 'column' ? 'col' : ''}`;
	const head = doc.createElement('div');
	head.className = 'gpe-peek-title';
	head.textContent = o.title;
	const row = doc.createElement('div');
	row.className = 'gpe-peek-row';
	for (const c of o.cards) {
		const card = doc.createElement('div');
		card.className = `gpe-peek-card ${c.kind ?? ''}`;
		const label = doc.createElement('div');
		label.className = 'gpe-peek-label';
		label.textContent = c.label;
		const top = doc.createElement('div');
		top.className = 'gpe-peek-top';
		const note = doc.createElement('small');
		note.textContent = c.note ?? '';
		const dims = doc.createElement('em');
		top.append(label, note, dims);
		const frame = doc.createElement('div');
		frame.className = `gpe-peek-frame${o.bare ? ' bare' : ''}`;
		frame.style.width = `${w}px`;
		frame.style.height = `${h}px`;
		if (c.url) {
			const img = doc.createElement('img');
			img.alt = '';
			img.draggable = false;
			img.onload = () => void (dims.textContent = `${img.naturalWidth} × ${img.naturalHeight}`);
			img.src = c.url;
			img.onerror = () => {
				img.remove();
				const none = doc.createElement('span');
				none.textContent = 'Could not load';
				frame.appendChild(none);
			};
			frame.appendChild(img);
		} else {
			frame.classList.add('empty');
			const none = doc.createElement('span');
			none.textContent = c.empty ?? 'Nothing set';
			frame.appendChild(none);
		}
		card.append(top, frame);
		row.appendChild(card);
	}
	root.append(head, row);
	return root;
}

/** Offset (from the card's centre) and scale that squeeze the card onto the anchor, for the genie keyframes. */
function squeeze(card: DOMRect, anchor: DOMRect) {
	const dx = anchor.left + anchor.width / 2 - (card.left + card.width / 2);
	const dy = anchor.top + anchor.height / 2 - (card.top + card.height / 2);
	return { dx, dy, sx: Math.max(0.04, anchor.width / card.width), sy: Math.max(0.03, anchor.height / card.height) };
}

export function showPeek(anchor: Element, o: PeekOptions, doc: Document = getLibraryDocument()) {
	clearTimeout(hideTimer);
	clearTimeout(showTimer);
	const mine = ++token;
	showTimer = setTimeout(() => {
		if (mine !== token || !anchor.isConnected) return;
		ensureStyles(doc);
		anim?.cancel();
		el?.remove();
		const view = doc.defaultView!;
		const a = anchor.getBoundingClientRect();
		const over = o.area?.();
		const panel = anchor.closest('.gpe-settings-section, .gpe-art')?.getBoundingClientRect() ?? a;
		const n = o.cards.length;
		let w: number;
		let h: number;
		if (over) {
			// over a window: the cards share its room, in a row or in a column, as large as fits
			const gap = 14;
			const pad = o.pad ?? 44;
			const labelH = 28;
			const availW = over.width - pad * 2;
			const availH = over.height - pad * 2 - 30;
			if (o.stack === 'column') {
				h = Math.floor((availH - (n - 1) * gap - n * labelH) / n);
				w = Math.round(h * o.fit.ratio);
				if (w > availW) {
					w = Math.floor(availW);
					h = Math.round(w / o.fit.ratio);
				}
			} else {
				w = Math.floor((availW - (n - 1) * gap) / n);
				h = Math.round(w / o.fit.ratio);
				if (h > availH - labelH) {
					h = Math.floor(availH - labelH);
					w = Math.round(h * o.fit.ratio);
				}
			}
			if (w > o.fit.maxW) {
				w = o.fit.maxW;
				h = Math.round(w / o.fit.ratio);
			}
		} else {
			// the cards share the room to the left of the panel; a tall picture is capped by the window's height
			w = Math.min(o.fit.maxW, Math.floor((Math.max(320, panel.left - 90) - (n - 1) * 14) / n));
			h = Math.round(w / o.fit.ratio);
			if (h > view.innerHeight * 0.6) {
				h = Math.round(view.innerHeight * 0.6);
				w = Math.round(h * o.fit.ratio);
			}
		}
		const card = build(doc, o, w, h);
		card.style.visibility = 'hidden';
		doc.body.appendChild(card);
		el = card;
		watch(anchor, card);
		const r = card.getBoundingClientRect();
		const left = over ? Math.max(12, over.left + (over.width - r.width) / 2) : Math.max(12, Math.min(panel.left - r.width - 28, view.innerWidth - r.width - 12));
		const top = over ? Math.max(12, over.top + (over.height - r.height) / 2) : Math.max(12, Math.min((view.innerHeight - r.height) / 2, view.innerHeight - r.height - 12));
		card.style.left = `${left}px`;
		card.style.top = `${top}px`;
		card.style.visibility = 'visible';
		if (reduce(doc)) return;
		const s = squeeze(new DOMRect(left, top, r.width, r.height), a);
		const from = `translate(${s.dx}px, ${s.dy}px) scale(${s.sx}, ${s.sy})`;
		anim = card.animate(
			[
				{ transform: from, opacity: 0, clipPath: 'inset(0 38% 0 38% round 40px)' },
				{ transform: `translate(${s.dx * 0.25}px, ${s.dy * 0.25}px) scale(${0.55 + s.sx * 0.2}, 1.04)`, opacity: 1, clipPath: 'inset(0 8% 0 8% round 18px)', offset: 0.6 },
				{ transform: 'none', opacity: 1, clipPath: 'inset(0 0 0 0 round 8px)' },
			],
			{ duration: 300, easing: 'cubic-bezier(.2,.85,.25,1.04)', fill: 'both' },
		);
		card.style.transformOrigin = 'center center';
	}, 140);
}

export function hidePeek(anchor?: Element) {
	++token;
	clearTimeout(showTimer);
	const card = el;
	if (!card) return;
	clearTimeout(hideTimer);
	const doc = card.ownerDocument;
	anim?.cancel();
	if (reduce(doc) || !anchor?.isConnected) {
		card.remove();
		if (el === card) el = undefined;
		return;
	}
	const r = card.getBoundingClientRect();
	const s = squeeze(r, anchor.getBoundingClientRect());
	anim = card.animate(
		[
			{ transform: 'none', opacity: 1, clipPath: 'inset(0 0 0 0 round 8px)' },
			{ transform: `translate(${s.dx}px, ${s.dy}px) scale(${s.sx}, ${s.sy})`, opacity: 0, clipPath: 'inset(0 38% 0 38% round 40px)' },
		],
		{ duration: 170, easing: 'cubic-bezier(.5,0,.8,.4)', fill: 'both' },
	);
	hideTimer = setTimeout(() => {
		card.remove();
		if (el === card) el = undefined;
	}, 190);
}
