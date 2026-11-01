import { getLibraryDocument } from './dom';
import { getCurrentAppid, onAppPage, onNavigate } from './pageWatcher';
import { isPageSettingsOpen, setPageSettingsOpen, subscribePageSettings, togglePageSettings } from './pageSettingsStore';

/**
 * The page-settings button: an animated hamburger at the right end of the tab row (Store Page / Community Hub / ...), on every game's
 * page, native or not. It replaces the gear that used to sit in the Links widget.
 *
 * The three bars are paths of one SVG drawn with stroke-dasharray / -dashoffset (the technique of Tamino Martinius' "Hamburger Menu
 * Animations", Docs/snippets): each bar is a long path of which only a short stretch is visible. Moving the visible stretch makes the
 * bars slide (hover: the bars stagger apart and the middle one widens, a soft disc blooms behind) or makes the top and bottom bars
 * curl round into the two strokes of an X while the middle one retracts (open). Hover and pressed are deliberately different motions.
 * State is the `data-open` attribute, driven by pageSettingsStore, so the Manage menu entry and Esc keep the button honest.
 */

const MARK = 'data-gpe-burger';
const HOST = 'data-gpe-burger-host';
const STYLE_ID = 'gpe-burger-styles';
const STYLE_VERSION = '4';

const EASE = 'cubic-bezier(.645,.045,.355,1)';

const CSS = `
[${HOST}] { position: relative; }
.gpe-burger { position: absolute; right: 2px; top: 50%; width: 38px; height: 38px; margin-top: -19px; display: flex; align-items: center; justify-content: center; border-radius: 50%;
	cursor: pointer; color: rgba(255,255,255,.58); outline: none; -webkit-tap-highlight-color: transparent; z-index: 3; user-select: none; -webkit-user-select: none; transition: color .25s ease; }
.gpe-burger:hover, .gpe-burger:focus-visible { color: var(--gpe-accent, #fff); }
/* a page with no tab row (a game with no Steam match): the button joins the icons at the right of the play bar */
.gpe-burger.inline { position: relative; right: auto; top: auto; order: 100; margin: 0 0 0 4px; width: 32px; height: 32px; flex: none; }
.gpe-burger.inline svg { width: 40px; height: 40px; }
.gpe-burger svg { width: 46px; height: 46px; overflow: visible; flex: none; transition: transform .8s ${EASE}; pointer-events: none; }
.gpe-burger circle { display: none; fill: currentColor; fill-opacity: .13; opacity: 0; transform: scale(.35); transform-origin: 50px 50px; transition: opacity .3s ease, transform .5s cubic-bezier(.3,1.5,.5,1); }
.gpe-burger:hover circle, .gpe-burger:focus-visible circle { opacity: 1; transform: scale(1); }
.gpe-burger:active circle { transform: scale(.82); }
.gpe-burger path { fill: none; stroke: currentColor; stroke-width: 5.2; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: var(--len) var(--total); stroke-dashoffset: var(--off);
	transition: stroke-dasharray .8s ${EASE}, stroke-dashoffset .8s ${EASE}; }
.gpe-burger .b1, .gpe-burger .b3 { --total: 126.64183044433594; --len: 24; --off: -38; }
.gpe-burger .b2 { --total: 70; --len: 24; --off: -38; }
/* hover: the bars stagger apart, the middle bar stretches */
.gpe-burger:hover:not([data-open]) .b1, .gpe-burger:focus-visible:not([data-open]) .b1 { --off: -32; }
.gpe-burger:hover:not([data-open]) .b3, .gpe-burger:focus-visible:not([data-open]) .b3 { --off: -44; }
.gpe-burger:hover:not([data-open]) .b2, .gpe-burger:focus-visible:not([data-open]) .b2 { --len: 38; --off: -31; }
/* open: the outer bars curl into the X, the middle one disappears, the whole mark makes a quarter turn */
.gpe-burger[data-open] svg { transform: rotate(90deg); }
.gpe-burger[data-open] .b1, .gpe-burger[data-open] .b3 { --len: 22.627416998; --off: -94.1149185097; }
.gpe-burger[data-open] .b2 { --len: 0; --off: -50; }
.gpe-burger[data-open]:hover svg { transform: rotate(90deg) scale(1.14); }
@media (prefers-reduced-motion: reduce) { .gpe-burger svg, .gpe-burger path, .gpe-burger circle { transition: none; } }
`;

const SVG =
	'<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="38"/>' +
	'<path class="b1" d="M0 40h62c13 0 6 28-4 18L35 35"/><path class="b2" d="M0 50h70"/><path class="b3" d="M0 60h62c13 0 6-28-4-18L35 65"/></svg>';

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

function sync(doc: Document) {
	const open = isPageSettingsOpen();
	doc.querySelectorAll(`[${MARK}]`).forEach((b) => {
		if (open) b.setAttribute('data-open', '1');
		else b.removeAttribute('data-open');
		b.setAttribute('aria-expanded', String(open));
		(b as HTMLElement).title = open ? 'Close' : 'Page settings';
	});
}

function make(doc: Document): HTMLElement {
	const b = doc.createElement('div');
	b.setAttribute(MARK, '1');
	b.className = 'gpe-burger';
	b.setAttribute('role', 'button');
	b.setAttribute('aria-label', 'Page settings');
	b.tabIndex = 0;
	b.innerHTML = SVG;
	b.addEventListener('click', (e) => {
		e.stopPropagation();
		togglePageSettings();
	});
	b.addEventListener('keydown', (e) => {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			togglePageSettings();
		}
	});
	return b;
}

/** Puts the button at the end of the tab row (`.LinksSectionBody`), where Steam's own row or ours has just rendered. */
function ensure(doc: Document, appid: number) {
	if (getCurrentAppid() !== appid) return;
	doc.querySelectorAll('.LinksSectionBody').forEach((body) => {
		if (body.closest('.ColumnContainer') || body.querySelector(`[${MARK}]`)) return; // the tab row only (the columns have link widgets of their own)
		body.setAttribute(HOST, '1');
		body.appendChild(make(doc));
	});
	sync(doc);
}

/** Pages without a tab row (no Steam match, so no Store / Community links): the button goes in front of the icons at the right of the play bar. */
function ensureInline(doc: Document, appid: number) {
	if (getCurrentAppid() !== appid || doc.querySelector(`[${MARK}]`)) return;
	doc.querySelectorAll('.AppButtonsContainer').forEach((box) => {
		if (box.querySelector(`[${MARK}]`)) return;
		const b = make(doc);
		b.classList.add('inline');
		box.insertBefore(b, box.firstChild);
	});
	sync(doc);
}

let timers: Array<ReturnType<typeof setTimeout>> = [];

export function startPageBurger() {
	subscribePageSettings(() => sync(getLibraryDocument()));
	// every page starts with the panel closed
	onNavigate((_appid, info) => {
		if (!info.refresh) setPageSettingsOpen(false);
	});
	onAppPage((appid) => {
		const doc = getLibraryDocument();
		ensureStyle(doc);
		timers.forEach(clearTimeout);
		// the row is rendered a moment after the page (ours waits for the store lookup): look a few times, it is a no-op once the button is there
		timers = [0, 300, 900, 2000, 4500].map((ms) => setTimeout(() => (ms < 4500 ? ensure(doc, appid) : (ensure(doc, appid), ensureInline(doc, appid))), ms));
	});
}
