import { ensureStyles, getLibraryDocument } from './dom';

/**
 * The big hover preview of the Game Artwork rows: a floating card to the left of the settings panel (roughly the middle left of the
 * Steam window) that shows what the slot holds NOW next to the official picture it could be replaced with, so nothing has to
 * be flipped or applied to compare. It pops out of the thumbnail with a "genie" motion (squeezed to the thumbnail's spot, then
 * easing out to full size) and folds back into it. Plain DOM in the library window; it never takes the pointer, so hovering the
 * thumbnail stays stable.
 */

export type PeekCard = {
	label: string;
	/** null: nothing to show (the dashed placeholder says `empty`) */
	url: string | null;
	empty?: string;
	/** `current` / `official` tints the label */
	kind?: 'current' | 'official';
};

export type PeekOptions = { title: string; cards: PeekCard[]; /** width / height of the picture's frame, and the widest a single card may get (px) */ fit: { ratio: number; maxW: number } };

let el: HTMLElement | undefined;
let showTimer: ReturnType<typeof setTimeout> | undefined;
let hideTimer: ReturnType<typeof setTimeout> | undefined;
let anim: Animation | undefined;
let token = 0;

const reduce = (doc: Document) => !!doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function build(doc: Document, o: PeekOptions, w: number, h: number): HTMLElement {
	const root = doc.createElement('div');
	root.className = 'gpe-peek';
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
		const frame = doc.createElement('div');
		frame.className = 'gpe-peek-frame';
		frame.style.width = `${w}px`;
		frame.style.height = `${h}px`;
		if (c.url) {
			const img = doc.createElement('img');
			img.alt = '';
			img.draggable = false;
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
		card.append(label, frame);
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
		const panel = anchor.closest('.gpe-settings-section, .gpe-art')?.getBoundingClientRect() ?? a;
		// the cards share the room to the left of the panel; a tall picture is capped by the window's height
		const n = o.cards.length;
		let w = Math.min(o.fit.maxW, Math.floor((Math.max(320, panel.left - 90) - (n - 1) * 14) / n));
		let h = Math.round(w / o.fit.ratio);
		if (h > view.innerHeight * 0.6) {
			h = Math.round(view.innerHeight * 0.6);
			w = Math.round(h * o.fit.ratio);
		}
		const card = build(doc, o, w, h);
		card.style.visibility = 'hidden';
		doc.body.appendChild(card);
		el = card;
		const r = card.getBoundingClientRect();
		const left = Math.max(12, Math.min(panel.left - r.width - 28, view.innerWidth - r.width - 12));
		const top = Math.max(12, Math.min((view.innerHeight - r.height) / 2, view.innerHeight - r.height - 12));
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
