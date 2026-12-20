import { ensureStyles, getLibraryDocument } from './dom';
import { getMissingShortcuts, onInstallStatus } from './libraryList';
import { isShortcutApp } from './matchStore';
import { applyLogoBox, getLogoBox } from './logoPosition';
import { getCurrentAppid, onNavigate } from './pageWatcher';
import { getDimMissing, getHeaderBoost, getHeaderBoostEnabled, getHideNativeNotice, getLogoDefault, getLogoScale, getOwnLogo } from './prefs';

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

/** Recomputes every flag for the open page (call after a preference or the install state changed). */
export function updatePageFlags(appid: number | null = getCurrentAppid()) {
	const doc = getLibraryDocument();
	ensureStyles(doc);
	const root = doc.documentElement;
	const shortcut = !!appid && isShortcutApp(appid);
	flag(root, 'data-gpe-ns', shortcut);
	flag(root, 'data-gpe-hide-notice', shortcut && getHideNativeNotice());
	flag(root, 'data-gpe-hdr', shortcut && getHeaderBoostEnabled());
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
	root.style.setProperty('--gpe-hdr-k', String(Math.max(-1, Math.min(1, getHeaderBoost() / 100))));
}

export function startPageFlags() {
	window.addEventListener('gpe-logo-changed', () => updatePageFlags());
	onNavigate((appid) => updatePageFlags(appid));
	onInstallStatus(() => updatePageFlags());
}
