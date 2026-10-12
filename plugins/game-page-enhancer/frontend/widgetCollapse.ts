import { Millennium } from 'millennium';
import { getLibraryDocument } from './dom';
import { getCurrentAppid, onAppPage, onNavigate } from './pageWatcher';
import { getCollapsedSections, pagePersists, setCollapsedSections } from './prefs';

/**
 * Collapsible widgets: every titled section on a game page (native ones and ours) folds down to its header.
 *
 * The header gets a chevron that only shows on hover or while a section is moving; clicking the header (or the chevron)
 * folds the section: the body slides shut (height + padding + opacity through the Web Animations API), the chevron
 * flips with a small overshoot and the title "breathes" (letter-spacing). The folded state is a data attribute on the
 * section -- React rewrites `class` and `style` of native nodes but leaves unknown attributes alone.
 *
 * Which sections are folded is remembered per game when the page persists (global default + per-game override in
 * prefs.ts), otherwise only for the current visit. A toolbar button next to the game's info button folds / unfolds all.
 */

const COLL = 'data-gpe-coll'; // decorated section
const FOLDED = 'data-gpe-collapsed'; // folded section
const MOVING = 'data-gpe-moving'; // while the animation runs
const STYLE_ID = 'gpe-collapse-styles';
const STYLE_VERSION = '3';
const SECTION = '.AppDetailsSection';
const SKIP = '.Rollup'; // carousels with their own close button
export const COLLAPSE_ALL_MARKER = 'data-gpe-collapse-all';

const DURATION = 360;
const EASE = 'cubic-bezier(.32,.72,0,1)';

const CSS = `
[${COLL}] > h2 { cursor: pointer; user-select: none; -webkit-user-select: none; }
[${COLL}] > h2 .gpe-chev { display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 14px; margin-inline-start: 7px; vertical-align: -2px;
	opacity: 0; transform: translateX(-5px) scale(.7); transition: opacity .18s ease, transform .42s cubic-bezier(.34,1.7,.5,1); color: inherit; flex: none; pointer-events: auto; }
[${COLL}] > h2 .gpe-chev svg { width: 12px; height: 12px; display: block; fill: none; stroke: currentColor; stroke-width: 2.6; stroke-linecap: round; stroke-linejoin: round;
	transform: rotate(0deg); transition: transform .46s cubic-bezier(.34,1.8,.5,1); }
[${COLL}] > h2:hover .gpe-chev, [${COLL}] > h2:focus-within .gpe-chev, [${COLL}][${MOVING}] > h2 .gpe-chev { opacity: .85; transform: none; }
[${COLL}] > h2 .gpe-chev:hover { opacity: 1; }
[${FOLDED}] > h2 .gpe-chev svg { transform: rotate(-90deg); }
[${COLL}] > h2 .gpe-chev:focus-visible { outline: 1px solid currentColor; outline-offset: 2px; border-radius: 3px; }
[${FOLDED}] > .AppDetailsSectionContainer { display: none !important; }
[${COLL}] > h2 .LabelText { transition: opacity .3s ease, transform .3s ease; }
[${FOLDED}] > h2 .LabelText { opacity: .72; }
[${FOLDED}] > h2:hover .LabelText { opacity: 1; }
[${COLL}] > h2.gpe-breathe .LabelText { animation: gpeBreathe .62s cubic-bezier(.3,.9,.4,1); }
@keyframes gpeBreathe { 0% { letter-spacing: normal; } 38% { letter-spacing: .13em; transform: translateX(3px); } 100% { letter-spacing: normal; transform: none; } }
[${FOLDED}] { margin-bottom: 4px; }
[${COLL}] { transition: margin-bottom .3s ease; }
[${COLLAPSE_ALL_MARKER}] svg { transition: transform .5s cubic-bezier(.34,1.6,.5,1); }
[${COLLAPSE_ALL_MARKER}].gpe-all-folded svg { transform: rotate(180deg); }
@media (prefers-reduced-motion: reduce) { [${COLL}] > h2 .gpe-chev, [${COLL}] > h2 .gpe-chev svg { transition: none; } [${COLL}] > h2.gpe-breathe .LabelText { animation: none; } }
`;

const CHEVRON_SVG = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.4 4.4 6 8l3.6-3.6"/></svg>';

function ensureStyle(doc: Document) {
	let style = doc.getElementById(STYLE_ID) as HTMLStyleElement | null;
	if (!style) {
		style = doc.createElement('style');
		style.id = STYLE_ID;
		doc.head.appendChild(style);
	}
	if (style.getAttribute('data-v') === STYLE_VERSION) return;
	style.setAttribute('data-v', STYLE_VERSION);
	style.textContent = CSS;
}

// ---- state ------------------------------------------------------------------------------------------------------------

let stateApp: number | null = null;
let state: Record<string, true> = {};

function loadState(appid: number) {
	if (stateApp === appid) return;
	stateApp = appid;
	state = pagePersists(appid) ? { ...getCollapsedSections(appid) } : {};
}

function saveState(appid: number) {
	if (pagePersists(appid)) setCollapsedSections(appid, state);
}

// ---- sections ---------------------------------------------------------------------------------------------------------

type Parts = { sec: HTMLElement; head: HTMLElement; body: HTMLElement };

function partsOf(sec: Element): Parts | null {
	let head: HTMLElement | null = null;
	let body: HTMLElement | null = null;
	for (const kid of Array.from(sec.children)) {
		if (kid.tagName === 'H2') head ??= kid as HTMLElement;
		else if (kid.classList.contains('AppDetailsSectionContainer')) body ??= kid as HTMLElement;
	}
	return head && body ? { sec: sec as HTMLElement, head, body } : null;
}

/** Stable key of a section: its title (without our NEW chip); news / updates share one. */
function keyOf(head: HTMLElement): string {
	const label = head.querySelector('.LabelText');
	const text = (label?.firstChild?.textContent ?? label?.textContent ?? head.textContent ?? '').toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
	return text === 'updates' ? 'news' : text;
}

const reduceMotion = (doc: Document) => !!doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function breathe(head: HTMLElement) {
	head.classList.remove('gpe-breathe');
	void head.offsetWidth;
	head.classList.add('gpe-breathe');
	setTimeout(() => head.classList.remove('gpe-breathe'), 700);
}

const running = new WeakMap<Element, Animation>();

/** Folds or unfolds one section. `animate` false = jump (page load / persisted state). */
function setFolded(p: Parts, folded: boolean, animate: boolean, delay = 0) {
	const { sec, head, body } = p;
	if (sec.hasAttribute(FOLDED) === folded && !running.has(body)) return;
	running.get(body)?.cancel();
	running.delete(body);
	const doc = sec.ownerDocument;
	if (!animate || reduceMotion(doc) || !body.getBoundingClientRect().height) {
		if (folded) sec.setAttribute(FOLDED, '1');
		else sec.removeAttribute(FOLDED);
		sec.removeAttribute(MOVING);
		return;
	}
	breathe(head);
	sec.setAttribute(MOVING, '1');
	const style = doc.defaultView!.getComputedStyle(body);
	const edge = { paddingTop: style.paddingTop, paddingBottom: style.paddingBottom, marginTop: style.marginTop, marginBottom: style.marginBottom };
	const closed = { height: '0px', paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: '0px', opacity: 0, transform: 'translateY(-8px)' };
	let from: Keyframe;
	let to: Keyframe;
	if (folded) {
		from = { height: `${body.offsetHeight}px`, ...edge, opacity: 1, transform: 'translateY(0)' };
		to = closed;
	} else {
		sec.removeAttribute(FOLDED); // show it again, then measure what it should grow to
		const h = body.offsetHeight;
		from = closed;
		to = { height: `${h}px`, ...edge, opacity: 1, transform: 'translateY(0)' };
	}
	const prevOverflow = body.style.overflow;
	const prevBox = body.style.boxSizing;
	body.style.overflow = 'hidden';
	body.style.boxSizing = 'border-box';
	const anim = body.animate([from, to], { duration: DURATION, delay, easing: EASE, fill: 'both' });
	running.set(body, anim);
	const done = () => {
		if (running.get(body) !== anim) return;
		running.delete(body);
		anim.cancel();
		body.style.overflow = prevOverflow;
		body.style.boxSizing = prevBox;
		if (folded) sec.setAttribute(FOLDED, '1');
		sec.removeAttribute(MOVING);
	};
	anim.onfinish = done;
	anim.oncancel = () => {
		body.style.overflow = prevOverflow;
		body.style.boxSizing = prevBox;
	};
}

function toggleSection(p: Parts, appid: number) {
	const key = keyOf(p.head);
	const folded = !p.sec.hasAttribute(FOLDED);
	if (folded) state[key] = true;
	else delete state[key];
	saveState(appid);
	setFolded(p, folded, true);
	syncAllButton(p.sec.ownerDocument);
}

function decorate(sec: Element, appid: number) {
	if (sec.hasAttribute(COLL) || sec.closest(SKIP) || sec.matches(SKIP)) return;
	const p = partsOf(sec);
	if (!p) return;
	sec.setAttribute(COLL, '1');
	const doc = sec.ownerDocument;
	const chev = doc.createElement('span');
	chev.className = 'gpe-chev';
	chev.setAttribute('role', 'button');
	chev.tabIndex = 0;
	chev.setAttribute('aria-label', 'Fold or unfold this section');
	chev.innerHTML = CHEVRON_SVG;
	(p.head.querySelector('.Label') ?? p.head).appendChild(chev);
	p.head.addEventListener('click', (e) => {
		const t = e.target as Element;
		// clicks on the header's own controls (gear, "All plugin settings", the ? tooltip, our NEW chip) are theirs
		if (t.closest('button, a, input, .gpe-gear, .gpe-btn, .MoreInfoIcon, .gpe-news-chip')) return;
		toggleSection(p, appid);
	});
	chev.addEventListener('keydown', (e) => {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			e.stopPropagation();
			toggleSection(p, appid);
		}
	});
	if (state[keyOf(p.head)]) setFolded(p, true, false);
	syncAllButton(doc);
}

function allParts(doc: Document): Parts[] {
	const out: Parts[] = [];
	doc.querySelectorAll(`[${COLL}]`).forEach((s) => {
		const p = partsOf(s);
		if (p) out.push(p);
	});
	return out;
}

/** Folds every section when any is open, else unfolds them all (one after another, a few ms apart). */
export function toggleAllSections() {
	const appid = getCurrentAppid();
	if (!appid) return;
	loadState(appid);
	const doc = getLibraryDocument();
	const parts = allParts(doc);
	const fold = parts.some((p) => !p.sec.hasAttribute(FOLDED));
	parts.forEach((p, i) => {
		const key = keyOf(p.head);
		if (fold) state[key] = true;
		else delete state[key];
		setFolded(p, fold, true, i * 35);
	});
	saveState(appid);
	syncAllButton(doc, fold);
}

function syncAllButton(doc: Document, forceFolded?: boolean) {
	const btn = doc.querySelector(`[${COLLAPSE_ALL_MARKER}]`);
	if (!btn) return;
	const parts = allParts(doc);
	const folded = forceFolded ?? (parts.length > 0 && parts.every((p) => p.sec.hasAttribute(FOLDED)));
	btn.classList.toggle('gpe-all-folded', folded);
	const label = folded ? 'Unfold all widgets' : 'Fold all widgets';
	btn.setAttribute('aria-label', label);
	(btn as HTMLElement).title = label;
}

// ---- toolbar button -----------------------------------------------------------------------------------------------------

const ALL_SVG =
	'<svg version="1.1" xmlns="http://www.w3.org/2000/svg" class="SVGIcon_Button" x="0px" y="0px" width="256px" height="256px" viewBox="0 0 256 256" style="fill:none;stroke:currentColor;stroke-width:24;stroke-linecap:round;stroke-linejoin:round">' +
	'<path d="M66 52l62 44 62-44"/><path d="M66 204l62-44 62 44"/></svg>';

function mountAllButton(doc: Document, appid: number) {
	Millennium.findElement(doc, '.AppButtonsContainer', 5000)
		.then((nodes) => {
			if (getCurrentAppid() !== appid) return;
			nodes.forEach((container) => {
				if (container.querySelector(`[${COLLAPSE_ALL_MARKER}]`)) return;
				const reference = container.querySelector('.MenuButton');
				const button = doc.createElement('div');
				button.setAttribute(COLLAPSE_ALL_MARKER, 'true');
				// borrow the classes of a neighbouring native button so it looks (and hovers) like one
				button.className = (reference?.className ?? 'MenuButton').replace(/\bMenuActive\b/, '').trim();
				button.tabIndex = 0;
				button.setAttribute('role', 'button');
				button.innerHTML = reference?.querySelector('.DotDotDot') ? `<div class="${reference.querySelector('.DotDotDot')!.className}">${ALL_SVG}</div>` : ALL_SVG;
				button.addEventListener('click', toggleAllSections);
				button.addEventListener('keydown', (e) => {
					if (e.key === 'Enter' || e.key === ' ') {
						e.preventDefault();
						toggleAllSections();
					}
				});
				container.insertBefore(button, container.querySelector('.FavoriteButton'));
				syncAllButton(doc);
			});
		})
		.catch(() => undefined);
}

// ---- wiring -------------------------------------------------------------------------------------------------------------

let observer: MutationObserver | undefined;
let observedRoot: Element | undefined;

function scan(root: Element, appid: number) {
	if (getCurrentAppid() !== appid) return;
	root.querySelectorAll(SECTION).forEach((s) => decorate(s, appid));
}

function watchColumns(doc: Document, appid: number) {
	Millennium.findElement(doc, '.ColumnContainer', 5000)
		.then((nodes) => {
			if (getCurrentAppid() !== appid) return;
			const root = nodes[0];
			if (!root) return;
			scan(root, appid);
			if (observedRoot === root) return;
			observer?.disconnect();
			observedRoot = root;
			const View = (doc.defaultView as any).MutationObserver as typeof MutationObserver;
			let queued = false;
			observer = new View(() => {
				if (queued) return;
				queued = true;
				setTimeout(() => {
					queued = false;
					const current = getCurrentAppid();
					if (current && root.isConnected) scan(root, current);
				}, 60);
			});
			observer.observe(root, { childList: true, subtree: true });
		})
		.catch(() => undefined);
}

export function startWidgetCollapse() {
	onNavigate((appid) => {
		if (appid !== stateApp) {
			stateApp = null; // a different page: reload (or reset) the folded set
			observer?.disconnect();
			observer = undefined;
			observedRoot = undefined;
		}
	});
	onAppPage((appid) => {
		const doc = getLibraryDocument();
		ensureStyle(doc);
		loadState(appid);
		watchColumns(doc, appid);
		mountAllButton(doc, appid);
	});
}
