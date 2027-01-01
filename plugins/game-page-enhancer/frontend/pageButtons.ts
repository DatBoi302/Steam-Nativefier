import { breaks } from './diag/breaks';
import { getLibraryDocument } from './dom';
import { findByLabel } from './steamText';
import { heroImage, openHeroEditor } from './heroEditor';
import { openLogoEditor } from './logoEditor';
import { onAppPage } from './pageWatcher';
import { getRow } from './emulators';
import { showEmulatorSection } from './emulatorMount';
import { getCurrentAppid } from './pageWatcher';
import { requestPageSettings } from './pageSettingsStore';
import { isShortcutApp } from './matchStore';
import { getOwnLogo, getTidyButtons, inScope, playbarFor } from './prefs';
import { openSgdbBrowser, openStylizer } from './sgdbBrowser';
import { gameLabel, getOverride } from './matchStore';
import { steamSel, steamSelectorEpoch } from './steamSelectors';
import { timed } from './pageCost';

/**
 * The button row on a game page (right of the play bar): our fold-all and About buttons, the heart, Steam's Manage gear and
 * whatever other plugins add (SteamGridDB's "SG", Collections+'s "C+", both cloned from the gear's container).
 *
 * "Tidy" mode (default on) puts the row in a fixed order -- fold all, About, favourite, then the Manage gear -- and tucks
 * the other plugins' buttons away: they stay in the DOM (their own click handlers keep working) as zero-width, invisible
 * items beside the gear, and appear as entries in the Manage menu instead, which clicks the hidden button. Their buttons
 * are found by the class names those plugins give them, so a plugin that is not installed simply adds nothing.
 */

const STYLE_ID = 'gpe-tidy-styles';
const STYLE_VERSION = '4';
const ATTR = 'data-gpe-tidy';

type Tucked = { selector: string; label: string; order: number };

const TUCKED: Tucked[] = [
	{ selector: '.easygrid-button', label: 'SteamGridDB', order: 2 },
	{ selector: '.coll-plus-app-button', label: 'Collections+', order: 3 },
];

const infoSel = () => `${steamSel('playbar', 'MenuButton')}:not([data-gpe-fromstore]):has(.SVGIcon_Information, ${steamSel('playbar', 'InfoIcon')})`;

function buildTidyCss(): string {
	const row = `html[${ATTR}] ${steamSel('playbar', 'AppButtonsContainer')}`;
	const fav = steamSel('playbar', 'FavoriteButton');
	const gear = steamSel('playbar', 'MenuButtonContainer');
	return `
${row} > [data-gpe-fromstore] { order: -5; margin-inline-end: var(--gpe-fold-gap, 0px) !important; }
${row} > [data-gpe-collapse-all] { order: -4; margin-inline-end: var(--gpe-fold-gap, 0px) !important; }
${row} > [data-gpe-info], ${row} > ${infoSel()} { order: -3; margin-inline-end: var(--gpe-info-gap, 0px) !important; }
${row} > ${fav} { order: -2; margin-inline-end: var(--gpe-heart-gap, 0px) !important; }
${row} > ${gear} { order: 1; }
${TUCKED.map((t) => `${row} > ${t.selector}`).join(',\n')} { flex: 0 0 0 !important; width: 0 !important; min-width: 0 !important; margin: 0 !important; padding: 0 !important; overflow: hidden !important; opacity: 0 !important; pointer-events: none !important; }
${TUCKED.map((t) => `${row} > ${t.selector} { order: ${t.order}; }`).join('\n')}
`;
}

/**
 * Hover life for the page's round buttons (any page, independent of the tidy layout): the Manage gear turns and swells, the
 * favourite heart beats, the About "i" does a vertical flip. Selectors resolve Steam's CSS modules at runtime with literal fallbacks.
 */
const HOVER_ID = 'gpe-button-hover-6';
function buildHoverCss(): string {
	const ctn = steamSel('playbar', 'AppButtonsContainer');
	const gear = steamSel('playbar', 'MenuButtonContainer');
	const btn = steamSel('playbar', 'MenuButton');
	const fav = steamSel('playbar', 'FavoriteButton');
	const faved = steamSel('playbar', 'Favorited');
	const info = infoSel();
	return `
${ctn} ${gear} ${btn} > svg, ${ctn} ${fav} > svg { transition: transform .3s ease-in-out; }
${ctn} ${gear} ${btn}:hover > svg { transform: scale(1.15) rotate(50deg); }
@keyframes gpeHeartbeat { 0% { transform: scale(1); } 25% { transform: scale(1.2); } 45% { transform: scale(1.3); } 65% { transform: scale(1.2); } 85% { transform: scale(1.1); } 100% { transform: scale(1); } }
${ctn} ${fav}:hover > svg { animation: gpeHeartbeat 1s infinite; }
${ctn} [data-gpe-info] svg, ${ctn} ${info} svg { transition: transform .55s cubic-bezier(.3,.8,.3,1); }
${ctn} [data-gpe-fromstore] svg { transition: transform .3s ease-in-out; }
${ctn} [data-gpe-fromstore]:hover svg { transform: scale(1.15); }
${ctn} [data-gpe-info] { display: flex !important; } /* a theme's "hide the info buttons" rule matches ours too */
${ctn}[data-gpe-glyph] > [data-gpe-collapse-all]::before { content: none !important; }
${ctn} > [data-gpe-fromstore]::before { content: none !important; }
${ctn} > [data-gpe-fromstore] svg.gpe-fs { display: block !important; background: none !important; mask: none !important; -webkit-mask: none !important; visibility: visible !important; opacity: 1 !important; width: 22px !important; height: 22px !important; flex: none; color: var(--gpe-btn-ink, rgba(255,255,255,.55)) !important; }
${ctn} > [data-gpe-fromstore] svg.gpe-fs path { display: inline !important; visibility: visible !important; opacity: 1 !important; fill: currentColor !important; }
${ctn}[data-gpe-glyph] > [data-gpe-info]::before { content: "\\e8f2" !important; }
${ctn}[data-gpe-glyph] > ${fav}::before { content: "\\ee69" !important; }
${ctn}[data-gpe-glyph] > ${fav}${faved}::before { content: "\\ee68" !important; color: #67b3ff; }
${ctn} [data-gpe-info] svg > circle:not(.I) { fill: none !important; } /* a theme that fills every svg shape turns the outline ring into a grey disc */ /* some themes swap the icons of the round buttons for a font and hide every svg in them */
${ctn} [data-gpe-info]:hover svg, ${ctn} ${info}:hover svg { transform: rotateX(360deg); }
/* themes that swap the icons for a font glyph on ::before (the svg is hidden): the same life on the glyph; a ::before without content does nothing on the others */
${ctn} ${gear} ${btn}::before, ${ctn} ${fav}::before { transition: transform .3s ease-in-out; }
${ctn} ${gear} ${btn}:hover::before { transform: scale(1.15) rotate(50deg); }
${ctn} ${fav}:hover::before { animation: gpeHeartbeat 1s infinite; }
@media (prefers-reduced-motion: reduce) { ${ctn} ${btn} > svg, ${ctn} ${fav} > svg { transition: none; transform: none !important; animation: none !important; } }
`;
}

function ensureHoverStyle(doc: Document) {
	let style = doc.getElementById(HOVER_ID) as HTMLStyleElement | null;
	if (!style) {
		style = doc.createElement('style');
		style.id = HOVER_ID;
		doc.head.appendChild(style);
	}
	const css = buildHoverCss();
	const ver = String(steamSelectorEpoch());
	if (style.getAttribute('data-v') === ver) return;
	style.setAttribute('data-v', ver);
	style.textContent = css;
}

/** The tidy layout is on and applies to the kind of page that is open (Steam game / non-Steam game). */
function tidyActive(): boolean {
	if (!getTidyButtons()) return false;
	const appid = getCurrentAppid();
	const shortcut = appid !== null && appid !== undefined && isShortcutApp(appid);
	return playbarFor(shortcut) && inScope('tidy', shortcut, appid);
}

/** A value on the whole window makes Steam style every element again (40 ms on a big library): written only when it is another one. */
function setRoot(root: HTMLElement, name: string, value: string) {
	if (root.style.getPropertyValue(name) === value) return;
	if (value) root.style.setProperty(name, value);
	else root.style.removeProperty(name);
}

/** The drawn fold icon has the ink of Steam's icons beside it, whatever the theme gave them. */
export function fixInk(doc: Document) {
	const ctn = steamSel('playbar', 'AppButtonsContainer');
	const w = doc.defaultView;
	const btn = Array.from(doc.querySelectorAll<HTMLElement>(`${ctn} ${steamSel('playbar', 'MenuButton')}:not([data-gpe-collapse-all], [data-gpe-info], [data-gpe-fromstore], ${steamSel('playbar', 'Favorited')})`)).find((b) => b.offsetWidth > 0 && !b.matches(':hover'));
	if (!btn || !w) return;
	setRoot(doc.documentElement, '--gpe-btn-ink', breaks.foldink ? '' : iconInk(btn, w));
}
/** What the icon of a button is drawn with: the fill of its shape, its line, or (a theme with an icon font) the writing before it. */
export function iconInk(btn: HTMLElement, w: Window): string {
	const svg = btn.querySelector('svg');
	if (!svg || !svg.getBoundingClientRect().width || w.getComputedStyle(svg).visibility === 'hidden') return w.getComputedStyle(btn, '::before').color;
	const shape = w.getComputedStyle(svg.querySelector('path, circle, rect, polygon') ?? svg);
	const own = w.getComputedStyle(svg);
	const c = [shape.fill, shape.stroke].find((x) => x && x !== 'none' && !/, 0\)$/.test(x)) ?? own.color;
	return Number(own.opacity) < 1 ? `color-mix(in srgb, ${c} ${Math.round(Number(own.opacity) * 100)}%, transparent)` : c;
}

/**
 * Steam spaces its round buttons with a margin on each one except the last, and the heart is the last native child: once the tidy layout moves it in front of the
 * gear it keeps a zero margin and touches the gear (on most themes). The gap between the "i" and the heart is measured and the heart gets the same distance to the gear.
 */
function fixHeartGap(doc: Document) {
	const names = ['--gpe-heart-gap', '--gpe-fold-gap', '--gpe-info-gap'];
	const now = rowLook(doc);
	if (now && now === evenAs) return; // the buttons stand as they stood after the last measuring: nothing to do, and measuring restyles the page
	const found = tidyActive() ? heartGaps(doc, names) : {};
	if (found) for (const n of names) setRoot(doc.documentElement, n, found[n] ?? '');
	evenAs = rowLook(doc);
}

let evenAs = '';
/** Where the round buttons stand, seen from the first one. Only reads. '' = no row on the screen. */
function rowLook(doc: Document): string {
	for (const row of Array.from(doc.querySelectorAll<HTMLElement>(steamSel('playbar', 'AppButtonsContainer')))) {
		const at = Array.from(row.children).map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
		if (at.length > 1) return `${tidyActive()} ${breaks.foldgap} ` + at.map((r) => `${Math.round(r.left - at[0].left)}+${Math.round(r.width)}`).join(' ');
	}
	return '';
}

/** The gaps the buttons need; null when there is no row to measure (then the ones in use stay, so the next page opens with them). */
function heartGaps(doc: Document, names: string[]): Record<string, string> | null {
	for (const row of Array.from(doc.querySelectorAll<HTMLElement>(steamSel('playbar', 'AppButtonsContainer')))) {
		const info = row.querySelector(`[data-gpe-info], ${infoSel()}`);
		const heart = row.querySelector(steamSel('playbar', 'FavoriteButton'));
		const gear = row.querySelector(steamSel('playbar', 'MenuButtonContainer'));
		if (!info || !heart || !gear) continue;
		// measured as if there were no gaps of ours, on this row alone (`initial`: the CSS falls back to its own value)
		for (const n of names) row.style.setProperty(n, 'initial');
		const a = info.getBoundingClientRect();
		const h = heart.getBoundingClientRect();
		const g = gear.getBoundingClientRect();
		for (const n of names) row.style.removeProperty(n);
		if (!h.width || !g.width || !a.width) continue; // the hidden copy of the bar
		const rtl = doc.defaultView?.getComputedStyle(row).direction === 'rtl';
		const toHeart = rtl ? a.left - h.right : h.left - a.right;
		const toGear = rtl ? h.left - g.right : g.left - h.right;
		// only a plain row of neighbouring buttons: a theme that lays the row out its own way (far apart, overlapping) is left alone
		if (toHeart < -1 || toHeart > 24 || toGear < -1 || toGear > 24) return {};
		const gaps: Record<string, string> = {};
		const rowGap = breaks.foldgap ? 0 : parseFloat(doc.defaultView?.getComputedStyle(row).columnGap ?? '') || 0; // a theme that spaces the row itself (SpaceTheme): only what is missing is added
		// one even gap between every button: Steam's own "i" can sit flush against the heart (native game pages), then all of them get 8 px
		const want = Math.max(toHeart, 8);
		if (toHeart < want - 1) gaps['--gpe-info-gap'] = `${Math.round(want - toHeart)}px`;
		// the fold button's margin is ours alone (!important in CSS; it may still be animating in when measured), so it simply gets the same gap
		if (row.querySelector('[data-gpe-collapse-all]')) gaps['--gpe-fold-gap'] = `${Math.round(Math.max(0, want - rowGap))}px`;
		if (toGear < want - 1) gaps['--gpe-heart-gap'] = `${Math.round(want - toGear)}px`;
		return gaps;
	}
	return null;
}

/**
 * Fluenty swaps the round buttons' icons for a font and hands each button its glyph by its POSITION (`:nth-child`, counted over every child of the row,
 * other plugins' buttons included): our "fold all" and "About" buttons, sitting between the native ones, shift that count (the heart ended up blank, the
 * star glyph landed on our button, the controller glyph on the heart). On such a row ours go to the END, and the three icons that matter get their glyph
 * by name instead of by position (code points from the theme's own rules).
 */
function fixGlyphThemes(doc: Document) {
	for (const row of Array.from(doc.querySelectorAll(steamSel('playbar', 'AppButtonsContainer')))) {
		const heart = row.querySelector(steamSel('playbar', 'FavoriteButton'));
		const svg = heart?.querySelector('svg');
		if (!heart || !svg) continue;
		const glyphs = /FluentSystemIcons/i.test(doc.defaultView?.getComputedStyle(heart).fontFamily ?? '') && doc.defaultView?.getComputedStyle(svg).display === 'none';
		if (!glyphs) {
			row.removeAttribute('data-gpe-glyph');
			continue;
		}
		row.setAttribute('data-gpe-glyph', '1');
		for (const ours of Array.from(row.querySelectorAll(':scope > [data-gpe-info], :scope > [data-gpe-collapse-all]'))) {
			if (ours.nextElementSibling) row.appendChild(ours);
		}
	}
}

/** Applies (or removes) the tidy layout on the library window; called at start-up, on every page and when the setting changes. */
export function applyTidyButtons() {
	const doc = getLibraryDocument();
	if (!doc?.documentElement) return;
	ensureHoverStyle(doc);
	if (tidyActive()) {
		let style = doc.getElementById(STYLE_ID) as HTMLStyleElement | null;
		if (!style) {
			style = doc.createElement('style');
			style.id = STYLE_ID;
			doc.head.appendChild(style);
		}
		const css = buildTidyCss();
		const ver = `${STYLE_VERSION}:${steamSelectorEpoch()}`;
		if (style.getAttribute('data-v') !== ver) {
			style.setAttribute('data-v', ver);
			style.textContent = css;
		}
		doc.documentElement.setAttribute(ATTR, '1');
	} else {
		doc.documentElement.removeAttribute(ATTR);
	}
}

const settle = (doc: Document) => doc?.documentElement && timed('play bar buttons', () => (fixGlyphThemes(doc), fixHeartGap(doc), fixInk(doc)));

/** The setting changed for the page that is open: only the buttons move, nothing else on the page is touched. */
export function tidyNow() {
	applyTidyButtons();
	settle(getLibraryDocument());
}

export function startPageButtons() {
	applyTidyButtons();
	onAppPage(() => {
		applyTidyButtons();
		const doc = getLibraryDocument();
		const on = getCurrentAppid();
		// the play bar is built a moment after the page opens
		for (const ms of [500, 1800, 4000]) setTimeout(() => getCurrentAppid() === on && settle(doc), ms); // a page that was left has nothing to settle: the next one asks for itself
	});
}

const ITEM_ATTR = 'data-gpe-tucked';

/**
 * Adds "Page Settings…" (opens this plugin's panel under the Links widget) and the tucked buttons to a Manage menu opened from the page's gear: after our "Open save location" item, else after
 * "Browse local files", else at the end. `closeMenu` dismisses the menu before the hidden button is clicked.
 */
export function decorateManageMenu(menu: Element, doc: Document, closeMenu: () => void) {
	const done = Array.from(menu.querySelectorAll(`[${ITEM_ATTR}]`));
	if (done.length) return addTucked(menu, doc, done[done.length - 1], closeMenu); // another plugin's button can arrive after the menu was opened
	const items = Array.from(menu.querySelectorAll(steamSel('ctxMenu', 'contextMenuItem')));
	// a Steam game that is not installed has only "Hide this game" and "Mark as Private"
	// after our own lines there (nativeMenu.tsx), else after Steam's
	const ours = Array.from(menu.querySelectorAll('[data-gpe-native-menu=files], [data-gpe-native-menu=saves]')).pop();
	let anchor: Element | undefined = (ours && items.find((i) => i.contains(ours))) ?? menu.querySelector('[data-gpe-savemenu]') ?? findByLabel(items, 'browseLocalFiles') ?? findByLabel(items, 'desktopShortcut') ?? findByLabel(items, 'hideGame');
	// only the Manage sub-menu has those: the top-level menu and the Add to / Remove from sub-menus are left alone
	if (!anchor) return;
	if (doc.querySelector('[data-gpe-burger]')) {
		const own = anchor.cloneNode(false) as HTMLElement;
		own.setAttribute(ITEM_ATTR, 'page-settings');
		own.textContent = 'Page settings';
		own.addEventListener('click', () => {
			closeMenu();
			setTimeout(requestPageSettings, 60);
		});
		anchor.after(own);
		anchor = own;
	}
	const appid = getCurrentAppid();
	const realId = appid ? (isShortcutApp(appid) ? getOverride(appid) : appid) : undefined;
	// when Steam's own menu code drew these two (nativeMenu.tsx), no second copy in Manage
	if (appid && (realId || isShortcutApp(appid)) && !doc.querySelector('[data-gpe-native-menu]')) {
		const real = realId ?? 0; // a game without a Steam match is browsed by its name
		const sg = anchor.cloneNode(false) as HTMLElement;
		sg.setAttribute(ITEM_ATTR, 'sgdb');
		sg.textContent = 'Browse SteamGridDB';
		sg.addEventListener('click', () => {
			closeMenu();
			setTimeout(() => openSgdbBrowser({ appid, real, name: gameLabel(appid, real), native: !isShortcutApp(appid), slot: 'capsule' }), 60);
		});
		anchor.after(sg);
		anchor = sg;
		const sty = anchor.cloneNode(false) as HTMLElement;
		sty.setAttribute(ITEM_ATTR, 'stylize');
		sty.textContent = 'Stylize capsule';
		sty.addEventListener('click', () => {
			closeMenu();
			setTimeout(() => openStylizer({ appid, real, name: gameLabel(appid, real), native: !isShortcutApp(appid) }), 60);
		});
		anchor.after(sty);
		anchor = sty;
	}
	if (appid && getOwnLogo() && !doc.querySelector('[data-gpe-native-menu]') && doc.querySelector(steamSel('topCap', 'BoxSizerValidRegion'))) {
		const logo = anchor.cloneNode(false) as HTMLElement;
		logo.setAttribute(ITEM_ATTR, 'logo');
		logo.textContent = 'Adjust logo';
		logo.addEventListener('click', () => {
			closeMenu();
			setTimeout(() => openLogoEditor(appid), 60);
		});
		anchor.after(logo);
		anchor = logo;
	}
	if (appid && !doc.querySelector('[data-gpe-native-menu]') && heroImage()) {
		const hero = anchor.cloneNode(false) as HTMLElement;
		hero.setAttribute(ITEM_ATTR, 'hero');
		hero.textContent = 'Adjust header';
		hero.addEventListener('click', () => {
			closeMenu();
			setTimeout(() => openHeroEditor(appid), 60);
		});
		anchor.after(hero);
		anchor = hero;
	}
	if (appid && getRow(appid)?.installs.length && doc.querySelector('[data-gpe-emu]')) {
		const emu = anchor.cloneNode(false) as HTMLElement;
		emu.setAttribute(ITEM_ATTR, 'emulator');
		emu.textContent = 'Steam emulator settings';
		emu.addEventListener('click', () => {
			closeMenu();
			setTimeout(showEmulatorSection, 60);
		});
		anchor.after(emu);
		anchor = emu;
	}
	addTucked(menu, doc, anchor, closeMenu);
}

/** The buttons of other plugins that the tidy play bar put away. */
function addTucked(menu: Element, doc: Document, anchor: Element, closeMenu: () => void) {
	const ctnSel = steamSel('playbar', 'AppButtonsContainer');
	for (const t of tidyActive() ? TUCKED : []) {
		if (menu.querySelector(`[${ITEM_ATTR}="${t.selector}"]`) || !doc.querySelector(`${ctnSel} > ${t.selector}`)) continue;
		const item = anchor.cloneNode(false) as HTMLElement;
		item.setAttribute(ITEM_ATTR, t.selector);
		item.textContent = t.label;
		item.addEventListener('click', () => {
			closeMenu();
			// the menu has to be gone first: SteamGridDB's own menu is anchored to its (hidden) button
			setTimeout(() => (doc.querySelector(`${ctnSel} > ${t.selector}`) as HTMLElement | null)?.click(), 60);
		});
		anchor.after(item);
		anchor = item;
	}
}

/**
 * Steam's right-click menu on the page header (the logo and the hero share it): "Clear Custom Background / Clear Custom Logo / Adjust
 * Logo Position". Adds "Adjust Logo…" (our editor, unless switched off; Steam's own item only has five anchor positions, so it is tucked away while ours
 * can run) and "Browse SteamGridDB…", opened on the Logo tab when the click was on the logo, else on Hero.
 */
export function decorateArtMenu(menu: Element, doc: Document, at: { x?: number; y?: number }, closeMenu: () => void) {
	if (menu.querySelector(`[${ITEM_ATTR}]`)) return;
	const list = Array.from(menu.querySelectorAll(steamSel('ctxMenu', 'contextMenuItem'))) as HTMLElement[];
	// a click on the logo also offers Steam's "Adjust Logo Position"; one on the hero only the two "Clear Custom ..." items
	const native = findByLabel(list, 'adjustLogo');
	const base = native ?? list[list.length - 1];
	const appid = getCurrentAppid();
	if (!base || !appid || !findByLabel(list, 'clearBackground', 'clearLogo', 'setBackground', 'setLogo')) return; // a game without custom art offers "Set Custom ..." instead of "Clear Custom ..."
	const shortcut = isShortcutApp(appid);
	const real = (shortcut ? getOverride(appid) : appid) ?? 0;
	const regionSel = steamSel('topCap', 'BoxSizerValidRegion');
	const logoImg = doc.querySelector(`${regionSel} img${steamSel('topCap', 'TitleLogo')}, ${regionSel} ${steamSel('topCap', 'BoxSizer')} img`) as HTMLElement | null;
	let anchor: HTMLElement = base;
	const add = (key: string, label: string, run: () => void) => {
		const item = base.cloneNode(false) as HTMLElement;
		item.setAttribute(ITEM_ATTR, key);
		item.textContent = label;
		item.addEventListener('click', () => {
			(globalThis as any).__gpeMenuClick = key;
			closeMenu();
			setTimeout(run, 60);
		});
		anchor.after(item);
		anchor = item;
	};
	const ownLogo = getOwnLogo();
	if (logoImg && ownLogo) {
		add('art-logo', 'Adjust Logo', () => void openLogoEditor(appid));
	}
	if (heroImage()) add('art-hero', 'Adjust Header', () => void openHeroEditor(appid));
	if (real || shortcut) {
		const r = logoImg?.getBoundingClientRect();
		const onLogo = !!r && at.x !== undefined && at.y !== undefined && at.x >= r.left && at.x <= r.right && at.y >= r.top && at.y <= r.bottom;
		add('art-sgdb', 'Browse SteamGridDB', () => openSgdbBrowser({ appid, real, name: gameLabel(appid, real), native: !shortcut, slot: onLogo ? 'logo' : 'hero' }));
	}
	// hidden last: the clones above would inherit the inline style
	if (logoImg && native && ownLogo) native.style.display = 'none';
}

/**
 * Right-click on a capsule of the library (grid / Recent Games) or on a list row: adds "Browse SteamGridDB…" to the Manage sub-menu of Steam's game
 * menu, opened on the tab of the picture that was clicked (`wide` for a Recent Games capsule, `capsule` for the vertical ones and the list). A
 * non-Steam game without a Steam match is searched on SteamGridDB by its name.
 */
export function decorateGridMenu(menu: Element, appid: number, slot: 'capsule' | 'wide', closeMenu: () => void) {
	if (menu.querySelector(`[${ITEM_ATTR}="grid-sgdb"]`)) return;
	const items = Array.from(menu.querySelectorAll(steamSel('ctxMenu', 'contextMenuItem')));
	// only the Manage sub-menu has these: the top-level menu is left alone
	const anchor = menu.querySelector('[data-gpe-savemenu]') ?? findByLabel(items, 'browseLocalFiles') ?? findByLabel(items, 'desktopShortcut');
	if (!anchor) return;
	const shortcut = isShortcutApp(appid);
	const real = (shortcut ? getOverride(appid) : appid) ?? 0;
	if (!real && !shortcut) return;
	const item = anchor.cloneNode(false) as HTMLElement;
	item.setAttribute(ITEM_ATTR, 'grid-sgdb');
	item.textContent = 'Browse SteamGridDB';
	item.addEventListener('click', () => {
		closeMenu();
		setTimeout(() => openSgdbBrowser({ appid, real, name: gameLabel(appid, real), native: !shortcut, slot }), 60);
	});
	anchor.after(item);
	const sty = anchor.cloneNode(false) as HTMLElement;
	sty.setAttribute(ITEM_ATTR, 'grid-stylize');
	sty.textContent = 'Stylize capsule';
	sty.addEventListener('click', () => {
		closeMenu();
		setTimeout(() => openStylizer({ appid, real, name: gameLabel(appid, real), native: !shortcut }), 60);
	});
	item.after(sty);
}
