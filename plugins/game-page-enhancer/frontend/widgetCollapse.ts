import { setPageSettingsOpen } from './pageSettingsStore';
import { Millennium } from 'millennium';
import { getLibraryDocument } from './dom';
import { restOf, timed } from './pageCost';
import { getCurrentAppid, onAppPage, onNavigate } from './pageWatcher';
import { CHEVRON_CSS, chevronHTML } from './chevronMorph';
import { isShortcutApp } from './matchStore';
import { getCollapsedSections, getFoldStyle, inScope, pagePersists, setCollapsedSections } from './prefs';
import { isLabel } from './steamText';
import { breaks } from './diag/breaks';
import { hasSteamClass, steamClass, steamSel, steamSelectorEpoch, stripSteamClasses } from './steamSelectors';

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
const TARGET = 'data-gpe-fold'; // where the section is GOING (set the moment it is clicked); FOLDED is only set once it has fully closed
/** Cuts off below only: a theme can place the bar above its box (Zehn), where `overflow: hidden` would take it away with the rest. */
const KEEP_CLIP = 'inset(-60px -20px 0 -20px)';
const BAR = 'data-gpe-foldbar'; // Featured: the coloured bar that is its title
const STYLE_ID = 'gpe-collapse-styles';
const STYLE_VERSION = '13';
const sectionSel = () => steamSel('section', 'AppDetailsSection');
const SKIP = '.Rollup, .gpe-settings-section'; // carousels with their own close button; our own settings panel (it opens and closes by itself)
export const COLLAPSE_ALL_MARKER = 'data-gpe-collapse-all';
const ALL_FOLDED = 'data-gpe-all-folded';

export const DURATION = 440;
/** Taller than this (px) and a section is not animated, see setFolded. */
const TALL_BODY = 4000;
export const EASE = 'cubic-bezier(.45,.05,.2,1)';

function buildCss(): string {
	const container = steamSel('section', 'AppDetailsSectionContainer');
	const labelText = steamSel('header', 'LabelText');
	const headerStyles = steamSel('comm', 'HeaderStyles');
	return `${CHEVRON_CSS}
[${COLL}] > h2 { cursor: pointer; user-select: none; -webkit-user-select: none; position: relative; }
[${COLL}] > h2 .gpe-chev { display: inline-flex; align-items: center; justify-content: center; width: 12px; height: 12px; margin-inline-start: 8px; vertical-align: 0; position: relative; top: -1px;
	opacity: 0; transform: translateX(-4px); transition: opacity .2s ease, transform .4s cubic-bezier(.3,.9,.3,1); color: inherit; flex: none; pointer-events: auto; }
[${COLL}] > h2 .gpe-chev .gpe-cv { width: 12px; height: 12px; --l: 3.7px; --t: 1.5px; --a: -42deg; --vy: -1.2px; }
[${COLL}] > h2:hover .gpe-chev, [${COLL}] > h2:focus-within .gpe-chev, [${COLL}][${MOVING}] > h2 .gpe-chev { opacity: .8; transform: none; }
[${COLL}] > h2 .gpe-chev:hover { opacity: 1; }
/* the chevron points where the section will go: up while it is open (it closes upward), down while it is closed (it opens downward); it flips at the click, not when the motion ends */
[${COLL}][${TARGET}] > h2 .gpe-chev .gpe-cv { --a: 42deg; --vy: 1.2px; }
[${COLL}][${MOVING}] > h2 .gpe-chev { color: var(--gpe-accent, inherit); animation: gpeChevPop .7s cubic-bezier(.3,.9,.3,1) both; }
@keyframes gpeChevPop { 0% { transform: scale(1); } 30% { transform: scale(1.45); } 100% { transform: scale(1); } }
[${COLL}] > h2 .gpe-chev:focus-visible { outline: 1px solid currentColor; outline-offset: 2px; border-radius: 4px; }
[${FOLDED}] > ${container} { display: none !important; }
/* Featured: the bar is part of the box, which closes down to it. Its own colours stay; the arrow stands beside the word */
[${FOLDED}][data-gpe-keep] > ${container} { display: block !important; height: var(--gpe-keep) !important; min-height: 0 !important; clip-path: ${KEEP_CLIP}; }
/* where a theme makes the bar a small tag in the corner (Material), no slice of the picture is left beside it */
[${FOLDED}][data-gpe-keep] [${BAR}] ~ * { visibility: hidden; }
[data-gpe-keep] { position: relative; z-index: 1; } /* Zehn: the column above lies over the bar, and the bar itself lets clicks through (decorate) */
[${BAR}] { cursor: pointer; user-select: none; -webkit-user-select: none; align-items: center; }
[${BAR}] .gpe-chev { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 12px; height: 12px; margin-inline-start: 8px; opacity: 0; transform: translateX(-4px); transition: opacity .2s ease, transform .4s cubic-bezier(.3,.9,.3,1); color: inherit; }
[${BAR}] .gpe-chev .gpe-cv { width: 12px; height: 12px; --l: 3.7px; --t: 1.5px; --a: -42deg; --vy: -1.2px; }
[${BAR}]:hover .gpe-chev, [${BAR}]:focus-within .gpe-chev, [${MOVING}] [${BAR}] .gpe-chev { opacity: .9; transform: none; }
[${TARGET}] [${BAR}] .gpe-chev .gpe-cv { --a: 42deg; --vy: 1.2px; }
[${COLL}] > h2 ${labelText} { transition: opacity .35s ease, letter-spacing .5s cubic-bezier(.3,.8,.3,1); }
[${FOLDED}] > h2 ${labelText} { opacity: .68; letter-spacing: .04em; }
[${FOLDED}] > h2:hover ${labelText} { opacity: 1; }
/* the native Community Content header paints its own accent line along its TOP edge (a 2px gradient): it showed as a stray bar between News and Community Content, so only our title line (under the title) remains */
[${COLL}] > h2${headerStyles} { background-image: none !important; }
/* title line: a small accent nub grows on hover; the full line draws under the title once the section has fully closed, and is gone the moment it opens again */
[${COLL}] > h2::before { content: ''; position: absolute; left: 0; bottom: 0; width: 0; height: 2px; border-radius: 1px; pointer-events: none; opacity: 0; background: var(--gpe-accent, currentColor);
	transition: width .32s cubic-bezier(.3,.9,.3,1), opacity .2s ease; }
[${COLL}]:not([${FOLDED}]) > h2:hover::before { width: 16px; opacity: .9; }
[${COLL}] > h2::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 2px; border-radius: 1px; pointer-events: none; opacity: 0; transform: scaleX(0); transform-origin: left center;
	background: linear-gradient(90deg, var(--gpe-accent, currentColor), transparent 85%); transition: transform .26s cubic-bezier(.5,0,.8,.4), opacity .2s ease; }
[${FOLDED}] > h2::after { opacity: .8; transform: scaleX(1); transition: transform .55s cubic-bezier(.3,.8,.3,1), opacity .3s ease; }
[${FOLDED}] > h2:hover::after { opacity: 1; }
@property --gpe-g { syntax: '<length>'; inherits: false; initial-value: 0px; }
[${FOLDED}] { margin-bottom: var(--gpe-gap, 10px) !important; }
[${COLL}][${MOVING}] { margin-bottom: var(--gpe-g) !important; }
[${COLLAPSE_ALL_MARKER}] .gpe-fa { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0; color: var(--gpe-btn-ink, rgba(255,255,255,.55)); transition: color .15s ease, transform .2s ease; }
/* one exact shape per arrow: turned bars are drawn on whole pixels, so an arrow stood crooked until it moved */
[${COLLAPSE_ALL_MARKER}] .gpe-fa .gpe-cv { width: 20px; height: 10px; background: currentColor; clip-path: path('M6.21 1.74 L10.00 5.15 L13.79 1.74 C14.78 0.85 16.12 2.34 15.13 3.23 L10.00 7.85 L4.87 3.23 C3.88 2.34 5.22 0.85 6.21 1.74 Z'); transition: clip-path .64s cubic-bezier(.58,0,.22,1.14); }
[${COLLAPSE_ALL_MARKER}] .gpe-fa .gpe-cv > i { display: none; }
/* open: the two chevrons point at each other (everything folds in); all folded: they point apart (everything opens out) */
[${COLLAPSE_ALL_MARKER}] .gpe-fa .gpe-cv.b, [${COLLAPSE_ALL_MARKER}][${ALL_FOLDED}] .gpe-fa .gpe-cv.a { clip-path: path('M6.21 8.26 L10.00 4.85 L13.79 8.26 C14.78 9.15 16.12 7.66 15.13 6.77 L10.00 2.15 L4.87 6.77 C3.88 7.66 5.22 9.15 6.21 8.26 Z'); }
[${COLLAPSE_ALL_MARKER}][${ALL_FOLDED}] .gpe-fa .gpe-cv.b { clip-path: path('M6.21 1.74 L10.00 5.15 L13.79 1.74 C14.78 0.85 16.12 2.34 15.13 3.23 L10.00 7.85 L4.87 3.23 C3.88 2.34 5.22 0.85 6.21 1.74 Z'); }
[${COLLAPSE_ALL_MARKER}]:hover .gpe-fa, [${COLLAPSE_ALL_MARKER}]:focus-visible .gpe-fa { color: var(--gpe-accent, #fff); }
/* hover: the chevrons squeeze together and spring apart, over and over (open) / drift apart and settle back (all folded) */
[${COLLAPSE_ALL_MARKER}]:hover .gpe-fa .gpe-cv.a { animation: gpeFaA 1.1s cubic-bezier(.45,0,.3,1) infinite; }
[${COLLAPSE_ALL_MARKER}]:hover .gpe-fa .gpe-cv.b { animation: gpeFaB 1.1s cubic-bezier(.45,0,.3,1) infinite; }
[${COLLAPSE_ALL_MARKER}][${ALL_FOLDED}]:hover .gpe-fa .gpe-cv.a { animation-name: gpeFaB; }
[${COLLAPSE_ALL_MARKER}][${ALL_FOLDED}]:hover .gpe-fa .gpe-cv.b { animation-name: gpeFaA; }
@keyframes gpeFaA { 0%, 100% { transform: translateY(0) scaleX(1); } 45% { transform: translateY(3.4px) scaleX(.82); } 70% { transform: translateY(-.6px) scaleX(1.06); } }
@keyframes gpeFaB { 0%, 100% { transform: translateY(0) scaleX(1); } 45% { transform: translateY(-3.4px) scaleX(.82); } 70% { transform: translateY(.6px) scaleX(1.06); } }
[${COLLAPSE_ALL_MARKER}]:active .gpe-fa { transform: scale(.86); }
@media (prefers-reduced-motion: reduce) { [${COLL}] > h2 .gpe-chev, [${COLL}] > h2 ${labelText} { transition: none; animation: none !important; } [${COLL}] > h2::after, [${COLL}] > h2::before { transition: none; } [${COLLAPSE_ALL_MARKER}] .gpe-fa .gpe-cv { animation: none !important; transition: none; } }
`;
}

function ensureStyle(doc: Document) {
	let style = doc.getElementById(STYLE_ID) as HTMLStyleElement | null;
	if (!style) {
		style = doc.createElement('style');
		style.id = STYLE_ID;
		doc.head.appendChild(style);
	}
	const css = buildCss();
	const ver = `${STYLE_VERSION}:${steamSelectorEpoch()}`;
	if (style.getAttribute('data-v') === ver) return;
	style.setAttribute('data-v', ver);
	style.textContent = css;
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

/** `keep`: the title stands inside the box (Featured), so this much of the box stays when it is folded. */
type Parts = { sec: HTMLElement; head: HTMLElement; body: HTMLElement; keep?: boolean };

/** Steam's Featured has no heading: its title is the coloured bar on top of the card. */
function featuredBar(body: HTMLElement): HTMLElement | null {
	const had = body.querySelector<HTMLElement>(`[${BAR}]`);
	if (had) return had;
	for (const e of body.querySelectorAll<HTMLElement>('div')) if (!e.children.length && e.nextElementSibling && isLabel(e, 'featured')) return e;
	return null;
}
const barHeight = (p: Parts): number => Math.max(0, Math.ceil(p.head.getBoundingClientRect().bottom - p.body.getBoundingClientRect().top));

function partsOf(sec: Element): Parts | null {
	let head: HTMLElement | null = null;
	let body: HTMLElement | null = null;
	for (const kid of Array.from(sec.children)) {
		if (kid.tagName === 'H2') head ??= kid as HTMLElement;
		else if (hasSteamClass(kid, 'section', 'AppDetailsSectionContainer')) body ??= kid as HTMLElement;
	}
	if (!head && body && !breaks.featfold) {
		const bar = featuredBar(body);
		if (bar) return { sec: sec as HTMLElement, head: bar, body, keep: true };
	}
	return head && body ? { sec: sec as HTMLElement, head, body } : null;
}

/** Stable key of a section: its title (without our NEW chip); news / updates share one. */
function keyOf(head: HTMLElement): string {
	const label = head.querySelector(steamSel('header', 'LabelText'));
	const text = (label?.firstChild?.textContent ?? label?.textContent ?? head.textContent ?? '').toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
	return text === 'updates' ? 'news' : text;
}

const reduceMotion = (doc: Document) => !!doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const running = new WeakMap<Element, Animation>();
/** The body's own inline overflow / box-sizing before the first fold animation touched it (an animation cancelled by a second click restores late, so its values must not be re-read). */
const original = new WeakMap<Element, { overflow: string; box: string }>();

/**
 * Smooths the reflow a fold causes in the OTHER sections. A fold moves sections between the float columns; Steam's Community Content
 * widget then re-lays its masonry out for the new width ~0.5 s later, after our animation has ended, so its height (and the page's
 * scrollbar) used to snap. For a short window after a fold, any other section whose body changes height is eased from its old height to
 * the new one. ResizeObserver runs after layout and before paint, so the jump is never painted.
 */
const REFLOW_MS = 1600;
/** Height only on the section (no layer hints), so taller sections than TALL_BODY are safe here; past this it just jumps. */
const REFLOW_TALL = 9000;
const reflowAnim = new WeakMap<Element, Animation>();
let reflow: { ro: ResizeObserver; until: number; timer: number } | null = null;
function smoothReflow(doc: Document) {
	const win = doc.defaultView;
	if (!win || typeof (win as any).ResizeObserver !== 'function') return;
	const until = performance.now() + DURATION + REFLOW_MS;
	if (reflow) {
		reflow.until = until;
		return;
	}
	const last = new WeakMap<Element, number>();
	const ro: ResizeObserver = new (win as any).ResizeObserver((entries: ResizeObserverEntry[]) => {
		for (const e of entries) {
			const body = e.target as HTMLElement;
			const sec = body.parentElement;
			// our own easing squeezes the body too (it follows the section's height): those changes are not a reflow
			if (!sec || reflowAnim.has(sec)) continue;
			ease(sec, body);
		}
	});
	/** The observer runs after layout: the section already HAS its new height, so the old one is worked out from the body's old height. */
	const ease = (sec: HTMLElement, body: HTMLElement) => {
		const h = body.offsetHeight;
		const prev = last.get(body);
		last.set(body, h);
		if (prev === undefined || Math.abs(h - prev) < 24 || sec.hasAttribute(MOVING) || sec.hasAttribute(FOLDED) || Math.max(h, prev) > REFLOW_TALL) return;
		const to = sec.offsetHeight;
		const from = to - (h - prev);
		const a = sec.animate([{ height: `${from}px`, overflow: 'hidden' }, { height: `${to}px`, overflow: 'hidden' }], { duration: 360, easing: EASE });
		reflowAnim.set(sec, a);
		const done = () => {
			if (reflowAnim.get(sec) !== a) return;
			reflowAnim.delete(sec);
			ease(sec, body); // it changed again while easing: ease the rest
		};
		a.onfinish = done;
		a.oncancel = done;
	};
	for (const sec of doc.querySelectorAll(`[${COLL}]`)) {
		const p = partsOf(sec);
		if (p) ro.observe(p.body);
	}
	const stop = () => {
		if (!reflow) return;
		if (performance.now() < reflow.until) {
			reflow.timer = win.setTimeout(stop, reflow.until - performance.now());
			return;
		}
		reflow.ro.disconnect();
		reflow = null;
	};
	reflow = { ro, until, timer: win.setTimeout(stop, until - performance.now()) };
}

/** Folds or unfolds one section. `animate` false = jump (page load / persisted state). */
function setFolded(p: Parts, folded: boolean, animate: boolean, delay = 0) {
	const { sec, body } = p;
	// the chevron (and anything else that shows where the section is heading) follows the click at once, in both directions
	if (folded) sec.setAttribute(TARGET, '1');
	else sec.removeAttribute(TARGET);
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
	const keep = p.keep ? barHeight(p) : 0;
	if (p.keep) sec.style.setProperty('--gpe-keep', `${keep}px`);
	const fx = getFoldStyle();
	// A very tall body (the native Community Content widget) is never animated: stretching a layer that tall is what painted black / left
	// holes in the page, and the capped-height workaround still had to snap to the real size at the end. It jumps, like before the animation existed,
	// (no layer hints either: promoting anything over Steam's backdrop blur is what painted black in the first place).
	if (!animate || fx === 'instant' || reduceMotion(doc) || !full || full > TALL_BODY) return jump();
	smoothReflow(doc);
	sec.setAttribute(MOVING, '1');
	const style = doc.defaultView!.getComputedStyle(body);
	const edge = { paddingTop: style.paddingTop, paddingBottom: style.paddingBottom, marginTop: style.marginTop, marginBottom: style.marginBottom };
	// Height and spacing only by default: opacity / transform / will-change turn the body into its own GPU layer, and a layer under Steam's
	// backdrop blur (or a 10 000 px tall Community Content body) can paint black. The fade is opt-in (settings: Widget Fold Animation).
	const fade = fx === 'fade' && full < 1500;
	const open: Keyframe = { height: `${full}px`, ...edge, ...(fade ? { opacity: 1 } : {}) };
	const closed: Keyframe = p.keep ? { height: `${keep}px`, ...edge } : { height: '0px', paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: '0px', ...(fade ? { opacity: 0 } : {}) };
	if (!original.has(body)) original.set(body, { overflow: body.style.overflow, box: body.style.boxSizing });
	const prev = original.get(body)!;
	if (p.keep) body.style.clipPath = KEEP_CLIP;
	else body.style.overflow = 'hidden';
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
		body.style.overflow = prev.overflow;
		body.style.clipPath = '';
		body.style.boxSizing = prev.box;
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
	if (sec.closest(SKIP)) return;
	const done = sec.hasAttribute(COLL);
	if (done && !sec.hasAttribute('data-gpe-keep')) return;
	const p = partsOf(sec);
	if (!p || (done && p.head.hasAttribute(BAR))) return; // Steam draws Featured's card anew when it comes back into view
	sec.setAttribute(COLL, '1');
	if (p.keep) {
		sec.setAttribute('data-gpe-keep', '1');
		p.head.setAttribute(BAR, '1');
		p.head.style.setProperty('pointer-events', 'auto', 'important'); // Zehn's own `none` is stronger than a rule of ours
	}
	const doc = sec.ownerDocument;
	const chev = doc.createElement('span');
	chev.className = 'gpe-chev';
	chev.setAttribute('role', 'button');
	chev.tabIndex = 0;
	chev.setAttribute('aria-label', 'Fold or unfold this section');
	chev.innerHTML = chevronHTML();
	(p.head.querySelector(steamSel('header', 'Label')) ?? p.head).appendChild(chev);
	p.head.addEventListener('click', (e) => {
		const t = e.target as Element;
		// clicks on the header's own controls (gear, "All plugin settings", the ? tooltip, our NEW chip) are theirs
		if (t.closest(`button, a, input, .gpe-gear, .gpe-btn, ${steamSel('moreInfo', 'MoreInfoIcon')}, .gpe-news-chip`)) return;
		if (!inScope('fold', isShortcutApp(appid), appid)) return; // the scope was changed after this page was decorated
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

/** Takes everything this module put on the page away again (the page is outside the Foldable Widgets scope, or the scope was just changed). */
function teardownFold(doc: Document) {
	doc.querySelectorAll(`[${COLLAPSE_ALL_MARKER}]`).forEach((b) => b.remove());
	doc.querySelectorAll(`[${COLL}]`).forEach((sec) => {
		const p = partsOf(sec);
		if (p) {
			running.get(p.body)?.cancel();
			running.delete(p.body);
			p.body.style.overflow = '';
			p.body.style.boxSizing = '';
		}
		sec.querySelectorAll('.gpe-chev').forEach((c) => c.remove());
		const bar = sec.querySelector<HTMLElement>(`[${BAR}]`);
		bar?.style.removeProperty('pointer-events');
		bar?.removeAttribute(BAR);
		[COLL, FOLDED, MOVING, TARGET, 'data-gpe-keep'].forEach((a) => sec.removeAttribute(a));
	});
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
	if (fold) setPageSettingsOpen(false); // the page-settings panel folds with the rest
	syncAllButton(doc, fold);
}

/** Debug hook (agents, over CDP): the fold state of each section on the open page, and fold/unfold one by a header text match. */
(globalThis as any).__gpeFold = {
	list: () => allParts(getLibraryDocument()).map((p) => ({ key: keyOf(p.head), folded: p.sec.hasAttribute(FOLDED) })),
	set: (match: string, folded: boolean) => {
		const appid = getCurrentAppid();
		const p = allParts(getLibraryDocument()).find((x) => keyOf(x.head).toLowerCase().includes(match.toLowerCase()));
		if (!p || !appid || p.sec.hasAttribute(FOLDED) === folded) return !!p;
		toggleSection(p, appid);
		return true;
	},
	all: toggleAllSections,
};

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
	Millennium.findElement(doc, steamSel('playbar', 'AppButtonsContainer'), 5000)
		.then((nodes) => {
			if (getCurrentAppid() !== appid) return;
			const menuSel = steamSel('playbar', 'MenuButton');
			const favSel = steamSel('playbar', 'FavoriteButton');
			const favedSel = steamSel('playbar', 'Favorited');
			nodes.forEach((container) => {
				if (container.querySelector(`[${COLLAPSE_ALL_MARKER}]`)) return;
				const reference = container.querySelector(`${menuSel}:not(${favSel}):not(${favedSel})`) ?? container.querySelector(menuSel);
				const button = doc.createElement('div');
				button.setAttribute(COLLAPSE_ALL_MARKER, 'true');
				// borrow the classes of a neighbouring native button so it sizes (and gets the hover background) like one
				button.className = stripSteamClasses(reference?.className ?? steamClass('playbar', 'MenuButton'), 'playbar', 'MenuActive', 'FavoriteButton', 'Favorited');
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
				container.insertBefore(button, container.querySelector(favSel));
				syncAllButton(doc);
			});
		})
		.catch(() => undefined);
}

// ---- wiring -------------------------------------------------------------------------------------------------------------

let observer: MutationObserver | undefined;
let observedRoot: Element | undefined;

const straightened = new WeakSet<Element>(); // each header is asked about its margins once: the question makes Steam restyle the page

const scan = (root: Element, appid: number): void => timed('folding sections', () => scanNow(root, appid));
function scanNow(root: Element, appid: number) {
	if (getCurrentAppid() !== appid) return;
	root.querySelectorAll(sectionSel()).forEach((s) => decorate(s, appid));
	// The native Community Content header sits 10px inside its section (side margins), so its title line came out shorter than every other widget's:
	// move the margins into padding, the header then spans the section and the line reaches its edges.
	// all are asked before the first one is changed: asking after a change makes Steam restyle the page again
	const fresh = Array.from(root.querySelectorAll<HTMLElement>(`[${COLL}] > h2`)).filter((h) => !straightened.has(h));
	const asked = fresh.map((h) => {
		straightened.add(h);
		const cs = h.ownerDocument.defaultView!.getComputedStyle(h);
		const [ml, mr, pl, pr] = [cs.marginLeft, cs.marginRight, cs.paddingLeft, cs.paddingRight].map((v) => parseFloat(v) || 0);
		return { h, ml, mr, pl, pr };
	});
	asked.forEach(({ h, ml, mr, pl, pr }) => {
		if (!(ml || mr)) return;
		h.style.setProperty('padding-left', `${pl + ml}px`, 'important');
		h.style.setProperty('padding-right', `${pr + mr}px`, 'important');
		h.style.setProperty('margin-left', '0', 'important');
		h.style.setProperty('margin-right', '0', 'important');
	});
}

function watchColumns(doc: Document, appid: number) {
	Millennium.findElement(doc, steamSel('columns', 'ColumnContainer'), 5000)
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
				}, Math.max(60, restOf('folding sections')));
			});
			observer.observe(root, { childList: true, subtree: true });
		})
		.catch(() => undefined);
}

/** Folding on or off for this page. Also called when the setting changes while the page is open: nothing else on it is touched. */
export function applyFold(appid: number) {
	const doc = getLibraryDocument();
	if (!inScope('fold', isShortcutApp(appid), appid)) {
		// Settings -> Game Page: Foldable Widgets = Steam games / Non-Steam games / Both. Steam re-uses page nodes between games: remove what an earlier page left
		observer?.disconnect();
		observer = undefined;
		observedRoot = undefined;
		teardownFold(doc);
		return;
	}
	ensureStyle(doc);
	loadState(appid);
	watchColumns(doc, appid);
	mountAllButton(doc, appid);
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
	onAppPage(applyFold);
}
