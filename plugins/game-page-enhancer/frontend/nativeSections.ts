import { getLibraryDocument } from './dom';
import { steamPart } from './steamParts';
import { steamSel } from './steamSelectors';

/**
 * Steam's right/left column sections on a game page come from the page class's `GetSections()` (a class method; its name is not
 * minified). For a non-Steam shortcut it returns only ["nonsteam", "notes", "screenshots"]. This module owns the one wrapper around
 * it: a feature that has put its data into Steam's stores asks for its section here, the wrapper adds the name for that shortcut,
 * and Steam draws the section with its own components. If the method is gone the wrapper is never installed and every feature
 * falls back to our own UI.
 */

export const SHORTCUT_MIN = 0x80000000;
const VERSION = 2; // bumped when the wrapper changes, so a hot reload replaces an older one

type Provider = (appid: number, page: any) => boolean;
const providers = new Map<string, Provider>();
const pages = new Map<number, any>(); // the shortcut page component last rendered (one entry)
let broken = '';

export const sectionsBroken = () => broken;

/** `wanted` runs inside Steam's render: it must be cheap, must not throw anything away and must never re-render synchronously. */
export function provideSection(name: string, wanted: Provider) {
	providers.set(name, wanted);
}

const pagePart = steamPart('game page sections', 'sections the plugin adds to game pages (achievements, game info, summary)', (e) => typeof e?.prototype?.GetSections === 'function' && typeof e.prototype.render === 'function');
export function patchSections(): boolean {
	if (broken) return false;
	try {
		const Page = pagePart();
		const proto = Page?.prototype;
		if (!proto) {
			broken = 'no GetSections on the app page';
			console.log('[GamePageEnhancer] sections: ' + broken);
			return false;
		}
		if (proto.__gpeSectionsPatched === VERSION && proto.GetSections.__gpeProviders === providers) return true;
		const orig = proto.__gpeOrigSections ?? proto.GetSections; // a hot reload wraps Steam's own method again, never our previous wrapper
		proto.__gpeOrigSections = orig;
		const wrapper: any = function (this: any, overview: any, details: any) {
			const r = orig.call(this, overview, details);
			try {
				const id = Number(overview?.appid);
				if (id >= SHORTCUT_MIN && r instanceof Set) {
					pages.clear(); // only the page on screen is ever re-rendered; no old page is kept alive
					pages.set(id, this);
					const extra: string[] = [];
					providers.forEach((wanted, name) => {
						try {
							if (!r.has(name) && wanted(id, this)) extra.push(name);
						} catch {
							/* that section stays Steam's way */
						}
					});
					if (extra.length) {
						// the same Set while nothing changed (Steam memoizes it too; a new Set each render re-renders the columns)
						const memo: Set<string> | undefined = this.__gpeSections;
						if (memo && memo.size === r.size + extra.length && [...r, ...extra].every((x) => memo.has(x))) return memo;
						return (this.__gpeSections = new Set([...r, ...extra]));
					}
				}
			} catch {
				/* Steam's own answer */
			}
			return r;
		};
		wrapper.__gpeProviders = providers;
		proto.GetSections = wrapper;
		proto.__gpeSectionsPatched = VERSION;
		return true;
	} catch (e) {
		broken = 'patch threw: ' + String(e);
		console.log('[GamePageEnhancer] sections: ' + broken);
		return false;
	}
}

/** The app page component showing this game: remembered by the wrapper, else found from the page's DOM (a page rendered before the wrapper). */
export function pageOf(appid: number): any {
	const known = pages.get(appid);
	if (known && Number(known.props?.overview?.appid) === appid) return known;
	const doc = getLibraryDocument();
	for (const el of Array.from(doc.querySelectorAll(`${steamSel('appMain', 'AppDetailsMain')}, ${steamSel('overview', 'AppDetailsOverviewPanel')}, ${steamSel('overview', 'PlayBar')}`)).slice(0, 40)) {
		const key = Object.keys(el).find((k) => k.startsWith('__reactFiber'));
		let f = key ? (el as any)[key] : null;
		for (let i = 0; f && i < 80; i++, f = f.return) {
			const inst = f.stateNode;
			if (inst && typeof inst.GetSections === 'function' && Number(inst.props?.overview?.appid) === appid) {
				pages.clear();
				pages.set(appid, inst);
				return inst;
			}
		}
	}
	return undefined;
}

export function rerenderPage(appid: number) {
	try {
		pageOf(appid)?.forceUpdate?.();
	} catch {
		/* page gone */
	}
}
