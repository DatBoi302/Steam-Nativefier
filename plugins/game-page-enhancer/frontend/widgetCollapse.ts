import { Millennium } from 'millennium';
import { getLibraryDocument } from './dom';
import { getCurrentAppid, onAppPage, onNavigate } from './pageWatcher';
import { CHEVRON_CSS, chevronHTML } from './chevronMorph';
import { getCollapsedSections, getFoldStyle, pagePersists, setCollapsedSections } from './prefs';

/**
 * Collapsible widgets: every titled section on a game page (native ones and ours) folds down to its header.
 *
 * The header gets a chevron that only shows on hover or while a section is moving; clicking the header (or the chevron)
 * folds the section: the body slides shut and open again (height + padding + opacity through the Web Animations API), the
 * chevron morphs (its two bars swing through a flat line, see chevronMorph.ts), the title dims / widens while folded and an
 * accent line sweeps under it. The folded state is a data attribute on the
 * section -- React rewrites `class` and `style` of native nodes but leaves unknown attributes alone.
 *
 * Which sections are folded is remembered per game when the page persists (global default + per-game override in
 * prefs.ts), otherwise only for the current visit. A toolbar button next to the game's info button folds / unfolds all.
 */

const COLL = 'data-gpe-coll'; // decorated section
const FOLDED = 'data-gpe-collapsed'; // folded section
const MOVING = 'data-gpe-moving'; // while the animation runs
const STYLE_ID = 'gpe-collapse-styles';
const STYLE_VERSION = '7';
const SECTION = '.AppDetailsSection';
const SKIP = '.Rollup, .gpe-settings-section'; // carousels with their own close button; our own settings panel (it opens and closes by itself)
export const COLLAPSE_ALL_MARKER = 'data-gpe-collapse-all';
const ALL_FOLDED = 'data-gpe-all-folded';

const DURATION = 440;
const EASE = 'cubic-bezier(.45,.05,.2,1)';

const CSS = `${CHEVRON_CSS}
[${COLL}] > h2 { cursor: pointer; user-select: none; -webkit-user-select: none; position: relative; }
[${COLL}] > h2 .gpe-chev { display: inline-flex; align-items: center; justify-content: center; width: 12px; height: 12px; margin-inline-start: 8px; vertical-align: 0; position: relative; top: -1px;
	opacity: 0; transform: translateX(-4px); transition: opacity .2s ease, transform .4s cubic-bezier(.3,.9,.3,1); color: inherit; flex: none; pointer-events: auto; }
[${COLL}] > h2 .gpe-chev .gpe-cv { width: 12px; height: 12px; --l: 3.7px; --t: 1.5px; --vy: 1.2px; }
[${COLL}] > h2:hover .gpe-chev, [${COLL}] > h2:focus-within .gpe-chev, [${COLL}][${MOVING}] > h2 .gpe-chev { opacity: .8; transform: none; }
[${COLL}] > h2 .gpe-chev:hover { opacity: 1; }
[${FOLDED}] > h2 .gpe-chev .gpe-cv { --a: -42deg; --vy: -1.2px; }
[${COLL}] > h2 .gpe-chev:focus-visible { outline: 1px solid currentColor; outline-offset: 2px; border-radius: 3px; }
[${FOLDED}] > .AppDetailsSectionContainer { display: none !important; }
[${COLL}] > h2 .LabelText { transition: opacity .35s ease, letter-spacing .5s cubic-bezier(.3,.8,.3,1); }
[${FOLDED}] > h2 .LabelText { opacity: .68; letter-spacing: .04em; }
[${FOLDED}] > h2:hover .LabelText { opacity: 1; }
[${COLL}] > h2::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 2px; border-radius: 1px; pointer-events: none; opacity: 0; transform: scaleX(0); transform-origin: left center;
	background: linear-gradient(90deg, var(--gpe-accent, currentColor), transparent 80%); transition: transform .5s cubic-bezier(.3,.8,.3,1), opacity .3s ease; }
[${COLL}] > h2:hover::after { opacity: .75; transform: scaleX(1); }
[${COLL}][${MOVING}] > h2::after { animation: gpeSweep .8s cubic-bezier(.3,.7,.2,1) both; }
@keyframes gpeSweep { 0% { transform: scaleX(0); opacity: .95; } 55% { transform: scaleX(1); opacity: .95; } 100% { transform: scaleX(1); opacity: 0; } }
@property --gpe-g { syntax: '<length>'; inherits: false; initial-value: 0px; }
[${FOLDED}] { margin-bottom: var(--gpe-gap, 10px) !important; }
[${COLL}][${MOVING}] { margin-bottom: var(--gpe-g) !important; }
[${COLLAPSE_ALL_MARKER}] .gpe-fa { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; color: rgba(255,255,255,.55); transition: color .15s ease, transform .2s ease; }
[${COLLAPSE_ALL_MARKER}] .gpe-fa .gpe-cv { width: 14px; height: 7px; --l: 4.4px; --t: 1.7px; --vy: 1.5px; }
[${COLLAPSE_ALL_MARKER}] .gpe-fa .gpe-cv.b { --a: -42deg; --vy: -1.5px; }
[${COLLAPSE_ALL_MARKER}][${ALL_FOLDED}] .gpe-fa .gpe-cv.a { --a: -42deg; --vy: -1.5px; }
[${COLLAPSE_ALL_MARKER}][${ALL_FOLDED}] .gpe-fa .gpe-cv.b { --a: 42deg; --vy: 1.5px; }
[${COLLAPSE_ALL_MARKER}]:hover .gpe-fa, [${COLLAPSE_ALL_MARKER}]:focus-visible .gpe-fa { color: var(--gpe-accent, #fff); }
[${COLLAPSE_ALL_MARKER}]:active .gpe-fa { transform: scale(.86); }
@media (prefers-reduced-motion: reduce) { [${COLL}] > h2 .gpe-chev, [${COLL}] > h2 .LabelText { transition: none; } [${COLL}][${MOVING}] > h2::after { animation: none; } [${COLL}] > h2::after { transition: none; } }
`;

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

const running = new WeakMap<Element, Animation>();

/** The page's scrolling container around an element. */
function scrollerOf(el: Element): HTMLElement | null {
	const view = el.ownerDocument.defaultView;
	let e: Element | null = el.parentElement;
	while (e && view) {
		if (/(auto|scroll)/.test(view.getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 5) return e as HTMLElement;
		e = e.parentElement;
	}
	return null;
}

/** Folds or unfolds one section. `animate` false = jump (page load / persisted state). */
function setFolded(p: Parts, folded: boolean, animate: boolean, delay = 0) {
	const { sec, body } = p;
	if (sec.hasAttribute(FOLDED) === folded && !running.has(body)) return;
	running.get(body)?.cancel();
	running.delete(body);
	const doc = sec.ownerDocument;
	const jump = () => {
		if (folded) sec.setAttribute(FOLDED, '1');
		else sec.removeAttribute(FOLDED);
		sec.removeAttribute(MOVING);
	};
	// unfolding: the body is `display:none` while folded, so show it first and only then measure what it should grow to
	if (!folded) sec.removeAttribute(FOLDED);
	const full = body.offsetHeight;
	const fx = getFoldStyle();
	if (!animate || fx === 'instant' || reduceMotion(doc) || !full) return jump();
	sec.setAttribute(MOVING, '1');
	const style = doc.defaultView!.getComputedStyle(body);
	const edge = { paddingTop: style.paddingTop, paddingBottom: style.paddingBottom, marginTop: style.marginTop, marginBottom: style.marginBottom };
	// Height and spacing only by default: opacity / transform / will-change turn the body into its own GPU layer, and a layer under Steam's
	// backdrop blur (or a 10 000 px tall Community Content body) can paint black. The fade is opt-in (settings: Widget Fold Animation).
	const fade = fx === 'fade' && full < 1500;
	// A very tall body (Community Content loads more as it is shown and reaches 13 000 - 33 000 px) is the black-flash case: every frame of a
	// height animation re-lays-out and re-rasters a layer far taller than the GPU can keep as tiles, and stale / black tiles show. Only the
	// first screenful is ever visible, so the animation runs between 0 and a capped height and the body snaps to its real size afterwards.
	const view = doc.defaultView!;
	const cap = Math.round(Math.min(1400, view.innerHeight * 1.3));
	const shown = full > cap * 1.5 ? cap : full;
	if (shown !== full && folded) {
		// folding from deep inside a tall widget: bring its header into view first, or the page would jump under the user
		const scroller = scrollerOf(sec);
		if (scroller && p.head.getBoundingClientRect().top < scroller.getBoundingClientRect().top) scroller.scrollTop += p.head.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 8;
	}
	const open: Keyframe = { height: `${shown}px`, ...edge, ...(fade ? { opacity: 1 } : {}) };
	const closed: Keyframe = { height: '0px', paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: '0px', ...(fade ? { opacity: 0 } : {}) };
	const prevOverflow = body.style.overflow;
	const prevBox = body.style.boxSizing;
	body.style.overflow = 'hidden';
	body.style.boxSizing = 'border-box';
	// the space the open body leaves below itself is kept between folded sections: it moves from the body to the section as one folds, so the gap never jumps (a registered custom property carries it: themes pin margins with !important, which an animation cannot beat)
	const gap = (parseFloat(edge.paddingBottom) || 0) + (parseFloat(edge.marginBottom) || 0);
	const gapPx = `${gap || 10}px`;
	sec.style.setProperty('--gpe-gap', gapPx);
	const timing = { duration: DURATION, delay, easing: EASE, fill: 'both' as FillMode };
	const gapAnim = sec.animate(folded ? [{ '--gpe-g': '0px' }, { '--gpe-g': gapPx }] : [{ '--gpe-g': gapPx }, { '--gpe-g': '0px' }], timing);
	const anim = body.animate(folded ? [open, closed] : [closed, open], timing);
	running.set(body, anim);
	const restore = () => {
		body.style.overflow = prevOverflow;
		body.style.boxSizing = prevBox;
		gapAnim.cancel();
	};
	anim.onfinish = () => {
		if (running.get(body) !== anim) return;
		running.delete(body);
		anim.cancel();
		restore();
		if (folded) sec.setAttribute(FOLDED, '1');
		sec.removeAttribute(MOVING);
	};
	anim.oncancel = restore;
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
	chev.title = 'Fold or unfold this section';
	chev.innerHTML = chevronHTML();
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
	const buttons = doc.querySelectorAll(`[${COLLAPSE_ALL_MARKER}]`); // the play bar exists twice (the sticky copy too)
	if (!buttons.length) return;
	const parts = allParts(doc);
	const folded = forceFolded ?? (parts.length > 0 && parts.every((p) => p.sec.hasAttribute(FOLDED)));
	const label = folded ? 'Unfold all widgets' : 'Fold all widgets';
	buttons.forEach((btn) => {
		if (folded) btn.setAttribute(ALL_FOLDED, '1');
		else btn.removeAttribute(ALL_FOLDED);
		btn.setAttribute('aria-label', label);
		(btn as HTMLElement).title = label;
	});
}

// ---- toolbar button -----------------------------------------------------------------------------------------------------

/** Two chevrons: pointing at each other while something is open (click folds everything), pointing apart once all are folded. */
const ALL_ICON = `<div class="gpe-fa">${chevronHTML('a')}${chevronHTML('b')}</div>`;

function mountAllButton(doc: Document, appid: number) {
	Millennium.findElement(doc, '.AppButtonsContainer', 5000)
		.then((nodes) => {
			if (getCurrentAppid() !== appid) return;
			nodes.forEach((container) => {
				if (container.querySelector(`[${COLLAPSE_ALL_MARKER}]`)) return;
				const reference = container.querySelector('.MenuButton');
				const button = doc.createElement('div');
				button.setAttribute(COLLAPSE_ALL_MARKER, 'true');
				// borrow the classes of a neighbouring native button so it sizes (and gets the hover background) like one
				button.className = (reference?.className ?? 'MenuButton').replace(/MenuActive/, '').trim();
				button.tabIndex = 0;
				button.setAttribute('role', 'button');
				button.innerHTML = ALL_ICON;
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
