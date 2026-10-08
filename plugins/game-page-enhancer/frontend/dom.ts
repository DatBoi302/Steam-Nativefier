import { Millennium, findClassModule } from 'millennium';
import { createRoot, type Root } from 'react-dom/client';
import type { ReactNode } from 'react';
import { getCurrentAppid } from './pageWatcher';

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

type ClassBag = Record<string, string>;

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

const moduleCache = new Map<string, ClassBag>();

/**
 * Resolve a CSS-module class bag by the keys it exports (hashes change every
 * Steam build, key names don't). Only successful lookups are cached, so a
 * lookup that ran before the module loaded is retried next time.
 */
function findBag(id: string, keys: string[]): ClassBag | undefined {
	const cached = moduleCache.get(id);
	if (cached) return cached;
	const bag = findClassModule((m: Record<string, string>) => keys.every((k) => m?.[k])) as ClassBag | undefined;
	if (bag) moduleCache.set(id, bag);
	return bag;
}

/** `hash literalName` pair, exactly like native markup; literal-only if the hash couldn't be resolved. */
function pair(bags: Array<ClassBag | undefined>, name: string): string {
	for (const b of bags) {
		if (b?.[name]) return `${b[name]} ${name}`;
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
	const section = findBag('section', ['AppDetailsSection', 'AppDetailsSectionContainer', 'RightColumnSection', 'Body']);
	const links = findBag('links', ['LinksSection', 'LinksSectionBody', 'Anchor']);
	const header = findBag('header', ['SectionHeader', 'LabelText']);
	const button = findBag('button', ['AppDetailsButton']);
	const dialog = findBag('dialog', ['DialogButton', '_DialogLayout']);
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
		Button: [
			pair([button], 'AppDetailsButton'),
			pair([dialog], 'DialogButton'),
			pair([dialog], '_DialogLayout'),
			pair([dialog], 'Second'),
		].join(' '),
	};
	if (!loggedClasses && section && links) {
		loggedClasses = true;
		// One-time diagnostic for theming problems: compare these against the
		// hashes the installed theme targets (e.g. Anchor `DY4_wSF8...`, Link `_1b6LYW...`).
		console.log(
			'[GamePageEnhancer] resolved classes: ' +
				JSON.stringify({ section: !!section, links: !!links, header: !!header, button: !!button, dialog: !!dialog, ...out }),
		);
	}
	return out;
}

const roots = new WeakMap<Element, Root>();

function unmountHost(host: Element) {
	try {
		roots.get(host)?.unmount();
	} catch (e) {
		console.warn('[GamePageEnhancer] unmount failed: ' + String(e));
	}
	roots.delete(host);
	host.remove();
}

/** Removes every injected host with this marker from the document (e.g. before re-injecting after a settings change). */
export function removeHosts(doc: Document, marker: string) {
	doc.querySelectorAll(`[${marker}]`).forEach(unmountHost);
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
export function mountRowBeforeColumns({ doc, marker, appid, order, render, hostClass, onHost }: MountOptions) {
	ensureStyles(doc);
	Millennium.findElement(doc, '.ColumnContainer', 5000)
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
				onHost?.(host);
				const root = createRoot(host);
				roots.set(host, root);
				root.render(render());
			});
		})
		.catch((e: unknown) => console.warn(`[GamePageEnhancer] mount ${marker}: .ColumnContainer not found: ${String(e)}`));
}

/** Appends a section to the end of the left column (where the native "news/updates" content lives on a real game's page). */
export function mountInLeftColumn({ doc, marker, appid, render, order = 0 }: Omit<MountOptions, 'order'> & { order?: number }) {
	ensureStyles(doc);
	Millennium.findElement(doc, '.LeftColumn', 5000)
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
				const root = createRoot(host);
				roots.set(host, root);
				root.render(render());
			});
		})
		.catch((e: unknown) => console.warn(`[GamePageEnhancer] mount ${marker}: .LeftColumn not found: ${String(e)}`));
}

/**
 * Styles injected once into the library document. `data-gpe-nonsteam="hide"`
 * (set on `.ColumnContainer` of a non-Steam page) hides Steam's own "detailed
 * information ... is unavailable because it is a non-Steam game" box in the
 * left column -- our mock sections replace it. Everything else is layout for
 * our own sections.
 */
export function ensureStyles(doc: Document) {
	let style = doc.getElementById('gpe-styles') as HTMLStyleElement | null;
	if (!style) {
		style = doc.createElement('style');
		style.id = 'gpe-styles';
		doc.head.appendChild(style);
	}
	// always (re)written: after a plugin hot-reload the document survives, and stale CSS would too
	style.textContent = `
		html { --gpe-accent: var(--minimal_dark_color, var(--SystemAccentColor, #df600c)); }
		[data-gpe-nonsteam="hide"] .LeftColumn > .AppDetailsSection { display: none !important; }
		.gpe-host { display: flow-root; min-width: 0; font-size: 13px; }
		.gpe-grid { display: grid; grid-template-columns: repeat(var(--gpe-cols, 3), minmax(0, 1fr)); gap: 6px; }
		.gpe-grid .gpe-cell > div { width: 100%; box-sizing: border-box; }
		.gpe-muted { opacity: 0.6; }
		.gpe-row { display: flex; align-items: center; gap: 8px; margin: 6px 0; }
		.gpe-input { box-sizing: border-box; width: 100%; min-width: 0; height: 30px; padding: 0 9px; border-radius: 3px; border: 1px solid rgba(255,255,255,0.10); background: rgba(0,0,0,0.35); color: inherit; font: inherit; transition: border-color .15s, background-color .15s, box-shadow .15s; }
		.gpe-input::placeholder { color: inherit; opacity: .38; }
		.gpe-input:hover { border-color: rgba(255,255,255,0.28); background: rgba(0,0,0,0.45); }
		.gpe-input:focus { outline: none; border-color: var(--gpe-accent); background: rgba(0,0,0,0.55); box-shadow: 0 0 0 1px var(--gpe-accent); }
		.gpe-btn { box-sizing: border-box; flex: none; height: 30px; padding: 0 14px; border-radius: 3px; border: 1px solid rgba(255,255,255,0.13); background: rgba(255,255,255,0.05); color: inherit; font: inherit; font-size: 12px; letter-spacing: .3px; cursor: pointer; white-space: nowrap; transition: background-color .15s, border-color .15s, transform .08s, opacity .15s; }
		.gpe-btn:hover { background: rgba(255,255,255,0.14); border-color: var(--gpe-accent); }
		.gpe-btn:active { transform: translateY(1px); background: rgba(255,255,255,0.22); }
		.gpe-btn:disabled { opacity: .45; cursor: default; pointer-events: none; }
		.gpe-btn.primary { background: var(--gpe-accent); border-color: transparent; color: #fff; }
		.gpe-btn.primary:hover { filter: brightness(1.12); }
		.gpe-btn.ghost { background: transparent; border-color: transparent; opacity: .75; padding: 0 8px; }
		.gpe-btn.ghost:hover { opacity: 1; background: rgba(255,255,255,0.08); }
		.gpe-gear { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; padding: 0; border: none; border-radius: 4px; background: none; color: inherit; cursor: pointer; opacity: .55; transition: opacity .15s, background-color .15s; }
		.gpe-gear:hover { opacity: 1; background: rgba(255,255,255,0.1); }
		.gpe-gear svg { transition: transform .35s ease; }
		.gpe-gear.open { opacity: 1; }
		.gpe-gear.open svg { transform: rotate(90deg); }
		.gpe-collapse { display: grid; grid-template-rows: 0fr; opacity: 0; transition: grid-template-rows .28s ease, opacity .22s ease; }
		.gpe-collapse.open { grid-template-rows: 1fr; opacity: 1; }
		.gpe-collapse > div { overflow: hidden; min-height: 0; }
		.gpe-divider { height: 1px; margin: 10px 0; background: rgba(255,255,255,0.06); }
		.gpe-card { border: 1px solid rgba(255,255,255,0.07); border-radius: 4px; background: rgba(0,0,0,0.25); padding: 10px; }
		.gpe-chip { display: inline-block; padding: 1px 7px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.13); background: rgba(255,255,255,0.04); font-family: monospace; font-size: 11px; cursor: pointer; transition: background-color .15s, border-color .15s; }
		.gpe-chip:hover { background: rgba(255,255,255,0.14); border-color: var(--gpe-accent); }
		.gpe-toggle { display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.14); background: transparent; color: inherit; font: inherit; font-size: 12px; cursor: pointer; opacity: .6; transition: background-color .15s, border-color .15s, opacity .15s; }
		.gpe-toggle:hover { opacity: 1; border-color: var(--gpe-accent); }
		.gpe-toggle.on { opacity: 1; background: color-mix(in srgb, var(--gpe-accent) 35%, transparent); border-color: var(--gpe-accent); }
		.gpe-suggest { margin-top: 6px; border: 1px solid rgba(255,255,255,0.08); border-radius: 4px; background: rgba(0,0,0,0.3); overflow: hidden; }
		.gpe-suggest-row { display: flex; align-items: center; gap: 8px; padding: 5px 8px; cursor: pointer; border-bottom: 1px solid rgba(255,255,255,0.05); transition: background-color .12s; }
		.gpe-suggest-row:last-child { border-bottom: none; }
		.gpe-suggest-row:hover, .gpe-suggest-row:focus { outline: none; background: rgba(255,255,255,0.09); }
		.gpe-suggest-action { flex: none; font-size: 11px; letter-spacing: .4px; text-transform: uppercase; opacity: 0; color: var(--gpe-accent); transition: opacity .12s; }
		.gpe-suggest-row:hover .gpe-suggest-action, .gpe-suggest-row:focus .gpe-suggest-action { opacity: 1; }
		.gpe-news-item { background: rgba(0,0,0,0.18); }
		.gpe-news-item > div { border: 1px solid rgba(255,255,255,0.06) !important; }
		.gpe-news-item:hover > div { border-color: var(--gpe-accent) !important; }
		.gpe-collapse-pad { padding: 12px 6px 8px; }
		.gpe-btn.gpe-fade { opacity: 0; pointer-events: none; }
		.gpe-btn.gpe-fade.on { opacity: .8; pointer-events: auto; }
		.gpe-btn.gpe-fade.on:hover { opacity: 1; }
		[data-gpe-info] svg { opacity: .9; }
		[data-gpe-info].gpe-on { background: rgba(255,255,255,0.12); }
		.gpe-news-item { transition: transform .12s; }
		.gpe-news-item:hover { transform: translateX(2px); }
		.gpe-news-thumb { flex: none; width: 112px; height: 63px; object-fit: cover; border-radius: 3px; background: rgba(0,0,0,0.3); }
	`;
}

/** Marks a non-Steam page's column container so the CSS above can hide Steam's placeholder box. */
export function markNonSteamPage(doc: Document, appid: number, hideNotice: boolean) {
	Millennium.findElement(doc, '.ColumnContainer', 5000)
		.then((nodes) => {
			if (getCurrentAppid() !== appid) return;
			nodes.forEach((col) => col.setAttribute('data-gpe-nonsteam', hideNotice ? 'hide' : 'show'));
		})
		.catch(() => undefined);
}

/** Inserts a section as the FIRST child of the right column (above Notes / Screenshots), where native sections like Notes live. */
export function mountInRightColumn({ doc, marker, appid, render }: Omit<MountOptions, 'order'>) {
	ensureStyles(doc);
	Millennium.findElement(doc, '.RightColumn', 5000)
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
				col.insertBefore(host, col.firstChild);
				const root = createRoot(host);
				roots.set(host, root);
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
	const headers = Array.from(doc.querySelectorAll('h2.SectionHeader'));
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
	const inner = findBag('about-inner', ['GameDescription', 'Portrait', 'Stats', 'FeaturesList']);
	const outer = findBag('about-outer', ['AppGameInfoContainer', 'AppDetailsExpanded']);
	const bags = [inner, outer];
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
