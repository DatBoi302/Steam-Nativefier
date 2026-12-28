import { breaks } from './diag/breaks';
import { ensureStyles, getLibraryDocument } from './dom';
import { getMissingShortcuts, onInstallStatus } from './libraryList';
import { isShortcutApp } from './matchStore';
import { applyLogoBox, getLogoBox } from './logoPosition';
import { steamClass, steamSel } from './steamSelectors';
import { getCurrentAppid, onNavigate } from './pageWatcher';
import { getDimMissing, getHeaderPct, getHeaderWho, getHideNativeNotice, getLogoDefault, getLogoScale, getNonSteamWidgets, getOwnLogo } from './prefs';

/**
 * Page-level switches as attributes on `<html>` of the library window:
 *
 *   data-gpe-ns            the open page is a non-Steam game
 *   data-gpe-hide-notice   ... and Steam's "information is unavailable" box should be hidden
 *   data-gpe-hdr           ... and the taller artwork header is on (--gpe-hdr-k = how tall)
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

/**
 * The header of a game page as Steam and the theme make it, without us: a Steam game's height, that of a non-Steam game (24vw), and the most it may be.
 * Steam stops at 320px and some themes lift that, so it is read from an empty header out of sight.
 */
export function headerSizes(doc: Document): { steam: number; plain: number; cap: number } {
	const real = doc.querySelector(steamSel('topCap', 'TopCapsule'));
	const e = doc.createElement('div');
	e.className = real?.className ?? steamClass('topCap', 'TopCapsule'); // a theme may give the header another height by its other classes or by what it stands in
	e.setAttribute('data-gpe-probe', '');
	e.style.cssText = 'position:fixed!important;left:-4000px!important;top:0!important;width:900px;height:var(--header-height,24vw)!important;visibility:hidden!important;pointer-events:none!important;transition:none!important;animation:none!important';
	// the height the open page's header was given, however the theme picked it
	const said = real && doc.defaultView!.getComputedStyle(real).getPropertyValue('--header-height').trim();
	if (said) e.style.setProperty('--header-height', said, 'important');
	(real?.parentElement ?? doc.body).appendChild(e);
	try {
		const max = doc.defaultView!.getComputedStyle(e).maxHeight;
		const cap = max.endsWith('px') ? parseFloat(max) : 99999;
		const plain = Math.min(doc.defaultView!.innerWidth * 0.24, cap);
		return { steam: e.getBoundingClientRect().height || plain, plain, cap };
	} finally {
		e.remove();
	}
}

/** Recomputes every flag for the open page (call after a preference or the install state changed). */
export function updatePageFlags(appid: number | null = getCurrentAppid()) {
	const doc = getLibraryDocument();
	ensureStyles(doc);
	const root = doc.documentElement;
	const shortcut = !!appid && isShortcutApp(appid);
	flag(root, 'data-gpe-ns', shortcut);
	flag(root, 'data-gpe-hide-notice', shortcut && getHideNativeNotice() && getNonSteamWidgets());
	const who = getHeaderWho();
	const pct = getHeaderPct();
	// a Steam game's own header is 100 %: nothing to do there
	const header = !!appid && (who === 'all' || who === (shortcut ? 'nonsteam' : 'steam')) && (shortcut || pct !== 100);
	if (header) root.style.setProperty('--gpe-hdr-cap', breaks.hdrcap ? '320px' : `${headerSizes(doc).cap}px`);
	flag(root, 'data-gpe-hdr', header);
	flag(root, 'data-gpe-logo-scale', getLogoScale());
	flag(root, 'data-gpe-missing-page', shortcut && getDimMissing() && getMissingShortcuts().has(appid as number));
	const ownLogo = getOwnLogo();
	applyLogoBox(ownLogo ? appid : null);
	// the default size of custom logos: only on a page that has no logo position of its own (that one already is the size the user wants)
	const k = appid ? getLogoDefault(shortcut ? 'nonsteam' : 'steam') : 0;
	if (k > 0 && !(ownLogo && appid && getLogoBox(appid))) {
		root.style.setProperty('--gpe-logo-k', String(k));
		root.setAttribute('data-gpe-logo-k', '1');
	} else root.removeAttribute('data-gpe-logo-k');
	root.style.setProperty('--gpe-hdr-k', String(pct / 100));
}

export function startPageFlags() {
	window.addEventListener('gpe-logo-changed', () => updatePageFlags());
	onNavigate((appid) => updatePageFlags(appid));
	onInstallStatus(() => updatePageFlags());
}
