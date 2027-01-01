import { breaks } from './diag/breaks';
import { ensureStyles, getLibraryDocument } from './dom';
import { getMissingShortcuts, onInstallStatus } from './libraryList';
import { isShortcutApp } from './matchStore';
import { applyHeroPos } from './heroPosition';
import { applyLogoBox, getLogoBox } from './logoPosition';
import { steamSel } from './steamSelectors';
import { timed } from './pageCost';
import { getCurrentAppid, onAppPage, onNavigate } from './pageWatcher';
import { getDimMissing, getHeaderPct, getHeaderWho, getHideNativeNotice, getLogoDefault, getLogoScale, getNonSteamWidgets, getOwnLogo } from './prefs';

/**
 * Page-level switches as attributes on `<html>` of the library window:
 *
 *   data-gpe-ns            the open page is a non-Steam game
 *   data-gpe-hide-notice   ... and Steam's "information is unavailable" box should be hidden
 *   data-gpe-hdr           ... and the taller artwork header is on (--gpe-hdr-h = how tall)
 *   data-gpe-logo-scale    the logo grows with the taller header (otherwise it keeps its size)
 *   data-gpe-missing-page  ... and its exe is gone (red, not-allowed Play button)
 *
 * They are set from the router's own history callback BEFORE Steam renders the new page, and
 * the CSS keyed on them (dom.ts) therefore applies from the first painted frame. Doing this per
 * element after the page had mounted (polling, waiting for the DOM) showed Steam's notice box and a
 * short header for a split second, then jumped when the rules arrived.
 */

function flag(root: HTMLElement, name: string, on: boolean) {
	if (on) root.setAttribute(name, '1');
	else root.removeAttribute(name);
}

/** The most Steam gives the header, px. */
const STEAM_MAX = 320;
/** What the theme gave the header last, per kind of page: used until the new page's own header is there. */
const known: { steam?: number; own?: number } = {};
const header = (doc: Document) => [...doc.querySelectorAll<HTMLElement>(steamSel('topCap', 'TopCapsule'))].find((e) => e.offsetWidth);
const guess = (doc: Document) => Math.min(doc.defaultView!.innerWidth * 0.3, STEAM_MAX);

/**
 * How high the header gets. Up to Steam's own height it is simply the percentage. A theme with a taller one has less room left, so there it grows
 * slower (150 % of 484px would be most of the window), but every step of the slider still does something.
 */
export function headerHeight(base: number, k: number, windowHeight: number): number {
	if (k <= 1) return base * k;
	return Math.min(base + Math.min(base, (STEAM_MAX * STEAM_MAX) / base) * (k - 1), Math.max(base, windowHeight * 0.8));
}

/** The header of a game page as Steam and the theme make it, without us, and that of a non-Steam game (24vw). */
export function headerSizes(doc: Document): { steam: number; plain: number } {
	const steam = known.steam ?? known.own ?? guess(doc);
	return { steam, plain: Math.min(doc.defaultView!.innerWidth * 0.24, steam) };
}

/** The wide pictures of the header, each with what it stands in up to the header. Never the logo: a wide one at the top would be blown up to fill it. */
export function pictures(e: HTMLElement): HTMLElement[][] {
	const top = e.getBoundingClientRect().top;
	const logo = steamSel('topCap', 'BoxSizerContainer');
	return [...e.querySelectorAll('img')]
		.filter((i) => (breaks.logofit || !i.closest(logo)) && i.offsetWidth > e.offsetWidth * 0.5 && Math.abs(i.getBoundingClientRect().top - top) < 24)
		.map((i) => {
			const chain: HTMLElement[] = [];
			for (let p: HTMLElement | null = i; p && p !== e; p = p.parentElement) chain.push(p);
			return chain;
		});
}

/**
 * Measures the open page's header without our rule and gives it the height that is set. Themes set that height in every way there is (a variable, a
 * fixed number, the height of the picture), so it is looked at and not worked out. Nothing of this is painted.
 */
export const fitHeader = (doc: Document = getLibraryDocument(), k = getHeaderPct() / 100): void => timed('page header', () => fit(doc, k));
/** What the last measuring depended on: the same header with the same pictures in the same window needs no second one. */
let fitted: { e: HTMLElement; of: string } | null = null;
const shape = (doc: Document, e: HTMLElement): string => {
	const logo = steamSel('topCap', 'BoxSizerContainer');
	const w = doc.defaultView!;
	return [getCurrentAppid(), w.innerWidth, w.innerHeight, getHeaderPct(), ...[...e.querySelectorAll('img')].filter((i) => !i.closest(logo)).map((i) => `${i.currentSrc} ${i.naturalHeight}`)].join('|');
};
/** The page has come, or a picture in it: measured only when that can change the answer. */
const fitIfNew = (doc: Document): void =>
	timed('page header', () => {
		const e = doc.documentElement.hasAttribute('data-gpe-hdr') ? header(doc) : undefined;
		if (e && (breaks.fitoften || fitted?.e !== e || fitted.of !== shape(doc, e)) && !knownAnswer(doc, e, getHeaderPct() / 100)) fit(doc, getHeaderPct() / 100);
	});
/**
 * What came out for a header like this one: same kind of page, window, style sheets and shape of pictures. Measuring makes Steam lay the whole page
 * out three times (20 ms of a page change), and the answer is nearly always the one of the page before. Only answers without a picture that
 * needs help are kept: those pictures have to be marked on each page.
 */
const answers = new Map<string, { base: number; height: string }>();
const sheet = (s: CSSStyleSheet): string => {
	if ((s.ownerNode as Element | null)?.id?.startsWith('gpe-')) return '';
	try {
		return `${s.href ?? ''} ${s.cssRules.length}`; // another theme, or an option of one
	} catch {
		return s.href ?? ''; // from another place: it may not be read
	}
};
const alike = (doc: Document, e: HTMLElement, k: number): string => {
	const logo = steamSel('topCap', 'BoxSizerContainer');
	const w = doc.defaultView!;
	const pics = [...e.querySelectorAll('img')].filter((i) => !i.closest(logo)).map((i) => `${i.naturalWidth}x${i.naturalHeight} ${i.className}`);
	return [doc.documentElement.hasAttribute('data-gpe-ns'), k, w.innerWidth, w.innerHeight, e.offsetWidth, e.className, doc.documentElement.className, doc.body.className, ...[...doc.styleSheets].map(sheet), ...pics].join('|');
};
/** For a check: what is kept for the open page, and what measuring says. Both in px, null = nothing is kept. */
export function headerAnswer(doc: Document = getLibraryDocument()): { kept: string | null; measured: string } | null {
	const e = doc.documentElement.hasAttribute('data-gpe-hdr') ? header(doc) : undefined;
	if (!e) return null;
	const k = getHeaderPct() / 100;
	const kept = answers.get(alike(doc, e, k))?.height ?? null;
	fit(doc, k);
	return { kept, measured: doc.documentElement.style.getPropertyValue('--gpe-hdr-h') };
}
function knownAnswer(doc: Document, e: HTMLElement, k: number): boolean {
	const a = breaks.fitoften ? undefined : answers.get(alike(doc, e, k));
	if (!a || e.querySelector('[data-gpe-hdr-fit]')) return false;
	fitted = { e, of: shape(doc, e) };
	const own = doc.documentElement.hasAttribute('data-gpe-ns');
	known[own ? 'own' : 'steam'] = a.base;
	setHeader(doc, own, k);
	doc.documentElement.style.setProperty('--gpe-hdr-h', a.height);
	return true;
}
function fit(doc: Document, k: number): void {
	const root = doc.documentElement;
	const e = root.hasAttribute('data-gpe-hdr') && !breaks.hdrcap ? header(doc) : undefined;
	if (!e) return;
	fitted = { e, of: shape(doc, e) };
	const like = alike(doc, e, k);
	let marked = false;
	const own = root.hasAttribute('data-gpe-ns');
	const inline = e.style.transition;
	const unset = !e.style.getPropertyValue('--header-height');
	for (const x of e.querySelectorAll('[data-gpe-hdr-fit]')) x.removeAttribute('data-gpe-hdr-fit');
	e.style.setProperty('transition', 'none', 'important');
	if (unset) e.style.setProperty('--header-height', '24vw');
	e.setAttribute('data-gpe-probe', '');
	const base = e.offsetHeight;
	const before = pictures(e).map((c) => [c, c[0].offsetHeight] as const);
	const room = e.parentElement!;
	const full = room.offsetHeight;
	e.removeAttribute('data-gpe-probe');
	if (unset) e.style.removeProperty('--header-height');
	// under 100px the picture it takes its height from is not there yet
	if (base >= 100) {
		known[own ? 'own' : 'steam'] = base;
		setHeader(doc, own, k);
		let now = e.offsetHeight;
		// a theme that nails the room of the header down as well puts the rest of the page at fixed places: a taller one would lie on the news
		if (Math.abs(now - base) > 2 && Math.abs(full - base) < 3 && room.offsetHeight === full) {
			doc.documentElement.style.setProperty('--gpe-hdr-h', `${base}px`);
			now = e.offsetHeight;
		}
		// a picture with a height of its own stays behind when the header changes
		for (const [chain, was] of before) {
			const late = was && Math.abs(chain[0].offsetHeight / now - was / base) > 0.05 * (was / base);
			const inside = Math.abs(now - base) > 2 && doc.defaultView!.getComputedStyle(chain[0]).objectFit === 'contain';
			if (late || inside) for (const x of chain) (x.setAttribute('data-gpe-hdr-fit', ''), (marked = true));
		}
		if (answers.size > 60) answers.clear();
		if (marked) answers.delete(like);
		else answers.set(like, { base, height: breaks.hdrkept ? '200px' : root.style.getPropertyValue('--gpe-hdr-h') });
	}
	void e.offsetHeight;
	e.style.removeProperty('transition');
	if (inline) e.style.transition = inline;
}

function setHeader(doc: Document, own: boolean, k = getHeaderPct() / 100) {
	const w = doc.defaultView!;
	const base = breaks.hdrcap ? STEAM_MAX : (known[own ? 'own' : 'steam'] ?? known.steam ?? known.own ?? guess(doc));
	const s = doc.documentElement.style;
	s.setProperty('--gpe-hdr-h', `${Math.round(headerHeight(base, k, w.innerHeight))}px`);
	s.setProperty('--gpe-hdr-base', `${Math.round(own ? Math.min(w.innerWidth * 0.24, base) : base)}px`);
}

function flagMissing(appid: number | null = getCurrentAppid()): void {
	flag(getLibraryDocument().documentElement, 'data-gpe-missing-page', !!appid && isShortcutApp(appid) && getDimMissing() && getMissingShortcuts().has(appid));
}

/** Recomputes every flag for the open page (call after a preference or the install state changed). */
export function updatePageFlags(appid: number | null = getCurrentAppid(), coming = false) {
	const doc = getLibraryDocument();
	ensureStyles(doc);
	const root = doc.documentElement;
	const shortcut = !!appid && isShortcutApp(appid);
	flag(root, 'data-gpe-ns', shortcut);
	flag(root, 'data-gpe-hide-notice', shortcut && getHideNativeNotice() && getNonSteamWidgets());
	const who = getHeaderWho();
	const pct = getHeaderPct();
	// a Steam game's own header is 100 %: nothing to do there
	const tall = !!appid && (who === 'all' || who === (shortcut ? 'nonsteam' : 'steam')) && (shortcut || pct !== 100);
	if (tall) setHeader(doc, shortcut);
	flag(root, 'data-gpe-hdr', tall);
	flag(root, 'data-gpe-logo-scale', getLogoScale());
	flagMissing(appid);
	const ownLogo = getOwnLogo();
	applyLogoBox(ownLogo ? appid : null);
	applyHeroPos(appid);
	// the default size of custom logos: only on a page that has no logo position of its own (that one already is the size the user wants)
	const k = appid ? getLogoDefault(shortcut ? 'nonsteam' : 'steam') : 0;
	if (k > 0 && !(ownLogo && appid && getLogoBox(appid))) {
		root.style.setProperty('--gpe-logo-k', String(k));
		root.setAttribute('data-gpe-logo-k', '1');
	} else root.removeAttribute('data-gpe-logo-k');
	// `coming`: the page that is left is still there, its header says nothing about the next one
	if (tall && !coming && appid === getCurrentAppid()) fitHeader(doc);
}

const followed = new WeakSet<Document>();
/** The header follows the window's size and its picture. Asked again on every page: a trip to Big Picture gives the library a new window. */
function followHeader(doc: Document): void {
	if (followed.has(doc) || !doc.defaultView) return;
	followed.add(doc);
	let due = 0;
	const again = () => {
		if (due || !doc.documentElement.hasAttribute('data-gpe-hdr')) return;
		due = doc.defaultView!.requestAnimationFrame(() => {
			due = 0;
			fitIfNew(doc);
		});
	};
	doc.defaultView.addEventListener('resize', again);
	// some themes take the header's height from its picture
	const loaded = (ev: Event) => (ev.target as HTMLElement)?.closest?.(steamSel('topCap', 'TopCapsule')) && again();
	doc.addEventListener('load', loaded, true);
}

export function startPageFlags() {
	window.addEventListener('gpe-logo-changed', () => updatePageFlags());
	onNavigate((appid, info) => updatePageFlags(appid, !info.refresh && !breaks.fitoften));
	onInstallStatus(() => (breaks.fitoften ? updatePageFlags() : flagMissing())); // told after every few games of the scan: nothing else here hangs on it
	onAppPage(() => (followHeader(getLibraryDocument()), fitIfNew(getLibraryDocument())));
	followHeader(getLibraryDocument());
}
