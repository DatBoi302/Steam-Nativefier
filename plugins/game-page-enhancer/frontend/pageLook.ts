/**
 * How Steam's game page looks in the theme that is on, for the small page in the settings: its section titles, boxes, Play button, links row and our
 * links, read from the real page each time one is open and kept per theme. The small page then wears it (`--pg-*`, extra.css); no theme is known by name.
 * Before any page was open in a theme, the colours of our own windows stand in.
 */
import { breaks } from './diag/breaks';
import { dress } from './steamLook';
import { steamSel } from './steamSelectors';

const KEY = 'gpe-page-look2';
localStorage.removeItem('gpe-page-look'); // up to 2026-12-29 it could hold the blue Install button as Play
const KEEP = 8;

const load = (): Record<string, string> => {
	try {
		const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
		return v && typeof v === 'object' ? v : {};
	} catch {
		return {};
	}
};

/** Short name for a theme with its options: the words our own windows got from it. */
const nameOf = (words: string): string => {
	let h = 0;
	for (let i = 0; i < words.length; i++) h = (Math.imul(h, 31) + words.charCodeAt(i)) | 0;
	return String(h >>> 0);
};

/** The parts of the open page the small one copies. Exported for the check. */
export function pageParts(doc: Document): Record<'title' | 'box' | 'play' | 'row' | 'link', HTMLElement | null> {
	const main = doc.querySelector<HTMLElement>(steamSel('appMain', 'AppDetailsMain'));
	const seen = (e: HTMLElement): boolean => e.offsetHeight > 12 && e.offsetWidth > 30;
	const all = (sel: string): HTMLElement[] => (main ? Array.from(main.querySelectorAll<HTMLElement>(sel)).filter(seen) : []);
	const cols = steamSel('columns', 'ColumnContainer');
	const box = steamSel('section', 'AppDetailsSectionContainer');
	const row = all(steamSel('links', 'LinksSectionBody')).find((e) => !e.closest('.gpe-host'))?.closest<HTMLElement>(box) ?? null;
	return {
		title: all(`${cols} ${steamSel('header', 'LabelText')}`)[0] ?? null,
		box: all(`${cols} ${box}`).find((e) => e.offsetHeight > 20) ?? null,
		play: all(`${steamSel('playBtn', 'PlayButtonContainer')} ${steamSel('playBtn', 'PlayButton')}`)[0] ?? null,
		row,
		link: all('.gpe-grid > .gpe-cell > * > *')[0] ?? null,
	};
}

/** Has this element a fill of its own? */
const filled = (e: Element): boolean => {
	const s = e.ownerDocument.defaultView!.getComputedStyle(e);
	return s.backgroundImage !== 'none' || !/^rgba\(.*, 0\)$|transparent/.test(s.backgroundColor);
};

/** The element that carries a box's fill: Steam's box, or in some themes (Zehn) the wrapper Steam puts round each one. */
function plateOf(box: HTMLElement): HTMLElement {
	const col = [steamSel('columns', 'RightColumn'), steamSel('columns', 'LeftColumn'), steamSel('columns', 'ColumnContainer')].join(', ');
	for (let e: HTMLElement | null = box; e && !e.matches(col); e = e.parentElement) if (filled(e)) return e;
	return box;
}

/** The button is green only for a game that can be started: blue says Install, grey that the game is gone. */
export const canPlay = (play: Element): boolean => breaks.playblue || (!!play.closest(steamSel('playBtn', 'Green')) && !play.ownerDocument.documentElement.hasAttribute('data-gpe-missing-page'));

/** `before`: what was read last in this theme, for what this page does not show. */
function readPage(doc: Document, before: string): string {
	const w = doc.defaultView!;
	const p = pageParts(doc);
	const out: string[] = [];
	for (const k of ['box', 'play', 'row', 'link'] as const) {
		const e = k === 'box' && p.box ? plateOf(p.box) : p[k];
		if (k === 'play' && (!e || !canPlay(e))) {
			out.push(...before.split('; ').filter((s) => s.startsWith('--pg-play')));
			continue;
		}
		if (!e) continue;
		if (k === 'box' && e !== p.box) {
			// the page behind the plates: elsewhere it is told from the box itself
			let under: Element | null = e.parentElement;
			while (under && !/^(rgb\(|color\([^/]*\)$)/.test(w.getComputedStyle(under).backgroundColor)) under = under.parentElement;
			if (under) out.push(`--pg-ground: ${w.getComputedStyle(under).backgroundColor}`);
		}
		const d = dress(w.getComputedStyle(e));
		// the writing has a colour of its own, further in
		let ink: Element = e;
		while ((k === 'play' || k === 'link') && ink.lastElementChild && !(ink.lastElementChild instanceof (w as any).SVGElement)) ink = ink.lastElementChild;
		out.push(`--pg-${k}: ${d.fill}; --pg-${k}-ew: ${d.edge[0]}; --pg-${k}-es: ${d.edge[1]}; --pg-${k}-ec: ${d.edge[2]}; --pg-${k}-corner: ${d.corner}; --pg-${k}-shadow: ${d.shadow}; --pg-${k}-ink: ${w.getComputedStyle(ink).color}`);
	}
	if (p.title) {
		const s = w.getComputedStyle(p.title);
		out.push(`--pg-title: ${s.color}; --pg-title-weight: ${s.fontWeight}; --pg-title-caps: ${s.textTransform}; --pg-title-gap: ${(parseFloat(s.letterSpacing) || 0) / (parseFloat(s.fontSize) || 14)}em`);
	}
	return p.box && p.title ? out.join('; ').replace(/[{}]/g, '') : '';
}

/** The words for the small page. `theme`: what our windows wear now. */
export function pageLook(doc: Document, theme: string): string {
	if (breaks.pagelook) return '';
	const all = load();
	const name = nameOf(theme);
	const now = readPage(doc, all[name] ?? '');
	if (now && now !== all[name]) {
		delete all[name];
		all[name] = now;
		const keys = Object.keys(all);
		for (const k of keys.slice(0, Math.max(0, keys.length - KEEP))) delete all[k];
		// not kept is no harm: it is read again on the next page
		try {
			localStorage.setItem(KEY, JSON.stringify(all));
		} catch {
			/* full */
		}
	}
	return now || (all[name] ?? '');
}
