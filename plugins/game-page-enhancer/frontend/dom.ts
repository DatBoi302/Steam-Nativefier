import { watchFocusRing } from './focusRing';
import { Millennium } from 'millennium';
import { createRoot, type Root } from 'react-dom/client';
import type { ReactNode } from 'react';
import { getCurrentAppid } from './pageWatcher';
import { getSteamBag, hasSteamClass, steamClass, steamPair, steamSel, steamSelectorEpoch, type Bag } from './steamSelectors';
import { breaks } from './diag/breaks';
import { STORE_BROWSER_CSS } from './storeBrowserCss';
import { followTheme, themed } from './themeColors';
import { STUDIO_CSS, STUDIO_V2_EXTRA } from './studioCss';
import { STUDIO_V2_BASE } from './studioV2Css';
import { SETTINGS_WINDOW_CSS } from './settingsWindowCss';

/**
 * Shared DOM helpers for everything this plugin injects into a game's
 * library page.
 *
 * Confirmed from real DOM dumps (Docs/dom-dumps/) of a native and a non-Steam
 * page, 2026-10-06 -- the native Store Page / DLC / Community Hub /... row is
 * `AppDetailsSection.LinksSection`, a DIRECT child of the overview panel's
 * `Container.Glassy`, sitting right after the play bar (`Container.InPage`)
 * and immediately BEFORE `.ColumnContainer` (which holds the left/right
 * columns). Earlier versions injected into `.RightColumn` instead, which is
 * why the row wasn't in line with the play bar. Every row here now mounts as
 * a sibling right before `.ColumnContainer`.
 *
 * Also confirmed: real DOM nodes carry BOTH the hashed class and the literal
 * semantic name side by side (`class="_2r4TK... AppDetailsSection _3-V8v...
 * LinksSection Panel"`), so everything below emits both, matching native
 * markup exactly.
 */

/**
 * Document of the visible Library window. Never trust the ambient `document`
 * (see dev notes): this plugin's module may run in a different realm than the
 * window the page actually renders into.
 */
export function getLibraryDocument(): Document {
	// @ts-expect-error -- runtime global, not in Millennium's type defs.
	const popup = window.g_PopupManager?.GetExistingPopup?.('SP Desktop_uid0');
	return popup?.window?.document ?? document;
}

/** `hash literalName` pair, exactly like native markup; literal-only if the hash couldn't be resolved. */
function pair(bags: Array<Bag | undefined>, name: string): string {
	for (const b of bags) {
		const paired = steamPair(b?.[name], name);
		if (paired !== name) return paired;
	}
	return name;
}

let loggedClasses = false;

export type SectionClasses = {
	AppDetailsSection: string;
	AppDetailsSectionContainer: string;
	RightColumnSection: string;
	AppDetailsSectionHasLabel: string;
	Body: string;
	SectionHeader: string;
	Label: string;
	LabelText: string;
	PadLeft: string;
	Reset: string;
	LinksSection: string;
	LinksSectionBody: string;
	Links: string;
	LinkInner: string;
	Anchor: string;
	Link: string;
	Text: string;
	/** native small action button, e.g. the Notes "New Note" button: `AppDetailsButton DialogButton _DialogLayout Second` */
	Button: string;
};

export function getSectionClasses(): SectionClasses {
	const section = getSteamBag('section');
	const links = getSteamBag('links');
	const header = getSteamBag('header');
	const button = getSteamBag('appBtn');
	const bags = [section, links, header];
	const out: SectionClasses = {
		AppDetailsSection: pair(bags, 'AppDetailsSection'),
		AppDetailsSectionContainer: pair(bags, 'AppDetailsSectionContainer'),
		RightColumnSection: pair(bags, 'RightColumnSection'),
		AppDetailsSectionHasLabel: pair(bags, 'AppDetailsSectionHasLabel'),
		Body: pair([section, links], 'Body'),
		SectionHeader: pair(bags, 'SectionHeader'),
		Label: pair([header], 'Label'),
		LabelText: pair([header], 'LabelText'),
		PadLeft: pair([header], 'PadLeft'),
		Reset: pair([header], 'Reset'),
		// generic names (Link/Text/Links) must come from the links module first
		LinksSection: pair([links], 'LinksSection'),
		LinksSectionBody: pair([links], 'LinksSectionBody'),
		Links: pair([links], 'Links'),
		LinkInner: pair([links], 'LinkInner'),
		Anchor: pair([links], 'Anchor'),
		Link: pair([links], 'Link'),
		Text: pair([links], 'Text'),
		Button: `${pair([button], 'AppDetailsButton')} DialogButton _DialogLayout Second`,
	};
	if (!loggedClasses && section && links) {
		loggedClasses = true;
		// One-time diagnostic for theming problems: compare these against the
		// hashes the installed theme targets (e.g. Anchor `DY4_wSF8...`, Link `_1b6LYW...`).
		console.log(
			'[GamePageEnhancer] resolved classes: ' +
				JSON.stringify({ section: !!section, links: !!links, header: !!header, button: !!button, ...out }),
		);
	}
	return out;
}

/** A class from the same CSS module as `AppDetailsSection` (e.g. `Highlight`, the tinted block above a section's body), as `hash name`. */
export function sectionClass(name: string): string {
	return steamClass('section', name);
}

const roots = new WeakMap<Element, Root>();
/** Every host with a live React root. Steam re-creates the page's columns when a game opens: our hosts go away with them WITHOUT being unmounted, and a root that stays alive keeps its subscriptions and re-renders for nothing on every later change. */
const liveHosts = new Set<Element>();

/** How to put a host back: the page it belongs to, and the same mount once more. */
const again = new WeakMap<Element, { appid: number; mount: () => void }>();

/**
 * Unmounts the roots whose host left the document with a replaced column. Run before every mount, and shortly after one: while Steam is slow to
 * change pages the old page's column still stands there, and what was put into it goes away with it. Those are put into the new one.
 */
export function sweepDetached() {
	const back: (() => void)[] = [];
	liveHosts.forEach((h) => {
		if (h.isConnected) return;
		const a = again.get(h);
		if (a && a.appid === getCurrentAppid() && !breaks.hostlost) back.push(a.mount);
		unmountHost(h);
	});
	back.forEach((mount) => mount());
}

const looks = new Set<number>();
/** Notes a new host, and looks after it while the page can still be changing. */
function keepHost(host: Element, appid: number, mount: () => void) {
	liveHosts.add(host);
	again.set(host, { appid, mount });
	for (const ms of [400, 1200, 3000]) {
		if (looks.has(ms)) continue;
		looks.add(ms);
		setTimeout(() => {
			looks.delete(ms);
			sweepDetached();
		}, ms);
	}
}

function unmountHost(host: Element) {
	try {
		roots.get(host)?.unmount();
	} catch (e) {
		console.warn('[GamePageEnhancer] unmount failed: ' + String(e));
	}
	roots.delete(host);
	liveHosts.delete(host);
	host.remove();
}

/** Removes every injected host with this marker from the document (e.g. before re-injecting after a settings change). */
export function removeHosts(doc: Document, marker: string) {
	doc.querySelectorAll(`[${marker}]`).forEach(unmountHost);
	liveHosts.forEach((h) => h.hasAttribute(marker) && !h.isConnected && unmountHost(h));
}

type MountOptions = {
	doc: Document;
	/** attribute name identifying this feature's host element */
	marker: string;
	/** which game this host is for -- a host left over from a different game is replaced */
	appid: number;
	/** rows sort by this among our own hosts (lower = closer to the play bar) */
	order: number;
	render: () => ReactNode;
	/** make the host element itself carry these classes -- so it IS the native element (e.g. `AppGameInfoContainer`) and child-combinator theme selectors (`.Container.Glassy > .X`) still match */
	hostClass?: string;
	/** called once with the freshly created host (to wire things that live outside React, e.g. an open/closed class) */
	onHost?: (host: HTMLElement) => void;
};

/** Mounts a full-width row right before `.ColumnContainer`, i.e. directly under the play bar -- same spot as the native links row. */
/**
 * Some themes lay the game page out as a grid or by `order`, and place what they do not know somewhere: our row then lands in one narrow column or
 * behind the news. It belongs over the full width, right above the columns; asked again each time it opens, because themes arrange the page late.
 */
const ROW_WORDS = ['grid-column', 'grid-area', 'order', 'z-index', 'position'];
const leaving = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();

/** Undo placeRow. The page is Steam's own element and stays for the next game: nothing of ours may be left on it. */
export function releaseRow(host: HTMLElement, page: HTMLElement | null, after = 0): void {
	const undo = (): void => {
		if (page) leaving.delete(page);
		if (!breaks.rowleft) page?.style.removeProperty('grid-template-areas');
		for (const k of ROW_WORDS) host.style.removeProperty(k);
	};
	if (!after || !page) return undo();
	clearTimeout(leaving.get(page));
	leaving.set(page, setTimeout(undo, after));
}

export function placeRow(host: HTMLElement): void {
	const page = host.parentElement;
	const col = page?.querySelector<HTMLElement>(`:scope > ${steamSel('columns', 'ColumnContainer')}`);
	if (!page || !col || breaks.row) return;
	clearTimeout(leaving.get(page));
	leaving.delete(page);
	const s = getComputedStyle(page);
	const put = (k: string, v: string): void => void (host.style.getPropertyValue(k) !== v && host.style.setProperty(k, v, 'important'));
	// over what a theme lays across the page (links that stick, a floating game icon)
	put('z-index', '12');
	if (getComputedStyle(host).position === 'static') put('position', 'relative');
	// a grid with named rows sends an unnamed one to the very end: it gets a row of its own above the columns
	page.style.removeProperty('grid-template-areas');
	const name = getComputedStyle(col).gridRowStart;
	const rows = getComputedStyle(page).gridTemplateAreas.match(/"[^"]+"/g);
	const at = rows?.findIndex((r) => r.slice(1, -1).split(/\s+/).includes(name)) ?? -1;
	if (rows && at >= 0) {
		const wide = rows[at].slice(1, -1).trim().split(/\s+/).length;
		page.style.setProperty('grid-template-areas', [...rows.slice(0, at), `"${Array(wide).fill('gpe-menu').join(' ')}"`, ...rows.slice(at)].join(' '), 'important');
		put('grid-area', 'gpe-menu');
		return;
	}
	if (/grid/.test(s.display) && s.gridTemplateColumns.trim().split(/\s+/).length > 1) put('grid-column', '1 / -1');
	if (!/grid|flex/.test(s.display)) return;
	// `display: contents` hands the columns' own parts to the page: the first of those is what we stand before
	const parts: Element[] = [];
	const open = (e: Element): void => void (getComputedStyle(e).display === 'contents' ? Array.from(e.children).forEach(open) : parts.push(e));
	open(col);
	const orders = parts.filter((e) => e.getBoundingClientRect().height > 0).map((e) => Number(getComputedStyle(e).order) || 0);
	const first = orders.length ? Math.min(...orders) : Number(getComputedStyle(col).order) || 0;
	if (first || host.style.order) put('order', String(first));
}

const infoWatched = new WeakSet<Element>();
/**
 * On a Steam game the order is play bar, Game Info, links row. Steam adds Game Info when it is first opened, right before the columns, so on our
 * pages it came out UNDER the links row (and without the space before the news). Our rows step below it, before anything is painted.
 */
export function keepBelowInfo(parent: Element) {
	const settle = () => {
		if (breaks.infoorder) return;
		const kids = Array.from(parent.children);
		const info = kids.map((k) => !k.hasAttribute('data-gpe-order') && hasSteamClass(k, 'gameInfoOuter', 'AppGameInfoContainer')).lastIndexOf(true);
		if (info < 0) return;
		const late = kids.slice(0, info).filter((k) => Number(k.getAttribute('data-gpe-order') ?? -1) >= 0);
		// what stands there NOW: Steam swaps the columns with every game and keeps this parent, so a remembered element is the last game's
		late.forEach((k) => {
			let at = kids[info].nextElementSibling;
			while (at && Number(at.getAttribute('data-gpe-order') ?? Infinity) <= Number(k.getAttribute('data-gpe-order'))) at = at.nextElementSibling;
			parent.insertBefore(k, at);
		});
	};
	settle();
	if (infoWatched.has(parent)) return;
	infoWatched.add(parent);
	new MutationObserver(settle).observe(parent, { childList: true }); // goes with the page's element
}

/**
 * Brings an element into view by moving the page only. `scrollIntoView` also moves Steam's clipped outer boxes, and those have no scroll bar:
 * the top of the page stayed cut off by a few pixels until the next page.
 */
export function bringIntoView(el: Element | null | undefined, block: 'nearest' | 'center' | 'start' = 'nearest', smooth = true, pad = { top: 48, bottom: 12 }) {
	if (breaks.hiddenscroll) return el?.scrollIntoView({ block });
	const view = el?.ownerDocument.defaultView;
	let box = el?.parentElement ?? null;
	while (view && box && !(/auto|scroll/.test(view.getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight + 1)) box = box.parentElement;
	if (!el || !view || !box) return;
	const r = el.getBoundingClientRect();
	const b = box.getBoundingClientRect();
	const top = r.top - b.top - pad.top;
	const under = r.bottom - b.bottom + pad.bottom;
	const by = block === 'start' ? top : block === 'center' ? r.top + r.height / 2 - (b.top + b.height / 2) : top < 0 ? top : under > 0 ? Math.min(under, top) : 0;
	const still = view.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
	if (Math.abs(by) > 1) box.scrollBy({ top: by, behavior: smooth && !still ? 'smooth' : 'auto' });
}

export function mountRowBeforeColumns(o: MountOptions) {
	const { doc, marker, appid, order, render, hostClass, onHost } = o;
	sweepDetached();
	ensureStyles(doc);
	Millennium.findElement(doc, steamSel('columns', 'ColumnContainer'), 5000)
		.then((nodes) => {
			if (getCurrentAppid() !== appid) return; // user already navigated elsewhere
			nodes.forEach((col) => {
				const parent = col.parentElement;
				if (!parent) return;
				const existing = parent.querySelector(`:scope > [${marker}]`);
				if (existing) {
					if (existing.getAttribute('data-appid') === String(appid)) return;
					unmountHost(existing);
				}
				const host = doc.createElement('div');
				host.setAttribute(marker, 'true');
				host.setAttribute('data-appid', String(appid));
				host.setAttribute('data-gpe-order', String(order));
				if (hostClass) host.className = hostClass;
				const later = Array.from(parent.querySelectorAll(':scope > [data-gpe-order]')).find(
					(el) => Number(el.getAttribute('data-gpe-order')) > order,
				);
				parent.insertBefore(host, later ?? col);
				keepBelowInfo(parent);
				onHost?.(host);
				const root = createRoot(host);
				roots.set(host, root);
				keepHost(host, appid, () => mountRowBeforeColumns(o));
				root.render(render());
			});
		})
		.catch((e: unknown) => console.warn(`[GamePageEnhancer] mount ${marker}: .ColumnContainer not found: ${String(e)}`));
}

/** Appends a section to the end of the left column (where the native "news/updates" content lives on a real game's page). */
/** `boxed`: the host wears the wrapper Steam puts around each section (for a section Steam itself draws; the class is read off the right column, a non-Steam page has none on the left). */
export function mountInLeftColumn(o: Omit<MountOptions, 'order'> & { order?: number; boxed?: boolean }) {
	const { doc, marker, appid, render, order = 0, boxed } = o;
	sweepDetached();
	ensureStyles(doc);
	Millennium.findElement(doc, steamSel('columns', 'LeftColumn'), 5000)
		.then((nodes) => {
			if (getCurrentAppid() !== appid) return;
			nodes.forEach((col) => {
				const existing = col.querySelector(`:scope > [${marker}]`);
				if (existing) {
					if (existing.getAttribute('data-appid') === String(appid)) return;
					unmountHost(existing);
				}
				const host = doc.createElement('div');
				host.setAttribute(marker, 'true');
				host.setAttribute('data-appid', String(appid));
				host.className = 'gpe-host';
				host.setAttribute('data-gpe-order', String(order));
				// sections are mounted as their data arrives, so order among OUR hosts by `order`, not by arrival
				const later = Array.from(col.querySelectorAll(':scope > [data-gpe-order]')).find((el) => Number(el.getAttribute('data-gpe-order')) > order);
				col.insertBefore(host, later ?? null);
				const right = boxed && doc.querySelector(steamSel('columns', 'RightColumn'));
				if (right) wearWrapper(host, right);
				const root = createRoot(host);
				roots.set(host, root);
				keepHost(host, appid, () => mountInLeftColumn(o));
				root.render(render());
			});
		})
		.catch((e: unknown) => console.warn(`[GamePageEnhancer] mount ${marker}: .LeftColumn not found: ${String(e)}`));
}

/**
 * Styles injected once into the library document. Page-level rules key on attributes of `<html>` that
 * pageFlags.ts sets from the router callback (`data-gpe-hide-notice` hides Steam's "detailed information ...
 * is unavailable because it is a non-Steam game" box, `data-gpe-hdr` the taller header, `data-gpe-missing-page`
 * the red Play button), so they apply from the first painted frame. The rest is layout for our own sections.
 */
export function ensureStyles(doc: Document) {
	watchFocusRing(doc);
	followTheme(doc);
	let style = doc.getElementById('gpe-styles') as HTMLStyleElement | null;
	if (!style) {
		style = doc.createElement('style');
		style.id = 'gpe-styles';
		doc.head.appendChild(style);
	}
	const base = buildBaseCss();
	const version = `${STATIC_STYLE_VERSION}:${steamSelectorEpoch()}`;
	// rewritten only when the CSS or resolved Steam hashes changed (a rewrite restyles the whole window, so never on every mount)
	if (style.getAttribute('data-gpe-v') === version) return;
	style.setAttribute('data-gpe-v', version);
	style.textContent = themed(base) + themed(STATIC_CSS);
}

function buildBaseCss(): string {
	const leftCol = steamSel('columns', 'LeftColumn');
	const appSec = steamSel('section', 'AppDetailsSection');
	const topCap = steamSel('topCap', 'TopCapsule');
	const boxContainer = steamSel('topCap', 'BoxSizerContainer');
	const boxSizer = steamSel('topCap', 'BoxSizer');
	const titleLogo = steamSel('topCap', 'TitleLogo');
	const bottomLeft = steamSel('topCap', 'BottomLeft');
	const upperLeft = steamSel('topCap', 'UpperLeft');
	const upperCenter = steamSel('topCap', 'UpperCenter');
	const centerCenter = steamSel('topCap', 'CenterCenter');
	const playBtnCtn = steamSel('playBtn', 'PlayButtonContainer');
	const playBtn = steamSel('playBtn', 'PlayButton');
	const streamingSel = steamSel('playBtn', 'StreamingSelector');
	return `
		html[data-gpe-hide-notice] ${leftCol} > ${appSec} { display: none !important; } /* Steam's "information is unavailable" box on a non-Steam page */
		.gpe-host > [data-gpe-feed] { max-width: 100% !important; margin-bottom: 0; } /* our host already has the column's width */
		.gpe-host { display: flow-root; min-width: 0; font-size: 13px; animation: gpe-fade .22s ease-out; }
		/* Steam's own section inside (steamSections.tsx): the host is nothing but its place, so Steam's and the theme's sizes come out as on a Steam game's page */
		.gpe-host:has(> .gpe-steamsec) { font-size: inherit; }
		.gpe-host:has(> .gpe-steamsec:is([data-n=activity], [data-n=activityrollup])) { display: block; }
		.gpe-host:has(> .gpe-steamsec:empty) { display: none; } /* Steam drew nothing: no empty tile in a theme that makes a grid of the boxes */
		/* a friend of another store in Steam's friends box (friendsBox.tsx): a corner of the picture makes room for the badge, so any background fits */
		.gpe-sf { position: relative; width: fit-content; cursor: pointer; --sf-r: 0%; --b: 13px; --out: 3px; }
		.gpe-sf .avatarHolder { -webkit-mask: linear-gradient(#000 0 0), linear-gradient(#000 0 0) calc(100% + var(--out) + 1px) calc(0px - var(--out) - 1px) / calc((var(--b) + 2px) * var(--n, 1)) calc(var(--b) + 2px) no-repeat; -webkit-mask-composite: xor; mask-composite: exclude; }
		.gpe-sf[data-n='2'] { --n: 2; }
		.gpe-sf:has(> [data-s=epic]) { --b: 15px; } /* the words on Epic's shield need this much */
		.gpe-steamsec div:has(> .gpe-sf) { box-sizing: content-box !important; padding: 4px 4px 0 0 !important; margin: -4px -4px 0 0 !important; } /* Steam's rows fade out and end at the picture's edge, where the badge stands */
		.gpe-sf[data-round=true] { --out: 2px; --cut: calc(var(--b) / 2 + 1px); --mid: calc(var(--b) / 2 - var(--out)); }
		.gpe-sf[data-round=true] .avatarHolder { -webkit-mask: radial-gradient(circle var(--cut) at calc(100% - var(--mid) - 8px) calc(var(--mid) + 8px), #0000 97%, #000) -8px -8px / calc(100% + 16px) calc(100% + 16px) no-repeat; mask-clip: no-clip; } /* larger than the picture: a theme's online dot hangs over its edge */
		.gpe-sf[data-round=true][data-n='2'] .avatarHolder { -webkit-mask: radial-gradient(circle var(--cut) at calc(100% - var(--mid) - 8px) calc(var(--mid) + 8px), #0000 97%, #000) -8px -8px / calc(100% + 16px) calc(100% + 16px) no-repeat, radial-gradient(circle var(--cut) at calc(100% - var(--mid) - var(--b) - 9px) calc(var(--mid) + 8px), #0000 97%, #000) -8px -8px / calc(100% + 16px) calc(100% + 16px) no-repeat; mask-clip: no-clip; -webkit-mask-composite: source-in; mask-composite: intersect; }
		.gpe-sf-b { position: absolute; z-index: 1; top: calc(0px - var(--out)); right: calc(var(--at, 0) * (var(--b) + 1px) - var(--out)); width: var(--b); height: var(--b); border-radius: var(--sf-r); display: grid; place-items: center; pointer-events: none; color: #fff !important; background: #107c10 !important; } /* a store's colours have a meaning: no theme changes them */
		.gpe-sf-b img { width: 9px; height: 9px; display: block; }
		.gpe-sf-b[data-s=epic] { background: none !important; border-radius: 0; } /* the shield is the badge */
		.gpe-sf-b[data-s=epic] img { width: 100%; height: 100%; }
		.gpe-sf[data-pic=epic] .avatar { object-view-box: inset(14.700%); } /* Epic's pictures are discs: the part that fills a square, a round theme rounds it again */
		/* "Owned On" in the play bar (ownedOn.ts): the row is no higher than a line of text there */
		.gpe-on { display: flex; align-items: center; gap: 5px; height: 1lh; }
		.gpe-on-b { display: grid; place-items: center; flex: none; width: clamp(14px, 1lh, 16px); height: clamp(14px, 1lh, 16px); border-radius: 3px; cursor: pointer; transition: filter .15s ease; }
		.gpe-on-b img { display: block; width: 70%; height: 70%; }
		.gpe-on-b[data-s=epic] img { width: 106%; height: 106%; }
		.gpe-on-b[data-s=epic] img, .gpe-sf-b[data-s=epic] img { filter: drop-shadow(0 0 .5px #000c); } /* the white shield keeps its edge on a light theme */
		.gpe-on-b:hover { filter: brightness(1.25); }
		.gpe-sec-body.gpe-sec-body { display: block; } /* Steam's section body (nativeSection.tsx) is a flex column; our section content is laid out for a block, like the copied markup */
		h2.gpe-sec-head-right { display: flex; align-items: center; justify-content: space-between; } /* Page Settings: "All plugin settings" on the header's right */
		@keyframes gpe-fade { from { opacity: 0; } to { opacity: 1; } }
		/* a theme may give every button an empty piece of its own (SpaceTheme): it pushed symbols down and the words of a list to the middle */
		:is(.gpe-sw, .gm, .gi, .hb, .ga, .ovp, .gpe-host, .gpe-emu-page, .gpe-dg, .gpe-ck) button::before { content: none; }
		.gpe-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(max(112px, calc((100% - (var(--gpe-cols, 3) - 1) * 6px) / var(--gpe-cols, 3))), 1fr)); gap: 6px; } /* the chosen column count, fewer when a cell would be under 112 px (a theme's narrow column) */
		.gpe-grid > .gpe-cell { min-width: 0; overflow: hidden; }
		.gpe-grid[data-dress] .gpe-cell > div > div { look: button; }
		${breaks.linkink ? '' : '.gpe-grid:is([data-dress=full], [data-dress]:hover) .gpe-cell > div > div:is([data-dress=full] *, :hover) > span { color: inherit !important; }'} /* on a button the button's own ink counts, not the page's */
		.gpe-grid[data-dress=hover] .gpe-cell > div > div:not(:hover) { background: none; border-color: transparent; box-shadow: none; }
		.gpe-grid.live > .gpe-cell { transition: opacity .25s; @starting-style { opacity: 0; } }
		.gpe-grid .gpe-cell > div { width: 100%; box-sizing: border-box; } .gpe-grid.gpe-grid.gpe-grid.gpe-grid .gpe-cell > div > div { padding-left: 0 !important; padding-right: 0 !important; } .gpe-grid .gpe-cell > div > div > span { padding-left: 2px !important; padding-right: 2px !important; } /* a theme's wide padding cut the last letter off */
		.gpe-muted { opacity: 0.6; }
		.gpe-row { display: flex; align-items: center; gap: 8px; margin: 6px 0; }
		.gpe-input { box-sizing: border-box; width: 100%; min-width: 0; height: 30px; padding: 0 9px; look: field; }
		.gpe-input::placeholder { color: inherit; opacity: .55; }
		.gpe-btn { box-sizing: border-box; flex: none; height: 30px; padding: 0 14px; font-size: 12px; cursor: pointer; white-space: nowrap; look: button; }
		.gpe-btn.primary { look: main; }
		.gpe-btn.tone-green { --gpe-b-ink: var(--gpe-b-good); --gpe-b-o-ink: var(--gpe-b-good); }
		.gpe-btn.tone-red { --gpe-b-ink: var(--gpe-b-bad); --gpe-b-o-ink: var(--gpe-b-bad); }
		.gpe-btn.tone-amber { --gpe-b-ink: var(--gpe-b-warn); --gpe-b-o-ink: var(--gpe-b-warn); }
		.gpe-btn.tone-accent { --gpe-b-ink: var(--gpe-b-acc); --gpe-b-o-ink: var(--gpe-b-acc); }
		.gpe-btn.ghost { --gpe-b-fill: none; --gpe-b-ew: 0; --gpe-b-shadow: none; --gpe-b-ink: currentColor; padding: 0 8px; }
		.gpe-gear { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; margin: -3px 0; padding: 0; border: none; border-radius: 4px; background: none; color: inherit; cursor: pointer; opacity: .55; transition: opacity .15s, background-color .15s; }
		.gpe-gear:hover { opacity: 1; background: rgba(255,255,255,0.1); }
		.gpe-gear svg { transition: transform .35s ease; }
		.gpe-gear.open { opacity: 1; }
		.gpe-gear.open svg { transform: rotate(90deg); }
		.gpe-collapse { display: grid; grid-template-rows: 0fr; opacity: 0; transition: grid-template-rows .28s ease, opacity .22s ease; }
		.gpe-collapse.open { grid-template-rows: 1fr; opacity: 1; }
		.gpe-collapse > div { overflow: hidden; min-height: 0; }
		.gpe-drop { display: flex; align-items: center; gap: 10px; width: 100%; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; transition: color .15s, opacity .15s; }
		.gpe-drop:hover { color: #fff; }
		.gpe-drop:active { opacity: .7; }
		.gpe-drop::after { content: ""; flex: none; width: 6px; height: 6px; margin: -3px 3px 0 0; border: solid currentColor; border-width: 0 1.5px 1.5px 0; opacity: .7; rotate: 45deg; transition: rotate .28s ease, margin .28s ease; }
		.open > .gpe-drop::after { margin-top: 3px; rotate: 225deg; }
		.gpe-drop-s > .gpe-drop { width: auto; font-size: 12px; }
		.gpe-divider { height: 1px; margin: 10px 0; background: rgba(255,255,255,0.06); }
		.gpe-card { border: 1px solid rgba(255,255,255,0.07); border-radius: 4px; background: rgba(0,0,0,0.25); padding: 10px; }
		.gpe-chip { display: inline-block; padding: 1px 7px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.13); background: rgba(255,255,255,0.04); font-family: monospace; font-size: 11px; cursor: pointer; transition: background-color .15s, border-color .15s; }
		.gpe-chip:hover { background: rgba(255,255,255,0.14); border-color: var(--gpe-accent); }
		.gpe-toggle { display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px; font-size: 12px; cursor: pointer; look: button; }
		.gpe-toggle.on { look: chosen; }
		.gpe-input-wrap { position: relative; width: 100%; min-width: 0; }
		.gpe-input.has-clear { padding-right: 28px; }
		.gpe-ph { position: absolute; left: 10px; right: 10px; top: 50%; transform: translateY(-50%); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; pointer-events: none; opacity: .42; font-size: inherit; }
		.gpe-select { position: relative; width: 100%; }
		.gpe-select-btn { box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; height: 30px; padding: 0 10px; text-align: left; cursor: pointer; look: field; }
		@keyframes gpe-pop { from { opacity: 0; transform: translateY(-4px) scale(.98); } to { opacity: 1; transform: none; } }
		.gpe-suggest { margin-top: 6px; border: 1px solid rgba(255,255,255,0.08); border-radius: 4px; background: rgba(0,0,0,0.3); overflow: hidden; animation: gpe-pop .14s ease-out; }
		.gpe-suggest-row { position: relative; display: flex; align-items: center; gap: 8px; padding: 5px 8px; cursor: pointer; border-bottom: 1px solid rgba(255,255,255,0.05); transition: background-color .12s, padding-left .12s; }
		.gpe-suggest-row::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: var(--gpe-accent); transform: scaleY(0); transition: transform .14s ease; }
		.gpe-suggest-row:last-child { border-bottom: none; }
		.gpe-suggest-row:hover, .gpe-suggest-row:focus { outline: none; background: rgba(255,255,255,0.09); }
		.gpe-suggest-row:hover::before, .gpe-suggest-row:focus::before { transform: scaleY(1); }
		.gpe-suggest-action { flex: none; display: inline-flex; align-items: center; height: 22px; padding: 0 12px; border-radius: 99px; font-size: 11px; font-weight: 600; letter-spacing: .5px; text-transform: uppercase; color: #fff; background: var(--gpe-accent); box-shadow: 0 1px 6px rgba(0,0,0,0.35); opacity: 0; transform: translateX(8px) scale(.92); transition: opacity .14s ease, transform .14s ease, filter .12s; }
		.gpe-suggest-row:hover .gpe-suggest-action, .gpe-suggest-row:focus .gpe-suggest-action { opacity: 1; transform: none; }
		.gpe-suggest-row:hover .gpe-suggest-action:hover { filter: brightness(1.15); }
		.gpe-suggest-row:active .gpe-suggest-action { transform: scale(.95); }
		.gpe-collapse-pad { padding: 12px 6px 8px; }
		.gpe-btn.gpe-fade { opacity: 0; pointer-events: none; }
		.gpe-btn.gpe-fade.on { opacity: .8; pointer-events: auto; }
		.gpe-btn.gpe-fade.on:hover { opacity: 1; }
		[data-gpe-info] svg { opacity: .9; }
		[data-gpe-info].gpe-on { background: rgba(255,255,255,0.12); }
			.gpe-clear { position: absolute; top: 50%; right: 6px; width: 18px; height: 18px; margin-top: -9px; border-radius: 50%; cursor: pointer; opacity: .55; transition: opacity .12s, background-color .12s; }
		.gpe-clear::before, .gpe-clear::after { content: ''; position: absolute; left: 50%; top: 50%; width: 10px; height: 1.6px; margin: -0.8px 0 0 -5px; background: currentColor; border-radius: 1px; transform: rotate(45deg); }
		.gpe-clear::after { transform: rotate(-45deg); }
		.gpe-clear:hover { opacity: 1; background: rgba(255,255,255,0.14); }
		.gpe-clear:active { background: rgba(255,255,255,0.24); }
		.gpe-select-btn:focus-visible, .gpe-select.open .gpe-select-btn { outline: 2px solid var(--gpe-accent); outline-offset: 1px; }
		.gpe-select-btn svg { flex: none; opacity: .7; transition: transform .12s ease; }
		.gpe-select.open .gpe-select-btn svg { transform: rotate(180deg); }
		.gpe-select-list { position: absolute; z-index: 80; left: 0; min-width: 100%; top: calc(100% + 4px); animation: gpe-drop .09s ease-out; transform-origin: top center; }
		.gpe-select-list.right { left: auto; right: 0; }
		.gpe-select-list.up { top: auto; bottom: calc(100% + 4px); transform-origin: bottom center; animation-name: gpe-drop-up; }
		.gpe-select-menu { position: static !important; display: block !important; max-height: 264px; overflow-y: auto; opacity: 1 !important; transform: none !important; margin: 0 !important; width: auto !important; min-width: 100%; box-sizing: border-box; }
		.gpe-select-item { display: flex !important; align-items: center; justify-content: space-between; gap: 14px; white-space: nowrap; cursor: pointer; }
		.gpe-select-item.hi { background: color-mix(in srgb, var(--gpe-accent) 24%, transparent); }
		.gpe-select-item svg, .gpe-select-item svg path { fill: none !important; } /* a skin's svg path fill would paint the open check's inner triangle */
		.gpe-cm-host { position: fixed; inset: 0; z-index: 100001; }
		.gpe-cm { position: fixed !important; display: block !important; min-width: 190px; width: max-content; max-width: 360px; opacity: 1 !important; transform: none !important; margin: 0 !important; box-sizing: border-box; animation: gpe-drop .08s ease-out; }
		.gpe-cm-tag { font-size: 11px; letter-spacing: .6px; text-transform: uppercase; color: var(--gpe-accent); opacity: .85; }
		.gpe-select-item.sel { font-weight: 600; }
		@keyframes gpe-drop-out { from { opacity: 1; transform: none; } to { opacity: 0; transform: translateY(-3px) scaleY(.96); } }
		.gpe-select-list.leaving { animation: gpe-drop-out .1s ease-in both; pointer-events: none; }
		.gpe-select-list.up.leaving { animation-name: gpe-drop-out-up; }
		@keyframes gpe-drop-out-up { from { opacity: 1; transform: none; } to { opacity: 0; transform: translateY(3px) scaleY(.96); } }
		.gpe-cm { transition: opacity .11s ease-in, transform .11s ease-in; }
		.gpe-cm-host.leaving .gpe-cm { opacity: 0 !important; transform: translateY(-3px) scaleY(.96) !important; pointer-events: none; }
		@keyframes gpe-drop { from { opacity: 0; transform: translateY(-3px) scaleY(.96); } to { opacity: 1; transform: none; } }
		@keyframes gpe-drop-up { from { opacity: 0; transform: translateY(3px) scaleY(.96); } to { opacity: 1; transform: none; } }
		.gpe-seg { position: relative; display: inline-flex; padding: 3px; border-radius: 8px; background: rgba(0,0,0,0.35); border: 1px solid rgba(255,255,255,0.10); }
		.gpe-seg-thumb { position: absolute; top: 3px; bottom: 3px; left: 0; width: 0; border-radius: 6px; background: var(--gpe-accent); box-shadow: 0 2px 8px rgba(0,0,0,0.35); pointer-events: none; z-index: 0; }
		.gpe-seg-btn { position: relative; z-index: 1; min-width: 64px; height: 26px; padding: 0 14px; border: none; background: none; color: inherit; font: inherit; font-size: 12px; letter-spacing: .3px; cursor: pointer; border-radius: 6px; opacity: .7; transition: opacity .15s, color .15s; }
		.gpe-seg-btn:hover { opacity: 1; }
		.gpe-seg-btn.on { opacity: 1; color: #fff; font-weight: 600; }
		.gpe-tabstrip { position: relative; display: flex; gap: 8px; flex-wrap: wrap; }
		.gpe-tabstrip-btn { height: 34px; padding: 0 16px; opacity: .55; transition: opacity .15s; }
		.gpe-tabstrip-btn:hover, .gpe-tabstrip-btn.on { opacity: 1; }
		.gpe-tabstrip-bar { position: absolute; bottom: 0; left: 0; width: 0; height: 2px; border-radius: 2px; background: var(--gpe-accent); pointer-events: none; z-index: 1; }
		.gpe-badge-btn { display: inline-grid; place-items: center; font: inherit; font-size: 11px; letter-spacing: .4px; text-transform: uppercase; padding: 2px 10px; border-radius: 8px; border: 1px solid transparent; color: inherit; cursor: pointer; background: rgba(80,200,120,0.22); white-space: nowrap; transition: background-color .15s, border-color .15s, color .15s, transform .08s; }
		.gpe-badge-btn .n, .gpe-badge-btn .h { grid-area: 1 / 1; }
		.gpe-badge-btn .h { visibility: hidden; }
		.gpe-badge-btn:hover { background: rgba(214,64,64,0.45); border-color: rgba(255,120,120,0.55); color: #fff; }
		.gpe-badge-btn:hover .n { visibility: hidden; }
		.gpe-badge-btn:hover .h { visibility: visible; }
		.gpe-badge-btn:active { transform: scale(.95); }
		.gpe-ach .Avatar { overflow: hidden; }
		.gpe-check { flex: none; position: relative; width: 18px; height: 18px; border-radius: 4px; border: 1.5px solid rgba(255,255,255,0.4); background: rgba(0,0,0,0.3); cursor: pointer; transition: background-color .12s, border-color .12s, transform .08s; }
		.gpe-check:hover { border-color: var(--gpe-accent); }
		.gpe-check:active { transform: scale(.9); }
		.gpe-check.on { background: var(--gpe-accent); border-color: var(--gpe-accent); }
		@keyframes gpe-check-pop { 0% { transform: rotate(45deg) scale(.2); } 60% { transform: rotate(45deg) scale(1.25); } 100% { transform: rotate(45deg) scale(1); } }
		.gpe-check.on::after { content: ''; position: absolute; left: 5px; top: 1px; width: 5px; height: 10px; border: solid #fff; border-width: 0 2px 2px 0; transform: rotate(45deg); animation: gpe-check-pop .22s ease-out; }
		html[data-gpe-hdr] ${topCap}:not([data-gpe-probe]):not(#gpe-x):not(#gpe-x) { height: var(--gpe-hdr-h) !important; min-height: 0 !important; max-height: ${breaks.hdrcap ? '320px' : 'none'} !important; } /* the ids: themes set this height with rules of any strength */
		html[data-gpe-hdr] [data-gpe-hdr-fit]:not(#gpe-x):not(#gpe-x) { height: 100% !important; min-height: 0 !important; }
		html[data-gpe-hdr] img[data-gpe-hdr-fit]:not(#gpe-x):not(#gpe-x) { width: 100% !important; object-fit: cover !important; }
		html[data-gpe-hdr] ${topCap} > * { max-height: none !important; } /* Steam stops the header at 320px, twice */
		/* the logo's box is the header minus 16px top and bottom and the logo is sized in % of it: left alone it would grow with the taller header. Keep it the size it had (24vw header), still 16px above the bottom, unless the user wants it to scale */
		html[data-gpe-hdr]:not([data-gpe-logo-scale]) ${topCap} ${boxContainer} { top: auto !important; bottom: 16px !important; height: calc(min(var(--gpe-hdr-base), var(--gpe-hdr-h)) - 32px) !important; }
		/* a non-Steam game whose exe is gone: a muted red, no-hover, not-allowed Play button (Steam's own hover / focus glow removed) */
		html[data-gpe-missing-page] ${playBtnCtn}, html[data-gpe-missing-page] ${playBtnCtn} * { cursor: not-allowed !important; }
		html[data-gpe-missing-page] ${playBtnCtn} ${playBtn}, html[data-gpe-missing-page] ${playBtnCtn} ${playBtn}:hover, html[data-gpe-missing-page] ${playBtnCtn} ${playBtn}:active, html[data-gpe-missing-page] ${playBtnCtn} ${playBtn}:focus { background: rgba(170,52,52,0.16) !important; box-shadow: inset 0 0 0 1px rgba(214,84,84,0.5) !important; border-color: rgba(214,84,84,0.5) !important; color: var(--gpe-bad, #e56a64) !important; filter: none !important; }
		html[data-gpe-missing-page] ${playBtnCtn} ${playBtn} > *, html[data-gpe-missing-page] ${playBtnCtn} ${playBtn}::before, html[data-gpe-missing-page] ${playBtnCtn} ${playBtn}::after { animation: none !important; }
		html[data-gpe-missing-page] ${playBtnCtn} svg${steamSel('svgIcon', 'SVGIcon_Button')}:not(.gpe-play-missing) { visibility: hidden; } /* Steam's download arrow, until it is swapped for ours */
		html[data-gpe-missing-page] ${playBtnCtn} ${streamingSel} { display: none !important; }
		${playBtnCtn} svg.gpe-play-missing { color: var(--gpe-bad, #e56a64); }
		.gpe-card { position: relative; }
		.gpe-card-hit { position: absolute; inset: 0; z-index: 5; cursor: pointer; border-radius: inherit; }
		.gpe-card.selectable { transition: background-color .12s, border-color .12s; }
		.gpe-card.selectable:hover { background: rgba(255,255,255,0.05); }
		.gpe-check { pointer-events: none; }
		.gpe-card.selected { border-color: var(--gpe-accent); box-shadow: 0 0 0 1px var(--gpe-accent); }
		.gpe-card.excluded { opacity: .62; }
		.gpe-slider { display: flex; align-items: center; gap: 12px; width: 300px; }
		.gpe-slider.disabled { opacity: .45; pointer-events: none; }
		.gpe-slider input[type=range] { -webkit-appearance: none; appearance: none; flex: 1; min-width: 0; height: 22px; margin: 0; background: transparent; cursor: pointer; outline: none; }
		.gpe-slider input[type=range]::-webkit-slider-runnable-track { height: 4px; border-radius: 2px; background: linear-gradient(to right, var(--gpe-accent) var(--pct, 0%), rgba(255,255,255,0.16) var(--pct, 0%)); }
		.gpe-slider input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 14px; height: 14px; margin-top: -5px; border-radius: 50%; background: #fff; box-shadow: 0 0 0 2px var(--gpe-accent), 0 1px 5px rgba(0,0,0,0.55); transition: transform .12s ease, box-shadow .12s ease; }
		.gpe-slider input[type=range]:hover::-webkit-slider-thumb { transform: scale(1.15); }
		.gpe-slider input[type=range]:active::-webkit-slider-thumb, .gpe-slider input[type=range]:focus-visible::-webkit-slider-thumb { transform: scale(1.3); box-shadow: 0 0 0 2px var(--gpe-accent), 0 0 0 7px color-mix(in srgb, var(--gpe-accent) 30%, transparent), 0 1px 5px rgba(0,0,0,0.55); }
		.gpe-slider-val { min-width: 46px; text-align: right; font-weight: 600; font-variant-numeric: tabular-nums; }
		.gpe-sect > div:first-child { border-left: 3px solid var(--gpe-accent); padding-left: 9px; line-height: 1.2; }
		.gpe-sect > div + div { padding-left: 12px; }
		.gpe-setrow { transition: background-color .15s; border-radius: 4px; }
		.gpe-setrow:hover { background: rgba(255,255,255,0.03); }
		/* Millennium's settings drawer is 350 px by default and themes give it 420 (Aika) or a 700 px modal (Space Theme): our cards and rows are made for the roomy 1000 px a theme like Minimal Dark gives it. Only while our page is in it (closed, the drawer is display:none) */
		html .MillenniumDesktopSidebar:has(.gpe-settings-root) { width: max(var(--sidebar-width, 350px), min(1000px, calc(100vw - 120px))) !important; }
		@keyframes gpe-count { 0% { transform: scale(1.35); color: var(--gpe-accent); } 100% { transform: none; } }
		.gpe-bulk-count { display: inline-block; font-weight: 600; min-width: 84px; animation: gpe-count .22s ease-out; }
		.gpe-bulk-note { font-size: 12px; opacity: .75; animation: gpe-fade .25s ease-out; }
		.gpe-bulkbar { position: sticky; top: 0; z-index: 7; backdrop-filter: blur(10px); background: rgba(14,14,14,0.86) !important; box-shadow: 0 6px 18px rgba(0,0,0,0.35); }
		.gpe-bulkbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 4px 4px 8px; padding: 8px 10px; border-radius: 4px; border: 1px solid rgba(255,255,255,0.12); background: rgba(0,0,0,0.28); animation: gpe-drop .12s ease-out; }
		:where(.gpe-tip, .gs-tip) { background: #23262e; color: #d6d7d8; border: 1px solid rgba(255,255,255,.12); border-radius: 4px; padding: 6px 10px; font-size: 12px; line-height: 1.35; box-shadow: 0 4px 14px rgba(0,0,0,.5); }
		.gpe-tip { position: fixed !important; z-index: 100000; display: none; max-width: 300px; width: max-content; margin: 0 !important; white-space: normal; pointer-events: none; animation: gpe-tip-in .1s ease-out; }
		@keyframes gpe-tip-in { from { opacity: 0; transform: translateY(2px); } to { opacity: 1; transform: none; } }
		.gpe-loc-list { display: flex; flex-direction: column; gap: 6px; }
		.gpe-loc { cursor: pointer; padding: 7px 10px; border-radius: 4px; border: 1px solid rgba(255,255,255,0.10); background: rgba(0,0,0,0.25); transition: border-color .12s, background-color .12s, transform .08s; }
		.gpe-loc:hover { border-color: rgba(255,255,255,0.3); background: rgba(255,255,255,0.05); }
		.gpe-loc:active { transform: scale(.995); }
		.gpe-loc.on { border-color: var(--gpe-accent); box-shadow: 0 0 0 1px var(--gpe-accent); background: color-mix(in srgb, var(--gpe-accent) 10%, transparent); }
		.gpe-loc-top { display: flex; justify-content: space-between; gap: 8px; font-size: 12px; }
		.gpe-loc-src { font-weight: 600; }
		.gpe-loc-n { opacity: .7; }
		.gpe-loc-path { font-size: 11px; opacity: .55; margin-top: 2px; word-break: break-all; }
		.gpe-ach-loc { height: 28px; font-size: 11px; white-space: nowrap; }
		.gpe-hovercard { width: 386px; max-width: calc(100vw - 24px); box-sizing: border-box; pointer-events: none; animation: gpe-hover-in .18s ease-out; }
		.gpe-achtip { position: relative; overflow: hidden; background: #121212; border: 1px solid #262626; border-radius: 6px; filter: drop-shadow(0 0 10px rgba(0,0,0,.565)); font-family: var(--gpe-font, "Motiva Sans"), Twemoji, "Noto Sans", Helvetica, sans-serif; }
		.gpe-achtip-bg { position: absolute; inset: 0; overflow: hidden; }
		.gpe-achtip-bg img { position: absolute; top: -24px; left: -48px; width: 288px; height: 288px; object-fit: cover; filter: blur(10px) saturate(2); opacity: .4; }
		.gpe-achtip-top { position: relative; display: flex; gap: 12px; padding: 12px; }
		.gpe-achtip-icon { flex: none; width: 96px !important; height: 96px !important; }
		.gpe-achtip-icon img { width: 96px; height: 96px; border: 1px solid #262626; border-radius: 6px; box-shadow: 0 0 3px rgba(0,0,0,.33); box-sizing: border-box; }
		.gpe-achtip-text { display: flex; flex-direction: column; gap: 12px; min-width: 0; flex: 1; }
		.gpe-achtip-name { font-size: 16px; line-height: 20px; color: #f1f2f3; }
		.gpe-achtip-desc { font-size: 13px; line-height: 17px; color: #d6d9dc; }
		.gpe-achtip-prog { display: flex; align-items: center; gap: 8px; font-size: 12px; color: #9a9fa5; }
		.gpe-achtip-bar { flex: 1; height: 6px; border-radius: 99px; background: rgba(255,255,255,.1); overflow: hidden; }
		.gpe-achtip-bar > i { display: block; height: 100%; background: #1a9fff; border-radius: 4px; }
		.gpe-achtip-info { position: relative; display: flex; flex-direction: column; gap: 8px; padding: 12px; backdrop-filter: blur(8px); border-top: 1px solid #262626; font-size: 13px; line-height: 17px; color: #d6d9dc; }
		.gpe-achtip-when { color: #9a9fa5; }
		.gpe-achtip-rare { color: #ffc82c; }
		@keyframes gpe-hover-in { from { opacity: 0; transform: translateY(4px) scale(.985); } to { opacity: 1; transform: none; } }
		.gpe-ach .AchievementIconWrapper { position: relative; }
		.gpe-ach img.gpe-greyed, .gpe-hovercard img.gpe-greyed { filter: grayscale(1) brightness(.62) contrast(.95); }
		/* the hover card's background copy stays blurred like Steam's (the grey filter above would replace its blur) and the row's icon gets no
		   hover border: Steam's own tooltip rows (2026-11) have none; the AdditionalItem class we borrow gives one in some themes */
		.gpe-ach img.gpe-desat, .gpe-hovercard img.gpe-desat { filter: grayscale(1); }
		.gpe-achtip-bg img.gpe-greyed { filter: blur(10px) grayscale(1) brightness(.62) contrast(.95); }
		.gpe-ach .gpe-achcell.gpe-achcell.gpe-achcell, .gpe-ach .gpe-achcell.gpe-achcell.gpe-achcell:hover, .gpe-achcell.gpe-achcell.gpe-achcell:hover { border-color: transparent !important; outline: none !important; box-shadow: none !important; }
		img[src*="images-eds-ssl.xboxlive.com/"] { object-fit: cover; } /* Xbox's achievement pictures are wide; Steam's place for them is a square */
		.gpe-ach .AchievementIconWrapper img { display: block; width: 100%; height: 100%; object-fit: cover; }
		.gpe-ach .AchievementListItemBase { content-visibility: auto; contain-intrinsic-size: auto 76px; }

.gpe-rise { animation: gpeRise .5s cubic-bezier(.2,.8,.2,1) both; animation-delay: calc(var(--gpe-i, 0) * 70ms); }
@keyframes gpeFall { from { opacity: 1; transform: none; } to { opacity: 0; transform: translateY(12px); } }
.gpe-fall { animation: gpeFall .26s cubic-bezier(.5,0,.8,.4) both; animation-delay: calc(var(--gpe-i, 0) * 40ms); }
@keyframes gpeRise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
.gpe-emu-page-host { position: absolute; inset: 0; z-index: 45; display: grid; place-items: center; padding: 28px; background: rgba(12,12,12,.55); backdrop-filter: blur(10px) brightness(.7); animation: gpe-emu-in .22s cubic-bezier(.2,.8,.25,1) both; }
.gpe-emu-page-host.leaving { animation: gpe-emu-out .18s ease-in both; }
@keyframes gpe-emu-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes gpe-emu-out { from { opacity: 1; } to { opacity: 0; } }
.gpe-emu-page { color: #e8eaed; width: min(1180px, 100%); height: min(780px, 100%); display: flex; flex-direction: column; border-radius: var(--gpe-win-r, 8px); background: rgba(20,20,20,.97); border: 1px solid rgba(255,255,255,.1); box-shadow: 0 30px 80px rgba(0,0,0,.6); overflow: hidden; animation: gpe-emu-card .28s cubic-bezier(.2,.8,.25,1) both; }
@keyframes gpe-emu-card { from { transform: translateY(18px) scale(.985); opacity: 0; } to { transform: none; opacity: 1; } }
.gpe-emu-page-head { display: flex; align-items: center; gap: 14px; padding: 16px 20px; border-bottom: 1px solid rgba(255,255,255,.07); }
/* every close X of the plugin carries gpe-x: one hover spin for all of them, so a restyled window cannot lose it */
.gpe-x svg { transition: transform .45s cubic-bezier(.34,1.56,.64,1), color .2s; }
.gpe-x:hover svg { transform: rotate(180deg); }
.gpe-emu-page-title { font-size: 18px; font-weight: 600; }
.gpe-emu-page-sub { font-size: 12px; opacity: .6; margin-top: 2px; }
.gpe-emu-page-x { position: relative; width: 32px; height: 32px; padding: 0; border: 0; background: transparent; color: #dcdedf; appearance: none; border-radius: 50%; cursor: pointer; opacity: .65; transition: opacity .12s, background-color .12s, transform .45s cubic-bezier(.34,1.56,.64,1); }
.gpe-emu-page-x:hover { opacity: 1; background: rgba(255,255,255,.1); transform: rotate(180deg); }
.gpe-emu-page-x:focus-visible { opacity: 1; outline: 2px solid var(--gpe-accent); outline-offset: 1px; }
.gpe-emu-page-x span { position: absolute; left: 50%; top: 50%; width: 14px; height: 1.8px; margin: -.9px 0 0 -7px; background: currentColor; border-radius: 1px; transform: rotate(45deg); }
.gpe-emu-page-x span + span { transform: rotate(-45deg); }
.gpe-emu-page-body { flex: 1; min-height: 0; display: flex; }
.gpe-emu-side { width: 210px; flex: none; padding: 12px 10px; border-right: 1px solid rgba(255,255,255,.07); overflow: auto; display: flex; flex-direction: column; gap: 3px; }
.gpe-emu-sidebtn { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 8px 12px; border: none; border-radius: 6px; background: transparent; color: inherit; font: inherit; font-size: 13px; text-align: left; cursor: pointer; opacity: .7; position: relative; transition: background-color .15s, opacity .15s; }
.gpe-emu-sidebtn:hover { background: rgba(255,255,255,.06); opacity: 1; }
.gpe-emu-sidebtn.on { background: color-mix(in srgb, var(--gpe-accent) 22%, transparent); opacity: 1; }
.gpe-emu-sidebtn.on::before { content: ''; position: absolute; left: 0; top: 7px; bottom: 7px; width: 3px; border-radius: 2px; background: var(--gpe-accent); }
.gpe-emu-sidecount { font-size: 11px; opacity: .55; }
.gpe-emu-main { flex: 1; min-width: 0; padding: 14px 22px; overflow: auto; }
.gpe-emu-fields.wide { grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); margin-top: 0; }
.gpe-emu-ftext { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gpe-emu-fname .gpe-emu-info, .gpe-emu-ffile { flex: none; }
.gpe-emu-chips:empty { display: none; }
.gpe-emu-page-foot { display: flex; align-items: center; gap: 10px; padding: 12px 20px; border-top: 1px solid rgba(255,255,255,.07); }
.gpe-emu-wrap { display: flex; flex-direction: column; gap: 12px; }
.gpe-emu-card { border: 1px solid rgba(255,255,255,0.08); border-radius: 6px; background: rgba(0,0,0,0.22); padding: 12px 14px; }
.gpe-emu-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
.gpe-emu-family { font-weight: 600; letter-spacing: .3px; }
.gpe-emu-rel { font-size: 12px; opacity: .5; max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gpe-emu-status { margin-left: auto; display: inline-flex; align-items: center; gap: 7px; font-size: 12px; padding: 3px 10px 3px 8px; border-radius: 999px; background: rgba(255,255,255,.05); color: rgba(255,255,255,.78); }
.gpe-emu-status > i { width: 7px; height: 7px; border-radius: 50%; background: currentColor; flex: none; }
.gpe-emu-status.ok > i { background: #7cc77c; box-shadow: 0 0 6px rgba(124,199,124,.6); }
.gpe-emu-status.diff { color: var(--gpe-warn, #f0c27a); background: rgba(240,180,90,.1); }
.gpe-emu-status.diff > i { background: #f0b45a; }
.gpe-emu-old { margin-left: 6px; padding: 0 6px; border-radius: 6px; font-size: 11px; text-transform: uppercase; letter-spacing: .4px; color: var(--gpe-warn, #f0c27a); background: rgba(240,180,90,.14); }
.gpe-emu-vals { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 8px 14px; margin-bottom: 10px; }
.gpe-emu-vlabel { font-size: 11px; letter-spacing: .8px; text-transform: uppercase; opacity: .55; }
.gpe-emu-vtext { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gpe-emu-issues { margin: 0 0 10px; display: flex; flex-direction: column; gap: 3px; }
.gpe-emu-issue { display: flex; align-items: flex-start; gap: 7px; font-size: 12px; line-height: 1.4; opacity: .9; }
.gpe-emu-issue-icon { flex: none; margin-top: 1px; opacity: .85; }
.gpe-emu-issue.info { color: color-mix(in srgb, currentColor 78%, var(--gpe-accent, #8ab4f8)); }
.gpe-emu-issue.warn { color: var(--gpe-warn, #f0b45a); opacity: 1; }
.gpe-emu-issue.bad { color: var(--gpe-bad, #e87d6d); opacity: 1; }
.gpe-emu-preview { margin: 0 0 10px; padding: 8px 10px; border-radius: 4px; background: rgba(0,0,0,.28); border: 1px solid rgba(255,255,255,.06); max-height: 280px; overflow: auto; }
.gpe-emu-change { display: grid; grid-template-columns: minmax(90px, 1.1fr) minmax(110px, 1.4fr) minmax(60px, 1fr) 18px minmax(60px, 1fr); gap: 8px; font-size: 12px; padding: 3px 0; align-items: baseline; }
.gpe-emu-cfile { opacity: .55; font-family: monospace; font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gpe-emu-cold { opacity: .6; text-decoration: line-through; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gpe-emu-cnew { color: var(--gpe-accent); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gpe-emu-arrow { opacity: .5; text-align: center; }
.gpe-emu-bar { display: flex; gap: 8px; align-items: center; margin-top: 10px; }
.gpe-emu-save { display: flex; align-items: center; gap: 8px; margin: 8px 0 2px; font-size: 12px; line-height: 1.3; min-width: 0; }
.gpe-emu-savedot { width: 8px; height: 8px; margin: 0 3px; border-radius: 50%; flex: none; background: rgba(255,255,255,0.35); }
.gpe-emu-save.saving .gpe-emu-savedot { background: #3fa66a; }
.gpe-emu-save.elsewhere .gpe-emu-savedot, .gpe-emu-save.attention .gpe-emu-savedot { background: #e0a030; }
.gpe-emu-savetext { min-width: 0; flex: 0 1 auto; opacity: .9; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gpe-emu-savetext code { font-size: 11px; opacity: .85; }
.gpe-emu-savebtn { all: unset; cursor: pointer; display: inline-grid; place-items: center; width: 22px; height: 22px; border-radius: 6px; opacity: .65; flex: none; }
.gpe-emu-savebtn:hover { opacity: 1; background: rgba(255,255,255,0.08); }
.gpe-emu-savebtn:focus-visible { outline: 2px solid var(--gpe-accent); }
.gpe-emu-setup { margin: 10px 0 12px; padding: 10px 12px; border: 1px solid color-mix(in srgb, var(--gpe-accent, #d9822b) 45%, transparent); border-radius: 8px; background: color-mix(in srgb, var(--gpe-accent, #d9822b) 7%, transparent); display: grid; gap: 8px; }
.gpe-emu-setup-head { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.gpe-emu-setup-title { font-size: 13px; font-weight: 600; }
.gpe-emu-setup-sub { font-size: 12px; opacity: .65; }
.gpe-emu-setup-list { display: grid; gap: 2px; }
.gpe-emu-step { display: flex; align-items: baseline; gap: 8px; padding: 3px 0; font-size: 13px; line-height: 1.35; min-width: 0; }
.gpe-emu-step.pick { cursor: pointer; }
.gpe-emu-step input { margin: 0; flex: none; accent-color: var(--gpe-accent, #d9822b); align-self: center; }
.gpe-emu-step-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: var(--gpe-accent, #d9822b); opacity: .85; align-self: center; margin: 0 1px; }
.gpe-emu-step-name { font-weight: 600; flex: none; }
.gpe-emu-step-opt { margin-left: 6px; padding: 0 6px; border-radius: 8px; font-size: 11px; font-weight: 500; border: 1px solid rgba(255,255,255,.22); opacity: .75; }
.gpe-emu-step-detail { opacity: .68; min-width: 0; }
.gpe-emu-setup-bar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.gpe-emu-fix { margin-left: auto; padding: 2px 10px !important; min-height: 24px !important; font-size: 12px !important; flex: none; }
.gpe-emu-issue { align-items: center; }
/* the card for a folder with no emulator yet (same frame as an install card); its DLLs as small chips, not a run-on line */
.gpe-emu-empty .gpe-emu-head { margin-bottom: 4px; }
.gpe-emu-dlls { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.gpe-emu-dll { display: inline-flex; align-items: baseline; gap: 6px; max-width: 100%; padding: 3px 8px; border-radius: 6px; font-size: 12px; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.06); }
.gpe-emu-dll b { font-weight: 500; font-family: monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.gpe-emu-dll i { font-style: normal; opacity: .55; white-space: nowrap; }
.gpe-emu-dll.gbe i { color: #7fd49a; opacity: .9; }
.gpe-emu-empty-acts { display: flex; gap: 8px; align-items: center; margin-top: 12px; flex-wrap: wrap; }
/* every status line (issue, snapshot, saves) shares one 14px icon column, so the texts start at the same x */
.gpe-emu-save.gpe-emu-snap { margin-bottom: 0; } /* the snapshot status line sits right above the save line, same dot + text grammar */
.gpe-emu-issue > span { flex: 1; min-width: 0; }
.gpe-emu-card > .gpe-emu-issue { margin: 2px 0 10px; } /* a notice row on its own (stub, stuck save, snapshot) spaces like the issues list */
.gpe-emu-save { gap: 7px; margin: 3px 0 8px; }
.gpe-emu-shadow-body { padding: 8px 10px 10px 30px; font-size: 12px; opacity: .85; line-height: 1.45; display: grid; gap: 8px; }
.gpe-emu-shadow-actions { display: flex; gap: 8px; align-items: center; }
.gpe-emu-avatar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-top: 10px; }
.gpe-emu-bigthumb { width: 44px; height: 44px; flex: none; border-radius: 50%; overflow: hidden; display: grid; place-items: center; background: rgba(255,255,255,0.08); box-shadow: 0 0 0 1px rgba(255,255,255,0.14); }
.gpe-emu-bigthumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.gpe-emu-avinfo { min-width: 150px; flex: 1 1 150px; }
.gpe-emu-avsub { font-size: 12px; opacity: .65; }
.gpe-emu-thumb { width: 22px; height: 22px; border-radius: 50%; object-fit: cover; display: block; }
.gpe-emu-ok { position: absolute; right: -3px; bottom: -3px; width: 12px; height: 12px; border-radius: 50%; background: #3fa66a; box-shadow: 0 0 0 2px var(--gpe-card-bg, #1b2838); }
.gpe-emu-ok::after { content: ''; position: absolute; left: 3.5px; top: 2px; width: 3px; height: 5px; border: solid #fff; border-width: 0 1.5px 1.5px 0; transform: rotate(45deg); }
.gpe-emu-editor { margin-top: 12px; padding-top: 10px; border-top: 1px solid rgba(255,255,255,.07); }
.gpe-emu-inject { margin-top: 10px; padding: 10px 12px; border-radius: 6px; border: 1px dashed rgba(255,255,255,.14); }
.gpe-inject-row { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; transition: opacity .2s; }
.gpe-emu-editor-inline { display: flex; flex-direction: column; gap: 10px; }
.gpe-emu-editor-top { display: flex; align-items: flex-end; gap: 12px; }
.gpe-emu-catswrap { position: relative; flex: 1; min-width: 0; }
.gpe-emu-cats { display: flex; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; border-bottom: 1px solid rgba(255,255,255,.1); transition: -webkit-mask-size .2s; }
.gpe-emu-cats.fade-r { -webkit-mask-image: linear-gradient(90deg, #000 calc(100% - 34px), transparent); mask-image: linear-gradient(90deg, #000 calc(100% - 34px), transparent); }
.gpe-emu-cats.fade-l { -webkit-mask-image: linear-gradient(90deg, transparent, #000 34px); mask-image: linear-gradient(90deg, transparent, #000 34px); }
.gpe-emu-cats.fade-l.fade-r { -webkit-mask-image: linear-gradient(90deg, transparent, #000 34px, #000 calc(100% - 34px), transparent); mask-image: linear-gradient(90deg, transparent, #000 34px, #000 calc(100% - 34px), transparent); }
.gpe-emu-searchover { position: absolute; inset: 0 0 1px 0; display: flex; align-items: center; background: color-mix(in srgb, #10151b 92%, transparent); animation: gpe-emu-in .15s ease-out both; }
.gpe-emu-searchover > * { flex: 1; }
.gpe-emu-cat { position: relative; display: inline-flex; align-items: center; gap: 5px; flex: none; padding: 7px 11px 8px; border: none; border-radius: 4px 4px 0 0; background: transparent; color: inherit; font: inherit; font-size: 12px; white-space: nowrap; cursor: pointer; opacity: .65; transition: background-color .15s, opacity .15s; }
.gpe-emu-cat:hover { opacity: 1; background: rgba(255,255,255,.05); }
.gpe-emu-cat.on { opacity: 1; background: color-mix(in srgb, var(--gpe-accent) 12%, transparent); }
.gpe-emu-cat::after { content: ""; position: absolute; left: 8px; right: 8px; bottom: -1px; height: 2px; border-radius: 1px; background: var(--gpe-accent); transform: scaleX(0); transition: transform .22s cubic-bezier(.2,.8,.25,1); }
.gpe-emu-cat.on::after { transform: scaleX(1); }
.gpe-emu-cat span { font-size: 11px; opacity: .6; }
.gpe-emu-fields.inlinegrid { grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); margin-top: 0; }
.gpe-emu-field.off .gpe-emu-fin { opacity: .45; }
.gpe-emu-field.off:hover .gpe-emu-fin { opacity: .7; }
.gpe-emu-editor-foot { display: flex; align-items: center; gap: 10px; }

.gpe-emu-fields { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 6px 10px; margin-top: 10px; align-items: start; }
.gpe-emu-field { display: flex; flex-direction: column; gap: 5px; padding: 9px 11px 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,.07); background: rgba(0,0,0,.2); transition: background-color .15s, border-color .15s; }
.gpe-emu-field:hover { background: rgba(255,255,255,.03); }
.gpe-emu-field.dirty { border-color: var(--gpe-accent); background: color-mix(in srgb, var(--gpe-accent) 10%, transparent); }
.gpe-emu-flabel { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; font-size: 13px; font-weight: 600; }
.gpe-emu-ffile { opacity: .4; font-family: monospace; font-size: 11px; }
.gpe-emu-ro { opacity: .65; font-size: 12px; }
.gpe-emu-fname { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
html[data-gpe-logo-pos] ${boxContainer} ${boxSizer} { left: var(--gpe-logo-l) !important; top: var(--gpe-logo-t) !important; width: var(--gpe-logo-w) !important; height: var(--gpe-logo-h) !important; }
html[data-gpe-logo-pos] ${boxContainer} ${titleLogo} { object-position: 50% 50% !important; }
html[data-gpe-logo-k] ${boxContainer} ${boxSizer}:has(img${titleLogo}[src*="customimages"]) { transform: scale(var(--gpe-logo-k)); transform-origin: center bottom; }
html[data-gpe-logo-k] ${boxContainer} ${boxSizer}${bottomLeft}:has(img${titleLogo}[src*="customimages"]) { transform-origin: left bottom; }
html[data-gpe-logo-k] ${boxContainer} ${boxSizer}${upperLeft}:has(img${titleLogo}[src*="customimages"]) { transform-origin: left top; }
html[data-gpe-logo-k] ${boxContainer} ${boxSizer}${upperCenter}:has(img${titleLogo}[src*="customimages"]) { transform-origin: center top; }
html[data-gpe-logo-k] ${boxContainer} ${boxSizer}${centerCenter}:has(img${titleLogo}[src*="customimages"]) { transform-origin: center center; }
.gpe-logoed { position: fixed; z-index: 70; pointer-events: none; }
.gpe-logoed-box { position: absolute; border: 1.5px dashed #fff; background: rgba(0,0,0,.14); box-shadow: 0 0 0 1px rgba(0,0,0,.55); pointer-events: auto; cursor: move; touch-action: none; }
.gpe-logoed-box.drag { background: rgba(0,0,0,.22); }
.gpe-logoed-box.anim { transition: left .22s cubic-bezier(.2,.8,.25,1), top .22s cubic-bezier(.2,.8,.25,1); }
.gpe-logoed-h { position: absolute; pointer-events: auto; touch-action: none; }
.gpe-logoed-h.corner { width: 12px; height: 12px; background: #fff; border: 1px solid var(--gpe-accent, #4c9be8); border-radius: 2px; }
.gpe-logoed-guide { position: absolute; pointer-events: none; background: color-mix(in srgb, var(--gpe-accent, #4c9be8) 70%, transparent); }
.gpe-logoed-guide.v { top: 0; bottom: 0; width: 1px; }
.gpe-logoed-guide.h { left: 0; right: 0; height: 1px; }
.gpe-logoed-h.side::after { content: ''; position: absolute; background: #fff; border-radius: 2px; box-shadow: 0 0 0 1px rgba(0,0,0,.5); opacity: 0; transition: opacity .15s; }
.gpe-logoed-h.side.horiz::after { left: 50%; top: 3px; width: 26px; height: 4px; transform: translateX(-50%); }
.gpe-logoed-h.side.vert::after { top: 50%; left: 3px; height: 26px; width: 4px; transform: translateY(-50%); }
.gpe-logoed-box:hover .gpe-logoed-h.side::after, .gpe-logoed-box.drag .gpe-logoed-h.side::after { opacity: .9; }
.gpe-logoed.through .gpe-logoed-box, .gpe-logoed.through .gpe-logoed-dot, .gpe-logoed.through .gpe-logoed-h { pointer-events: none; }
.gpe-logoed-hint { position: absolute; left: 50%; top: calc(22% + 48px); transform: translateX(-50%); padding: 3px 10px; border-radius: 6px; background: rgba(12,16,22,.7); font-size: 11px; opacity: .85; pointer-events: none; white-space: nowrap; }
.gpe-logoed-dot { position: absolute; width: 12px; height: 12px; padding: 0; border-radius: 50%; border: 1px solid rgba(255,255,255,.95); background: rgba(255,255,255,.55); box-shadow: 0 0 0 2px rgba(0,0,0,.45); transform: translate(-50%, -50%); pointer-events: auto; cursor: pointer; transition: transform .12s, background-color .12s, box-shadow .12s; }
.gpe-logoed-dot:hover { transform: translate(-50%, -50%) scale(1.35); background: #fff; }
.gpe-logoed-dot.on { background: var(--gpe-accent, #4c9be8); box-shadow: 0 0 0 4px color-mix(in srgb, var(--gpe-accent, #4c9be8) 35%, transparent); }
.gpe-logoed-bar { position: absolute; top: 22%; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 8px; background: rgba(12,16,22,.86); pointer-events: auto; white-space: nowrap; }
.gpe-logoed-status { font-size: 12px; opacity: .85; margin-right: 6px; }
.gpe-sgdb { display: flex; flex-direction: column; }
.gpe-nos { display: flex; flex-direction: column; gap: 14px; padding: 4px 0 6px; }
.gpe-nos-store { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: 18px; align-items: start; }
.gpe-nos-store.one { grid-template-columns: minmax(0, 1fr); }
.gpe-nos-shots > img { width: 100%; aspect-ratio: 16 / 9; object-fit: contain; background: rgba(0,0,0,.35); border-radius: 4px; display: block; }
.gpe-nos-shots > div { display: grid; grid-template-columns: repeat(auto-fill, minmax(72px, 1fr)); gap: 6px; margin-top: 6px; }
.gpe-nos-shots button { padding: 0; margin: 0; border: 0; background: none; border-radius: 4px; overflow: hidden; cursor: pointer; opacity: .55; aspect-ratio: 16 / 9; min-width: 0; transition: opacity .15s; }
.gpe-nos-shots button:hover, .gpe-nos-shots button[aria-pressed="true"] { opacity: 1; }
.gpe-nos-shots button[aria-pressed="true"] { box-shadow: 0 0 0 2px var(--gpe-accent, #1a9fff); }
.gpe-nos-shots button img { width: 100%; height: 100%; object-fit: cover; display: block; }
.gpe-nos-text p { margin: 0; font-size: 14px; line-height: 1.55; color: #c6ccd1; white-space: pre-line; overflow-wrap: anywhere; }
.gpe-nos-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.gpe-nos-chips span { font-size: 12px; padding: 2px 8px; border-radius: 4px; background: rgba(255,255,255,.07); color: #c6ccd1; }
.gpe-nos-facts { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 12px 28px; margin: 0; }
.gpe-nos-text .gpe-nos-facts { grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); }
.gpe-nos-facts > div { min-width: 0; }
.gpe-nos-facts dt { font-size: 11px; letter-spacing: .08em; text-transform: uppercase; opacity: .55; margin: 0 0 3px; }
.gpe-nos-facts dd { margin: 0; font-size: 14px; color: #dfe3e6; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gpe-nos-facts dd code { font-family: inherit; font-size: 13px; padding: 1px 6px; border-radius: 4px; background: rgba(255,255,255,.06); }
.gpe-nos-path { display: flex; align-items: center; gap: 10px; min-width: 0; }
.gpe-nos-path > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gpe-nos-path button { flex: none; }
.gpe-nos-strip { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 12px 14px; border-radius: 4px; background: rgba(255,255,255,.035); border: 1px solid rgba(255,255,255,.06); }
.gpe-nos-strip > div { flex: 1 1 260px; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.gpe-nos-strip b { font-size: 12px; letter-spacing: .08em; text-transform: uppercase; color: #dfe3e6; }
.gpe-nos-strip span { font-size: 13px; opacity: .6; line-height: 1.4; }
.gpe-info-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 14px 26px; align-items: start; }
.gpe-info-grid { align-items: stretch; }
.gpe-info-col { display: flex; flex-direction: column; min-width: 0; }
.gpe-info-col > .gpe-card { flex: 1; }
.gpe-info-stack { display: flex; flex-direction: column; justify-content: space-between; padding: 12px 14px; }
.gpe-info-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin: 0 0 6px; font-size: 11px; letter-spacing: 1px; text-transform: uppercase; opacity: .7; }
.gpe-info-total { letter-spacing: 0; text-transform: none; font-size: 12px; opacity: .85; }
.gpe-info-field .gpe-row { display: grid; grid-template-columns: minmax(0, 1fr) 80px 80px; gap: 8px; margin: 0; }
.gpe-info-field .gpe-row > * { min-width: 0; }
.gpe-info-field .gpe-row > button { width: 100%; }
.gpe-info-stack > * + * { margin-top: 12px; padding-top: 12px; border-top: 1px solid rgba(255,255,255,.07); }
.gpe-bar-sep { opacity: .3; user-select: none; padding: 0 1px; }
.gpe-emu-page-host:has(.gpe-sgdb-stage) { padding: 14px; }
.gpe-sgdb-stage { --prev-w: 300px; display: flex; gap: 12px; width: min(1760px, 100%); height: min(960px, 100%); min-height: 0; }
.gpe-sgdb-stage[data-slot="wide"] { --prev-w: 380px; }
.gpe-sgdb-stage[data-slot="hero"] { --prev-w: 440px; }
.gpe-sgdb-stage[data-slot="logo"] { --prev-w: 340px; }
.gpe-sgdb-stage[data-slot="icon"] { --prev-w: 260px; }
.gpe-sgdb-stage > .gpe-emu-page { width: auto; height: 100%; min-width: 0; }
.gpe-sgdb-stage > .gpe-sgdb { flex: 1; }
.gpe-sgdb-stage > .gpe-sgdb-prev { flex: none; width: var(--prev-w); transition: width .22s cubic-bezier(.2,.8,.25,1); }
.gpe-sgdb-prevhead { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 12px 14px 9px; font-weight: 700; letter-spacing: .3px; border-bottom: 1px solid rgba(255,255,255,.08); }
.gpe-sgdb-prevcap { font-size: 11px; font-weight: 400; letter-spacing: 0; opacity: .6; }
.gpe-sgdb-prevbody { flex: 1; min-height: 0; overflow: auto; padding: 12px 14px; display: flex; flex-direction: column; gap: 12px; scrollbar-gutter: stable; }
.gpe-sgdb-bigimg { position: relative; width: 100%; max-height: 64vh; margin: 0 auto; border-radius: 6px; background: rgba(0,0,0,.35); display: grid; place-items: center; overflow: hidden; border: 1px dashed rgba(255,255,255,.1); flex: none; }
.gpe-sgdb-bigimg img, .gpe-sgdb-bigimg video { width: 100%; height: 100%; object-fit: contain; display: block; }
.gpe-sgdb-bigimg span { font-size: 12px; opacity: .5; padding: 14px; text-align: center; }
.gpe-sgdb-prevmeta { font-size: 12px; line-height: 1.4; }
.gpe-sgdb-prevsmall { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: auto; }
.gpe-sgdb-stage[data-slot="wide"] .gpe-sgdb-prevsmall, .gpe-sgdb-stage[data-slot="hero"] .gpe-sgdb-prevsmall { grid-template-columns: 1fr; }
.gpe-sgdb-prevsmall .gpe-sgdb-fimg { max-height: 150px; }
.gpe-sgdb-anim { position: absolute; top: 5px; left: 5px; z-index: 1; padding: 1px 7px; border-radius: 8px; font-size: 11px; letter-spacing: .6px; text-transform: uppercase; color: #fff; background: color-mix(in srgb, var(--gpe-accent) 78%, #000); pointer-events: none; }
.gpe-sgdb-open { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; }
.gpe-sgdb-open > span { opacity: .6; margin-right: 2px; }
.gpe-sgdb-top { display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-bottom: 1px solid rgba(255,255,255,.08); position: relative; z-index: 3; }
.gpe-sgdb-brand { font-weight: 700; letter-spacing: .3px; }
.gpe-sgdb-dot { opacity: .35; }
.gpe-sgdb-game { max-width: 230px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; opacity: .9; }
.gpe-sgdb-back { border: none; background: transparent; color: var(--gpe-accent); font: inherit; font-size: 11px; cursor: pointer; padding: 0 2px; }
.gpe-sgdb-back:hover { text-decoration: underline; }
.gpe-sgdb-tabs { display: flex; gap: 2px; }
.gpe-sgdb-search { position: relative; width: 210px; }
.gpe-sgdb-results { position: absolute; top: calc(100% + 4px); left: 0; right: 0; z-index: 5; display: flex; flex-direction: column; border-radius: 6px; border: 1px solid rgba(255,255,255,.12); background: #1a1a1a; max-height: 300px; overflow: auto; }
.gpe-sgdb-results button { text-align: left; padding: 7px 10px; border: none; background: transparent; color: inherit; font: inherit; font-size: 13px; cursor: pointer; }
.gpe-sgdb-results button:hover { background: rgba(255,255,255,.07); }
.gpe-sgdb-rmsg { padding: 8px 10px; font-size: 12px; opacity: .65; }
.gpe-sgdb-filterbtn { position: relative; height: 28px; padding: 0 12px; font-size: 12px; cursor: pointer; look: button; }
.gpe-sgdb-changed { position: absolute; top: 4px; right: 4px; width: 6px; height: 6px; border-radius: 50%; background: var(--gpe-accent); }
.gpe-sgdb-filters { padding: 8px 14px 10px; border-bottom: 1px solid rgba(255,255,255,.08); display: grid; grid-template-columns: 1fr 1fr; gap: 8px 28px; align-items: start; }
.gpe-sgdb-frow { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.gpe-sgdb-frow > span:first-child { width: 48px; font-size: 11px; letter-spacing: .8px; text-transform: uppercase; opacity: .5; }
.gpe-sgdb-fnote { margin-left: 8px; font-size: 11px; opacity: .5; }
.gpe-sgdb-chip { height: 24px; padding: 0 10px; font-size: 12px; cursor: pointer; look: button; }
.gpe-sgdb-chip.on { look: chosen; }
.gpe-sgdb-body { flex: 1; min-height: 0; display: flex; }
.gpe-sgdb-gridwrap { flex: 1; min-width: 0; overflow: auto; padding: 12px 14px; scrollbar-gutter: stable; }
.gpe-sgdb-grid { display: grid; gap: 10px; align-content: start; }
.gpe-sgdb-item { position: relative; overflow: hidden; border-radius: 4px; cursor: pointer; background: rgba(0,0,0,.35); outline: 2px solid transparent; outline-offset: 1px; transition: outline-color .12s, transform .12s; user-select: none; touch-action: none; }
.gpe-sgdb-item:hover { transform: translateY(-1px); }
.gpe-sgdb-item.sel { outline-color: var(--gpe-accent); }
.gpe-sgdb-item.flip { outline-color: #f0b45a; }
.gpe-sgdb-item:focus-visible { outline-color: var(--gpe-accent); }
.gpe-sgdb-item img, .gpe-sgdb-item video { width: 100%; height: 100%; object-fit: contain; display: block; pointer-events: none; }
.checker { background-image: linear-gradient(45deg, rgba(255,255,255,.05) 25%, transparent 25%, transparent 75%, rgba(255,255,255,.05) 75%), linear-gradient(45deg, rgba(255,255,255,.05) 25%, transparent 25%, transparent 75%, rgba(255,255,255,.05) 75%); background-size: 16px 16px; background-position: 0 0, 8px 8px; }
.gpe-sgdb-info { position: absolute; left: 0; right: 0; bottom: 0; padding: 10px 6px 3px; font-size: 11px; color: #dcdedf; background: linear-gradient(0deg, rgba(0,0,0,.7), transparent); opacity: .8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; }
.gpe-sgdb-none { position: absolute; inset: 0; display: grid; place-items: center; font-size: 11px; opacity: .55; }
.gpe-sgdb-note { padding: 14px; text-align: center; font-size: 12px; opacity: .6; }
.gpe-sgdb-msg { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 40px 20px; text-align: center; font-size: 13px; opacity: .9; }
.gpe-sgdb-flabel { font-size: 11px; opacity: .65; margin-bottom: 3px; }
.gpe-sgdb-fimg { position: relative; width: 100%; max-height: 132px; margin: 0 auto; border-radius: 4px; background: rgba(0,0,0,.35); display: grid; place-items: center; overflow: hidden; border: 1px dashed rgba(255,255,255,.1); }
.gpe-sgdb-fimg { position: relative; }
.gpe-sgdb-fimg img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; display: block; }
.gpe-sgdb-fimg span { font-size: 11px; opacity: .5; padding: 6px; text-align: center; }
.gpe-sgdb-hint { font-size: 11px; opacity: .5; line-height: 1.4; }
.gpe-sgdb-bottom { display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-top: 1px solid rgba(255,255,255,.08); background: rgba(0,0,0,.2); }
.gpe-sgdb-selinfo { font-size: 12px; min-width: 0; }
.gpe-sgdb-selvotes { font-size: 11px; opacity: .55; }
.gpe-sgdb-status { font-size: 12px; opacity: .85; }
.gpe-sgdb-status.ok { color: var(--gpe-good, #8fd48f); opacity: 1; } .gpe-sgdb-status.bad { color: var(--gpe-bad, #e87d6d); opacity: 1; }
.gpe-sr-hide { display: none !important; }
		.gpe-sr-title { margin: 20px 4px 2px; font-size: 11px; letter-spacing: 1.2px; text-transform: uppercase; opacity: .5; }
		.gpe-health { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 10px 12px; border-radius: 6px; border: 1px solid rgba(255,255,255,.08); background: rgba(0,0,0,.22); color: inherit; font: inherit; text-align: left; cursor: pointer; transition: background-color .15s, border-color .15s, transform .12s; }
		.gpe-health:hover { background: rgba(255,255,255,.05); transform: translateY(-1px); }
		.gpe-health.on { border-color: var(--gpe-accent); }
		.gpe-health .n { font-size: 22px; font-weight: 600; line-height: 1.1; opacity: .7; } .gpe-health.warn .n { color: var(--gpe-warn, #f0b45a); opacity: 1; }
		.gpe-health .t { font-size: 12px; opacity: .75; }
		.gpe-health-list { margin-top: 10px; max-height: 280px; overflow: auto; border: 1px solid rgba(255,255,255,.07); border-radius: 6px; }
		.gpe-health-row { display: flex; justify-content: space-between; gap: 12px; width: 100%; padding: 6px 10px; border: none; border-top: 1px solid rgba(255,255,255,.04); background: transparent; color: inherit; font: inherit; font-size: 13px; text-align: left; cursor: pointer; }
		.gpe-health-row:first-child { border-top: none; } .gpe-health-row:hover { background: rgba(255,255,255,.05); }
		.gpe-health-row .note { opacity: .5; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 55%; }
		.gpe-emu-info { display: inline-grid; place-items: center; width: 14px; height: 14px; border-radius: 50%; border: 1px solid rgba(255,255,255,.35); font-size: 11px; font-weight: 700; font-style: normal; opacity: .95; cursor: help; transition: opacity .15s, border-color .15s, color .15s; }
.gpe-emu-info:hover { opacity: 1; color: var(--gpe-accent); border-color: var(--gpe-accent); }
.gpe-emu-fctl { display: grid; grid-template-columns: 30px minmax(0, 1fr); gap: 8px; align-items: center; height: 34px; }
.gpe-emu-fin { min-width: 0; display: flex; align-items: center; transition: opacity .2s; }
.gpe-emu-fin > * { flex: 1; min-width: 0; }
.gpe-emu-fin .gpe-sw, .gpe-emu-fin [role=switch] { flex: none; }
.gpe-emu-chk { width: 28px; height: 28px; display: grid; place-items: center; padding: 0; border-radius: 6px; border: 1px solid rgba(255,255,255,.2); background: rgba(0,0,0,.25); color: transparent; cursor: pointer; transition: border-color .15s, background-color .15s, color .15s, transform .12s; }
.gpe-emu-chk:hover { border-color: var(--gpe-accent); transform: translateY(-1px); }
.gpe-emu-chk.on { color: var(--gpe-accent); border-color: var(--gpe-accent); background: color-mix(in srgb, var(--gpe-accent) 14%, rgba(0,0,0,.25)); }
.gpe-emu-chk svg path { stroke-dasharray: 1; stroke-dashoffset: 1; transition: stroke-dashoffset .26s cubic-bezier(.2,.8,.25,1); }
.gpe-emu-chk.on svg path { stroke-dashoffset: 0; }
.gpe-emu-chk-gap { display: block; width: 28px; }
.gpe-emu-chips { display: flex; gap: 6px; min-height: 26px; padding-left: 38px; }
.gpe-emu-chip { flex: 1 1 0; max-width: 120px; height: 26px; padding: 0 8px; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; look: button; }
.gpe-emu-ib { position: relative; width: 30px; height: 30px; min-width: 30px !important; padding: 0 !important; display: inline-grid !important; place-items: center; flex: none; }
.gpe-emu-ib.sm { width: 26px; height: 26px; min-width: 26px !important; }
.gpe-emu-ib svg { display: block; }
.gpe-emu-head .gpe-emu-status { margin-left: auto; }
.gpe-emu-ibadge { position: absolute; top: -5px; right: -5px; min-width: 15px; height: 15px; padding: 0 4px; border-radius: 8px; background: var(--gpe-accent); color: #fff; font-size: 11px; font-weight: 700; line-height: 15px; text-align: center; pointer-events: none; }
.gpe-emu-ib:focus-visible, .gpe-emu-cat:focus-visible, .gpe-emu-chip:focus-visible, .gpe-emu-chk:focus-visible, .gpe-emu-also:focus-visible { outline: 2px solid var(--gpe-accent); outline-offset: 1px; }
.gpe-emu-ib:active:not(:disabled), .gpe-emu-chip:active:not(:disabled), .gpe-emu-cat:active { transform: translateY(1px) scale(.97); }
.gpe-emu-field.row { display: grid; grid-template-columns: 28px minmax(0, 1fr) minmax(0, 46%); gap: 8px; align-items: center; padding: 4px 8px; min-height: 38px; }
.gpe-emu-fields.wide .gpe-emu-field.row { grid-template-columns: 28px minmax(0, 1fr) minmax(0, 46%) auto; }
.gpe-emu-field.row .gpe-emu-chk { width: 24px; height: 24px; }
.gpe-emu-field.row .gpe-emu-fname { font-size: 13px; font-weight: 600; }
.gpe-emu-field.row .gpe-emu-fin[data-type="bool"], .gpe-emu-field.row .gpe-emu-fin[data-type="readonly"] { justify-self: end; }
.gpe-emu-field.row .gpe-emu-fin[data-type="bool"] > * { flex: none; }
.gpe-emu-also { display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 12px; border: 1px dashed rgba(255,255,255,.14); border-radius: 6px; background: transparent; color: inherit; font: inherit; font-size: 12px; text-align: left; cursor: pointer; opacity: .8; transition: background-color .15s, opacity .15s; }
.gpe-emu-also:hover { background: rgba(255,255,255,.05); opacity: 1; }
.gpe-emu-also > svg:first-child { flex: none; transition: transform .2s cubic-bezier(.3,.9,.3,1); }
.gpe-emu-also[aria-expanded="true"] > svg:first-child { transform: rotate(90deg); }
@media (prefers-reduced-motion: reduce) { .gpe-emu-also > svg:first-child { transition: none; } }
.gpe-emu-also code { font-size: 11px; opacity: .8; }
.gpe-emu-also-note { margin-left: auto; opacity: .55; }
.gpe-emu-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.gpe-emu-actions > * { min-width: 0; white-space: nowrap; }
.gpe-emu-spacer { flex: 1 1 0; }
.gpe-emu-badge { display: inline-grid; place-items: center; min-width: 17px; height: 17px; margin-left: 6px; padding: 0 4px; border-radius: 99px; background: color-mix(in srgb, var(--gpe-accent) 35%, transparent); font-size: 11px; font-weight: 700; }
.gpe-emu-badge.zero { opacity: .35; }
.gpe-emu-toggle svg { flex: none; overflow: visible; }
.gpe-emu-toggle .k { transition: transform .32s cubic-bezier(.3,1.4,.4,1); }
.gpe-emu-toggle .k1 { transform: translateX(-3px); } .gpe-emu-toggle .k2 { transform: translateX(3px); } .gpe-emu-toggle .k3 { transform: translateX(-2px); }
.gpe-emu-toggle.open .k1 { transform: translateX(3px); } .gpe-emu-toggle.open .k2 { transform: translateX(-3px); } .gpe-emu-toggle.open .k3 { transform: translateX(3px); }
.gpe-emu-toggle.open, .gpe-emu-ib.open { border-color: var(--gpe-accent) !important; }
.gpe-emu-summary { display: flex; gap: 16px; align-items: center; flex-wrap: wrap; padding: 8px 4px; font-size: 13px; }
.gpe-emu-summary .ok b { color: var(--gpe-good, #8fd48f); } .gpe-emu-summary .diff b { color: var(--gpe-warn, #f0b45a); } .gpe-emu-summary .warn b { color: var(--gpe-warn, #f0b45a); }
.gpe-emu-filters { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin: 8px 4px; }
.gpe-emu-table { margin: 4px; border: 1px solid rgba(255,255,255,.07); border-radius: 6px; overflow: hidden; }
.gpe-emu-tr { display: grid; grid-template-columns: minmax(150px, 2.2fr) minmax(110px, 1.4fr) minmax(80px, 1fr) minmax(70px, .8fr) 60px 86px; gap: 10px; align-items: center; padding: 6px 10px; font-size: 12px; border-top: 1px solid rgba(255,255,255,.04); }
.gpe-emu-tr:first-child { border-top: none; }
.gpe-emu-tr.head { font-size: 11px; letter-spacing: .8px; text-transform: uppercase; opacity: .55; background: rgba(0,0,0,.2); }
.gpe-emu-tr:not(.head):hover { background: rgba(255,255,255,.04); }
.gpe-emu-tr > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gpe-emu-warn { display: inline-grid; place-items: center; width: 14px; height: 14px; margin-left: 6px; border-radius: 50%; background: rgba(240,180,90,.25); color: var(--gpe-warn, #f0b45a); font-size: 11px; font-weight: 700; }
.gpe-emu-ok { color: var(--gpe-good, #8fd48f); }
.gpe-emu-act { text-align: right; }
.gpe-emu-previewlist { max-height: 300px; overflow: auto; font-size: 12px; }
.gpe-emu-previewlist summary { cursor: pointer; padding: 3px 0; }
.gpe-art-row { display: flex; align-items: center; gap: 10px; padding: 6px 0; }
.gpe-art-row + .gpe-art-row { border-top: 1px solid rgba(255,255,255,0.05); }
.gpe-art-cell { flex: none; width: 76px; display: flex; justify-content: center; }
.gpe-art-cell.dual { width: 160px; display: grid; grid-template-columns: 76px 76px; gap: 8px; justify-items: center; align-items: center; }
.gpe-art-cell.dual > .gpe-art-thumb.cur { opacity: .85; border-style: dashed; }
.gpe-art-cols { display: flex; width: 160px; gap: 8px; font-size: 11px; letter-spacing: .5px; text-transform: uppercase; opacity: .45; margin-bottom: -2px; }
.gpe-art-cols > span { width: 76px; text-align: center; }
.gpe-art-thumb { flex: none; display: grid; place-items: center; overflow: hidden; border-radius: 4px; background: rgba(0,0,0,0.35); border: 1px solid rgba(255,255,255,0.08); font-size: 11px; opacity: .9; }
.gpe-art-thumb img { width: 100%; height: 100%; object-fit: contain; display: block; }
.gpe-art-text { flex: 1 1 auto; min-width: 0; }
.gpe-art-name { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.gpe-art-chip { font-size: 11px; letter-spacing: .6px; text-transform: uppercase; padding: 1px 6px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.14); opacity: .65; }
.gpe-art-chip.custom { opacity: 1; color: var(--gpe-accent); border-color: var(--gpe-accent); }
.gpe-art-hint { font-size: 11px; opacity: .6; margin-top: 1px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gpe-art-extra { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 5px; }
.gpe-art-footer { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 10px; flex-wrap: wrap; }
.gpe-art-replace { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; opacity: .85; cursor: pointer; }
.gpe-art-thumb { cursor: zoom-in; transition: border-color .15s ease, transform .15s ease; }
.gpe-art-thumb:hover { border-color: var(--gpe-accent); transform: scale(1.06); }
.gpe-peek { color: #e8eaed; position: fixed; z-index: 9999; pointer-events: none; padding: 12px 14px 14px; border-radius: 8px; background: rgba(16,16,16,.96); border: 1px solid rgba(255,255,255,.12); box-shadow: 0 18px 50px rgba(0,0,0,.65), 0 0 0 1px rgba(0,0,0,.4); color: #e2e2e2; font-size: 12px; }
.gpe-peek-title { font-size: 14px; font-weight: 700; color: #fff; margin: 0 0 8px; }
.gpe-peek-row { display: flex; gap: 14px; align-items: flex-start; }
.gpe-peek.col .gpe-peek-row { flex-direction: column; align-items: center; }
.gpe-sgdb-hoverable { cursor: zoom-in; }
.gpe-under { visibility: hidden !important; opacity: 0 !important; pointer-events: none !important; transition: none !important; animation: none !important; }
.gpe-signin { width: min(520px, 100%); height: min(720px, 100%); display: flex; flex-direction: column; border-radius: var(--gpe-win-r, 8px); background: rgb(20,20,20); color: #e8eaed; border: 1px solid rgba(255,255,255,.1); box-shadow: 0 30px 80px rgba(0,0,0,.6); overflow: hidden; }
.gpe-signin-top { display: flex; align-items: center; gap: 12px; padding: 10px 14px; border-bottom: 1px solid rgba(255,255,255,.08); }
.gpe-signin-top > svg { width: 18px; height: 18px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.8; opacity: .7; }
.gpe-signin-title { flex: 1; min-width: 0; display: flex; flex-direction: column; font-size: 14px; }
.gpe-signin-title span { font-size: 12px; opacity: .6; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gpe-signin-body { flex: 1; min-height: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 24px; text-align: center; font-size: 13px; }
.gpe-signin-dim { opacity: .55; font-size: 12px; }
.gpe-signin.fit { width: min(480px, 100%); height: auto; max-height: 100%; }
.gpe-signin.fit .gpe-signin-body { overflow-y: auto; }
.gpe-itch-file { display: flex; align-items: center; gap: 8px; align-self: stretch; text-align: left; cursor: pointer; }
.gpe-itch-file span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gpe-itch-file input { margin: 2px 0 0; flex: none; accent-color: var(--gpe-accent, #d9822b); }
.gpe-itch-file small { opacity: .6; white-space: nowrap; }
.gpe-itch-folder { display: flex; align-items: center; justify-content: space-between; gap: 10px; align-self: stretch; }
.gpe-itch-folder span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; opacity: .7; }
.gpe-signin-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 14px; border-top: 1px solid rgba(255,255,255,.08); font-size: 12px; }
.gpe-signin-foot span { opacity: .6; }
.gpe-signin-ways { display: grid; gap: 10px; width: 100%; }
.gpe-signin-way { display: flex; align-items: center; gap: 14px; width: 100%; padding: 14px 16px; border: 1px solid rgba(255,255,255,.1); border-radius: 8px; background: rgba(255,255,255,.04); color: inherit; font: inherit; text-align: left; cursor: pointer; transition: background .15s ease, border-color .15s ease; }
.gpe-signin-way:hover:not(:disabled), .gpe-signin-way:focus-visible { outline: none; background: rgba(255,255,255,.09); border-color: var(--gpe-accent); }
.gpe-signin-way:disabled { opacity: .5; cursor: default; }
.gpe-signin-way.main { border-color: var(--gpe-accent); background: color-mix(in srgb, var(--gpe-accent) 14%, transparent); }
.gpe-signin-way svg { flex: none; width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; opacity: .85; }
.gpe-signin-way span { display: grid; gap: 2px; min-width: 0; }
.gpe-signin-way b { font-size: 14px; }
.gpe-signin-way small { font-size: 12px; opacity: .65; }
.gpe-signin-steps { margin: 0; padding-left: 20px; text-align: left; line-height: 1.5; display: flex; flex-direction: column; gap: 8px; }
.gpe-signin-paste { box-sizing: border-box; width: 100%; padding: 9px 12px; font-size: 13px; look: field; }
.gpe-signin-row { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.gpe-signin-ring { width: 36px; height: 36px; border-radius: 50%; border: 3px solid rgba(255,255,255,.12); border-top-color: var(--gpe-accent); animation: gpe-signin-spin 1s linear infinite; }
@keyframes gpe-signin-spin { to { transform: rotate(360deg); } }
.gpe-signin-tick { width: 52px; height: 52px; border-radius: 50%; display: grid; place-items: center; font-size: 28px; color: var(--gpe-good, #59bf40); background: rgba(89,191,64,.15); }
.gpe-acct { display: flex; flex-direction: column; }
.gpe-acct-row { display: flex; align-items: center; gap: 14px; padding: 9px 12px; border-bottom: 1px solid rgba(255,255,255,.06); }
.gpe-acct-logo { width: 30px; height: 30px; flex: none; display: grid; place-items: center; border-radius: 6px; font-weight: 700; background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.12); }
.gpe-acct-text { flex: 1; min-width: 0; }
.gpe-acct-name { font-size: 13px; font-weight: 500; }
.gpe-acct-name em { font-style: normal; font-size: 12px; margin-left: 8px; }
.gpe-acct-name em.ok { color: var(--gpe-good, #59bf40); }
.gpe-acct-name em.warn { color: var(--gpe-warn, #e5b449); }
.gpe-acct-help { font-size: 12px; opacity: .6; line-height: 1.35; margin-top: 1px; }
.gpe-acct-note { font-size: 12px; opacity: .55; line-height: 1.4; padding: 9px 12px; }
.gpe-setup { width: min(780px, 100%); height: min(88vh, 900px); }
.gpe-setup-top { display: flex; align-items: center; gap: 12px; padding: 12px 16px; border-bottom: 1px solid rgba(255,255,255,.08); }
.gpe-setup-brand { font-weight: 600; font-size: 16px; }
.gpe-setup-body { flex: 1; min-height: 0; overflow: auto; padding: 14px 18px 6px; }
.gpe-setup-intro { font-size: 13px; line-height: 1.5; opacity: .8; margin: 0 0 14px; }
.gpe-dg { width: min(620px, 100%); height: auto; max-height: 92%; }
.gpe-dg .gpe-setup-body { padding: 22px 24px 24px; text-align: center; }
.gpe-dg-h { margin: 0 0 6px; font-size: 18px; font-weight: 700; color: #fff; text-wrap: balance; }
.gpe-dg-p { margin: 0 auto 12px; max-width: 46ch; font-size: 13px; line-height: 1.5; color: rgba(255,255,255,.72); text-wrap: pretty; }
.gpe-dg-row { display: flex; justify-content: center; gap: 8px; margin-top: 18px; }
.gpe-dg-row .gpe-btn { white-space: nowrap; }
.gpe-dg-n { display: flex; justify-content: center; gap: 26px; margin: 14px 0 16px; font-size: 12px; color: rgba(255,255,255,.62); font-variant-numeric: tabular-nums; }
.gpe-dg-n b { display: block; font-size: 22px; line-height: 1.15; color: #fff; }
.gpe-dg-n .w b { color: var(--gpe-warn, #f2c87a); }
.gpe-dg-n .f b { color: var(--gpe-bad, #f09a96); }
.gpe-dg-box { padding: 10px 14px; border-radius: 6px; background: rgba(255,255,255,.045); border: 1px solid rgba(255,255,255,.08); font-size: 12px; line-height: 1.5; color: rgba(255,255,255,.78); overflow-wrap: anywhere; }
.gpe-dg-box + .gpe-dg-box { margin-top: 8px; }
.gpe-dg-box b { color: #fff; font-weight: 600; }
.gpe-dg-path { user-select: text; cursor: text; }
.gpe-dg-path span { display: block; color: rgba(255,255,255,.6); }
.gpe-dg-list { text-align: left; max-height: 210px; overflow: auto; }
.gpe-dg-list div + div { margin-top: 5px; }
.gpe-belt { position: relative; display: block; width: 100%; overflow: hidden; pointer-events: none; -webkit-mask: linear-gradient(90deg, transparent, #000 16%, #000 84%, transparent); mask: linear-gradient(90deg, transparent, #000 16%, #000 84%, transparent); animation: gpe-belt-in .3s ease-out; }
.gpe-belt::after { content: ''; position: absolute; left: 50%; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: var(--gpe-accent); }
.gpe-belt-run { display: flex; width: max-content; animation: gpe-belt linear infinite; will-change: transform; }
.gpe-belt-run > span { flex: none; }
.gpe-dg .gpe-papers { height: 92px; margin: 0 0 14px; container-type: inline-size; -webkit-mask: linear-gradient(90deg, #000 70%, transparent); mask: linear-gradient(90deg, #000 70%, transparent); }
.gpe-papers::after { left: 0; top: 14px; bottom: 14px; margin: 0; }
.gpe-papers > .gpe-belt-run { align-items: center; height: 100%; }
.gpe-papers i { display: block; animation: gpe-belt-bob 1.9s ease-in-out infinite alternate; }
.gpe-paper { position: absolute; left: -36px; top: 50%; margin-top: -16px; opacity: 0; animation: gpe-throw 13s linear infinite; }
.gpe-paper > i { animation: gpe-tumble 13s linear infinite; }
.gpe-papers svg { display: block; width: 100%; height: auto; fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; opacity: .8; }
@keyframes gpe-belt { from { transform: translateX(-50%); } to { transform: none; } }
@keyframes gpe-throw { 0% { transform: none; opacity: 0; animation-timing-function: cubic-bezier(.12,.6,.4,1); } 1% { opacity: .9; } 9% { opacity: .9; } 15%, 100% { transform: translateX(var(--far)); opacity: 0; } }
@keyframes gpe-tumble { 0% { transform: translateY(var(--y0)); animation-timing-function: ease-out; } 6% { transform: translateY(var(--up)) rotate(calc(var(--r) * .5)); animation-timing-function: ease-in; } 15%, 100% { transform: translateY(var(--y1)) rotate(var(--r)); } }
@keyframes gpe-belt-in { from { opacity: 0; } }
@keyframes gpe-belt-bob { from { transform: translateY(-4px) rotate(-6deg); } to { transform: translateY(4px) rotate(6deg); } }
@media (prefers-reduced-motion: reduce) { .gpe-belt, .gpe-belt * { animation: none !important; } }
.gpe-dg-bar { height: 8px; margin: 14px 0; border-radius: 4px; background: rgba(255,255,255,.12); overflow: hidden; }
.gpe-dg-bar i { display: block; height: 100%; background: var(--gpe-accent); transition: width .2s; }
.gpe-dg-last { min-height: 90px; font-size: 12px; line-height: 1.5; color: rgba(255,255,255,.72); }
.gpe-dg-at { display: none; font-size: 12px; font-variant-numeric: tabular-nums; color: rgba(255,255,255,.7); }
/* while a shop is tried in the open, the window shrinks to a strip in Steam's top bar: nothing can cover it there and it covers nothing */
.gpe-dg-dock { background: none !important; backdrop-filter: none !important; pointer-events: none; place-items: start center; padding: 4px; }
.gpe-dg-dock .gpe-dg { width: auto; }
.gpe-dg-dock .gpe-setup-top { padding: 5px 14px; border: 0; }
.gpe-dg-dock .gpe-setup-body, .gpe-dg-dock .gpe-emu-page-x { display: none; }
.gpe-dg-dock .gpe-dg-at { display: inline; }
.gpe-setup-block { margin: 0 0 16px; }
.gpe-setup-title { font-size: 11px; letter-spacing: 1px; text-transform: uppercase; opacity: .7; margin: 0 0 4px; }
.gpe-setup-hint { font-size: 12px; opacity: .55; margin: 0 0 6px; }
.gpe-setup-card { border: 1px solid rgba(255,255,255,.09); border-radius: 8px; background: rgba(255,255,255,.02); }
.gpe-setup-row { display: flex; align-items: center; gap: 16px; padding: 9px 12px; border-bottom: 1px solid rgba(255,255,255,.06); }
.gpe-setup-row:last-child { border-bottom: 0; }
.gpe-setup-label { flex: 1; min-width: 0; font-size: 13px; font-weight: 500; }
.gpe-setup-help { font-size: 12px; opacity: .6; font-weight: 400; line-height: 1.35; margin-top: 1px; }
.gpe-setup-ctl { flex: none; }
.gpe-setup-presets { display: flex; gap: 8px; padding: 10px 12px; }
.gpe-setup-preset { flex: 1; display: flex; flex-direction: column; gap: 2px; text-align: left; padding: 9px 12px; border-radius: 8px; border: 1px solid rgba(255,255,255,.12); background: transparent; color: inherit; cursor: pointer; transition: border-color .15s, background .15s; }
.gpe-setup-preset:hover { background: rgba(255,255,255,.04); }
.gpe-setup-preset span { font-size: 12px; opacity: .65; }
.gpe-setup-preset.on { border-color: var(--gpe-accent); background: rgba(255,255,255,.06); }
.gpe-setup-title { display: flex; align-items: center; gap: 8px; }
.gpe-setup-tag { padding: 1px 7px; border-radius: 4px; font-size: 11px; letter-spacing: .6px; background: rgba(255,255,255,.08); color: var(--gpe-accent); opacity: 1; }
.gpe-setup-fold { display: flex; align-items: center; gap: 8px; width: 100%; padding: 9px 12px; border: 0; border-top: 1px solid rgba(255,255,255,.06); background: none; color: inherit; font: inherit; font-size: 13px; font-weight: 500; text-align: left; cursor: pointer; transition: background .15s; }
.gpe-setup-fold:hover { background: rgba(255,255,255,.03); }
.gpe-setup-fold .gpe-setup-help { margin: 0 0 0 auto; }
.gpe-setup-chev { width: 14px; height: 14px; flex: none; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; opacity: .7; transition: transform .2s cubic-bezier(.3,.9,.3,1); }
.gpe-setup-fold[aria-expanded="true"] .gpe-setup-chev { transform: rotate(90deg); }
.gpe-setup-sub { border-top: 1px solid rgba(255,255,255,.06); background: rgba(0,0,0,.12); animation: gpe-setup-in .22s ease both; }
.gpe-setup-sub .gpe-setup-row { padding-left: 34px; }
@keyframes gpe-setup-in { from { opacity: 0; transform: translateY(-4px); } }
@media (prefers-reduced-motion: reduce) { .gpe-setup-sub { animation: none; } .gpe-setup-chev { transition: none; } }
.gpe-setup-bottom { display: flex; align-items: center; gap: 10px; padding: 10px 16px; border-top: 1px solid rgba(255,255,255,.08); }
.gpe-peek-label { display: inline-block; font-size: 12px; padding: 1px 9px; border-radius: 8px; border: 1px solid rgba(255,255,255,.18); opacity: .85; }
.gpe-peek-card.official .gpe-peek-label { color: var(--gpe-accent); border-color: var(--gpe-accent); opacity: 1; }
.gpe-peek-frame { position: relative; display: grid; place-items: center; overflow: hidden; border-radius: 4px; background: rgba(0,0,0,.45); border: 1px solid rgba(255,255,255,.08); }
.gpe-peek-frame img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; display: block; } /* pinned to the frame: in the grid a tall picture grew past it and was cut off */
.gpe-peek-frame.bare { background: radial-gradient(120% 120% at 50% 40%, #2b2d33, #17181b); }
.gpe-peek-frame.bare img { inset: 6%; width: 88%; height: 88%; }
.gpe-peek-top { display: flex; align-items: center; gap: 8px; height: 22px; margin-bottom: 6px; white-space: nowrap; }
.gpe-peek-top small { font-size: 12px; opacity: .65; overflow: hidden; text-overflow: ellipsis; }
.gpe-peek-top em { margin-left: auto; font-style: normal; font-size: 12px; opacity: .5; font-variant-numeric: tabular-nums; }
.gpe-peek-frame.empty { border-style: dashed; opacity: .7; }
.gpe-peek-frame span { font-size: 11px; opacity: .75; padding: 6px; text-align: center; }
.gpe-loadmore { display: flex; gap: 8px; justify-content: center; padding: 14px 0 4px; }
.gpe-loadmore-btn { min-width: 150px; transition: transform .15s ease, background .15s ease, border-color .15s ease; }
.gpe-loadmore-btn:active { transform: scale(.97); }
.gpe-loadmore-left { opacity: .6; margin-inline-start: 4px; font-weight: 400; }
@media (prefers-reduced-motion: reduce) { .gpe-rise, .gpe-fall { animation: none; } }
`;
}
const STATIC_CSS = STUDIO_CSS + STUDIO_V2_BASE + STUDIO_V2_EXTRA + SETTINGS_WINDOW_CSS + STORE_BROWSER_CSS;

// cheap content hash so an unchanged static stylesheet part is hashed once
const STATIC_STYLE_VERSION = (() => {
	let h = 5381;
	for (let i = 0; i < STATIC_CSS.length; i++) h = ((h << 5) + h + STATIC_CSS.charCodeAt(i)) | 0;
	return String(h);
})();


/**
 * Steam puts every box of the column into a wrapper, and some themes paint and space that one (Zehn). Its class has no name to look it up by, so it is
 * the one all of Steam's boxes in the column share.
 */
function wearWrapper(host: HTMLElement, col: Element, tries = 6): void {
	host.dataset.gpeBox = '';
	if (breaks.wrapper) return;
	const kids = Array.from(col.children).filter((e) => e.classList.length && !e.classList.contains('gpe-host') && !e.hasAttribute('data-gpe-order'));
	const [first, ...rest] = kids;
	const shared = first ? Array.from(first.classList).filter((c) => /^[\w-]{10,}-$/.test(c) && rest.every((e) => e.classList.contains(c))) : [];
	if (shared.length && rest.length) host.classList.add(...shared);
	else if (tries && host.isConnected) setTimeout(() => wearWrapper(host, col, tries - 1), 250);
}

/**
 * Inserts a section into the right column above the native sections (Notes /
 * Screenshots ...). Our own hosts sort among themselves by `order` (lower =
 * higher up): the Links box is 0, Friends who play 0.5, Achievements 1. From COLUMN_END on they stand below the native ones.
 */
export const COLUMN_END = 50;
export function mountInRightColumn(o: Omit<MountOptions, 'order'> & { order?: number }) {
	const { doc, marker, appid, render, order = 0 } = o;
	sweepDetached();
	ensureStyles(doc);
	Millennium.findElement(doc, steamSel('columns', 'RightColumn'), 5000)
		.then((nodes) => {
			if (getCurrentAppid() !== appid) return;
			nodes.forEach((col) => {
				const existing = col.querySelector(`:scope > [${marker}]`);
				if (existing) {
					if (existing.getAttribute('data-appid') === String(appid)) return;
					unmountHost(existing);
				}
				const host = doc.createElement('div');
				host.setAttribute(marker, 'true');
				host.setAttribute('data-appid', String(appid));
				host.setAttribute('data-gpe-order', String(order));
				host.className = 'gpe-host';
				const all = Array.from(col.querySelectorAll(':scope > [data-gpe-order]'));
				const ours = all.filter((el) => Number(el.getAttribute('data-gpe-order')) < COLUMN_END === order < COLUMN_END); // those above Steam's sections, or those below
				const later = ours.find((el) => Number(el.getAttribute('data-gpe-order')) > order);
				const lastEarlier = ours.length ? ours[ours.length - 1] : null;
				if (later) col.insertBefore(host, later);
				else if (lastEarlier) col.insertBefore(host, lastEarlier.nextSibling);
				else col.insertBefore(host, order < COLUMN_END ? col.firstChild : null);
				wearWrapper(host, col);
				const root = createRoot(host);
				roots.set(host, root);
				keepHost(host, appid, () => mountInRightColumn(o));
				root.render(render());
			});
		})
		.catch((e: unknown) => console.warn(`[GamePageEnhancer] mount ${marker}: .RightColumn not found: ${String(e)}`));
}

/**
 * The full class string of a NATIVE section header (e.g. the right column's
 * "Notes"), copied verbatim at render time. Our "Links"/"News" headers looked
 * bolder than native because the `Reset` class (an h2 style reset) has no
 * resolvable CSS-module key -- only its hash exists in the DOM -- so a header
 * we assembled ourselves got the browser's default bold h2. Copying a real
 * header's classes sidesteps resolving it. null when no native header is on
 * the page (callers fall back to the assembled classes).
 */
export function getNativeHeaderClass(): string | null {
	const doc = getLibraryDocument();
	const headers = Array.from(doc.querySelectorAll('h2' + steamSel('header', 'SectionHeader')));
	const native = headers.find((h) => !h.closest('.gpe-host'));
	return native ? native.className : null;
}

/**
 * Class names for the native expandable "game info" panel (the one the info
 * button under the play bar opens: portrait, description, developer /
 * publisher / release date, feature list). Markup and rules copied from the
 * real DOM dump + steamui CSS (2026-10-07): outer `AppGameInfoContainer`
 * (overflow hidden, animates `height`; children are scaled 0.5 until it also
 * carries `AppDetailsExpanded`) > `Container` > `InnerContainer` (a 4-area
 * grid: portrait / desc / stats / features).
 */
export type AboutClasses = Record<
	| 'AppGameInfoContainer'
	| 'AppDetailsExpanded'
	| 'Container'
	| 'InnerContainer'
	| 'Portrait'
	| 'PortraitImage'
	| 'Description'
	| 'SectionContainer'
	| 'GameDescription'
	| 'Stats'
	| 'AssociationList'
	| 'Label'
	| 'Association'
	| 'Name'
	| 'Release'
	| 'Date'
	| 'FeaturesList'
	| 'GameInfoShadow'
	| 'Glassy',
	string
>;

export function getAboutClasses(): AboutClasses {
	const inner = getSteamBag('gameInfoInner');
	const outer = getSteamBag('gameInfoOuter');
	const gimg = getSteamBag('gimg');
	const bags = [inner, outer, gimg];
	const names: Array<keyof AboutClasses> = [
		'AppGameInfoContainer',
		'AppDetailsExpanded',
		'Container',
		'InnerContainer',
		'Portrait',
		'PortraitImage',
		'Description',
		'SectionContainer',
		'GameDescription',
		'Stats',
		'AssociationList',
		'Label',
		'Association',
		'Name',
		'Release',
		'Date',
		'FeaturesList',
		'GameInfoShadow',
		'Glassy',
	];
	const out = {} as AboutClasses;
	for (const n of names) out[n] = pair(bags, n);
	return out;
}

/**
 * Hashed classes of the library list's row state (`Installed` / `Uninstalled`):
 * the skin colours uninstalled rows through the hashed one, and the literal name
 * sits next to it in the markup, so both are needed (null when unresolvable --
 * callers then fall back to reading them off a live row).
 */
export function getGameListStateClasses(): { Installed: string; Uninstalled: string } | null {
	const bag = getSteamBag('gameList');
	return bag?.Installed && bag?.Uninstalled ? { Installed: bag.Installed, Uninstalled: bag.Uninstalled } : null;
}
