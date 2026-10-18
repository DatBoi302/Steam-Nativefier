import { getLibraryDocument } from './dom';

/**
 * A game's own logo position and size, kept by this plugin (the per-game logo editor, `logoEditor.tsx`).
 *
 * Steam's native "Adjust logo" knows only five anchors (bottom / upper left, centre, upper / bottom centre) and a size in percent: no right
 * edge, no free offset. So the position is saved here as the logo's box in percent of the hero region (`.BoxSizerValidRegion`) and applied
 * with a stylesheet rule keyed on `html[data-gpe-logo-pos]` (dom.ts) that beats Steam's inline left / top / width / height; Steam's own
 * saved position is never touched. The logo is centred inside its box (object-position 50% 50%), so the box IS the logo's area.
 */

export type Rect = { l: number; t: number; w: number; h: number };
/** `l t w h`: where Steam's logo box goes (percent of the header); `v`: the visible art inside it, which is what the editor shows and moves. */
export type LogoBox = Rect & { v?: Rect };

const KEY = 'gpe-logo-pos-v1';

function all(): Record<string, LogoBox> {
	try {
		const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}');
		return raw && typeof raw === 'object' ? raw : {};
	} catch {
		return {};
	}
}

const rectOk = (x: Rect) => !!x && [x.l, x.t, x.w, x.h].every((n) => typeof n === 'number' && isFinite(n)) && x.w > 1 && x.h > 1 && x.w <= 400 && x.h <= 400;
const valid = (b: unknown): b is LogoBox => rectOk(b as Rect) && (!(b as LogoBox).v || rectOk((b as LogoBox).v as Rect));

export function getLogoBox(appid: number): LogoBox | null {
	const b = all()[String(appid)];
	return valid(b) ? b : null;
}

export function setLogoBox(appid: number, box: LogoBox | null) {
	const m = all();
	if (box) m[String(appid)] = box;
	else delete m[String(appid)];
	setTimeout(() => window.dispatchEvent(new Event('gpe-logo-changed')), 0); // the default size may apply (again)
	try {
		localStorage.setItem(KEY, JSON.stringify(m));
	} catch (e) {
		console.warn('[GamePageEnhancer] could not save the logo position: ' + String(e));
	}
	applyLogoBox(appid);
}

export const customLogoCount = (): number => Object.keys(all()).length;

/** Puts a box on the open page (null: Steam's own position). Used live by the editor while dragging. */
export function showLogoBox(box: LogoBox | null) {
	const root = getLibraryDocument().documentElement;
	if (!box) {
		root.removeAttribute('data-gpe-logo-pos');
		return;
	}
	root.removeAttribute('data-gpe-logo-k');
	const f = (n: number) => `${Math.round(n * 1000) / 1000}%`;
	root.style.setProperty('--gpe-logo-l', f(box.l));
	root.style.setProperty('--gpe-logo-t', f(box.t));
	root.style.setProperty('--gpe-logo-w', f(box.w));
	root.style.setProperty('--gpe-logo-h', f(box.h));
	root.setAttribute('data-gpe-logo-pos', '1');
}

/** The saved position of `appid` (or Steam's own) on the open page. Called from the router's callback together with the other page flags. */
export function applyLogoBox(appid: number | null) {
	showLogoBox(appid ? getLogoBox(appid) : null);
}
