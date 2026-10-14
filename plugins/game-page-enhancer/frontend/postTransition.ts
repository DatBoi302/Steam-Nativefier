import { getLibraryDocument } from './dom';
import { onLocation } from './pageWatcher';

/**
 * Round-trip animation for Steam's article popover (the post reader that opens over a game page): it fades in over a blur that ramps
 * up while the post card rises into place, and on the way out it plays back the other way. Steam removes the popover the moment
 * the router leaves `event_to_show`, so the exit is played on a copy: the popover's blur wrapper is cloned (scroll position kept)
 * and faded out, then dropped. Plain CSS values through the Web Animations API; nothing of Steam's own markup is changed.
 */

const PAGE = '.AppPartnerEventsPage';
const HIDE_ATTR = 'data-gpe-post-enter';
const HIDE_STYLE = 'gpe-post-enter-style';
const reduce = (doc: Document) => !!doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

let wasOpen = false;
let enterToken = 0;

function waitFor(doc: Document, selector: string, ms: number): Promise<HTMLElement | null> {
	return new Promise((resolve) => {
		const t0 = Date.now();
		const look = () => {
			const el = doc.querySelector(selector) as HTMLElement | null;
			if (el) return resolve(el);
			if (Date.now() - t0 > ms) return resolve(null);
			setTimeout(look, 16);
		};
		look();
	});
}

const cardOf = (page: Element) => page.querySelector('.PartnerEvent.InLibraryView, [class*="InLibraryView"]') as HTMLElement | null;

/** Keeps the popover invisible from the moment the router opens it until its animation has taken over (otherwise it shows for a frame). */
function holdBack(doc: Document) {
	if (!doc.getElementById(HIDE_STYLE)) {
		const style = doc.createElement('style');
		style.id = HIDE_STYLE;
		style.textContent = `html[${HIDE_ATTR}] ${PAGE} { opacity: 0 !important; }`;
		doc.head.appendChild(style);
	}
	doc.documentElement.setAttribute(HIDE_ATTR, '1');
	setTimeout(() => doc.documentElement.removeAttribute(HIDE_ATTR), 1400); // safety net
}

async function enter(doc: Document) {
	const mine = ++enterToken;
	if (!reduce(doc)) holdBack(doc);
	const page = await waitFor(doc, PAGE, 1200);
	if (!page || mine !== enterToken || reduce(doc)) return doc.documentElement.removeAttribute(HIDE_ATTR);
	const blur = page.parentElement;
	const ease = 'cubic-bezier(.2,.8,.25,1)';
	const fade = page.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: 'ease-out', fill: 'backwards' });
	doc.documentElement.removeAttribute(HIDE_ATTR); // the running animation holds the first frame (fill: backwards)
	void fade;
	blur?.animate([{ backdropFilter: 'blur(0px)' }, { backdropFilter: 'blur(10px)' }], { duration: 320, easing: 'ease-out' });
	cardOf(page)?.animate([{ transform: 'translateY(34px) scale(.965)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380, easing: ease, delay: 40, fill: 'backwards' });
}

function exit(doc: Document) {
	enterToken++;
	doc.documentElement.removeAttribute(HIDE_ATTR);
	const page = doc.querySelector(PAGE) as HTMLElement | null;
	const blur = page?.parentElement as HTMLElement | null | undefined;
	const group = blur?.parentElement;
	if (!page || !blur || !group || reduce(doc)) return;
	const ghost = blur.cloneNode(true) as HTMLElement;
	ghost.setAttribute('aria-hidden', 'true');
	ghost.style.cssText += ';position:absolute;inset:0;pointer-events:none;z-index:50';
	const live = page.querySelector('[class*="AppPartnerEventsBody"]') ?? page.parentElement?.querySelector('[class*="AppPartnerEventsBody"]');
	group.appendChild(ghost);
	const ghostBody = ghost.querySelector('[class*="AppPartnerEventsBody"]') as HTMLElement | null;
	if (ghostBody && live) ghostBody.scrollTop = (live as HTMLElement).scrollTop;
	const gpage = ghost.querySelector(PAGE) as HTMLElement | null;
	const gcard = gpage && cardOf(gpage);
	const out = (el: Element | null, frames: Keyframe[], ms: number) => el?.animate(frames, { duration: ms, easing: 'cubic-bezier(.5,0,.8,.4)', fill: 'forwards' });
	out(gpage, [{ opacity: 1 }, { opacity: 0 }], 210);
	out(ghost, [{ backdropFilter: 'blur(10px)' }, { backdropFilter: 'blur(0px)' }], 210);
	out(gcard, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(22px) scale(.975)', opacity: 0 }], 210);
	setTimeout(() => ghost.remove(), 260);
}

export function startPostTransition() {
	onLocation((location) => {
		const open = !!location?.state?.event_to_show;
		if (open === wasOpen) return;
		wasOpen = open;
		const doc = getLibraryDocument();
		if (open) void enter(doc);
		else exit(doc);
	});
}
