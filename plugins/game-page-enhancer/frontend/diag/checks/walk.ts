import { breaks } from '../breaks';
import { getLibraryDocument } from '../../dom';
import type { Ctx } from '../types';

/**
 * One walk through the settings window for every check that looks at its pages: do they draw, fit, stay put, open without a freeze, answer to hover?
 * Each of those checks used to walk through all pages by itself. A new check of that kind adds a `looker` here instead of a walk of its own.
 */

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** The hand-made settings pages: each must open and draw its own marker element. The window is closed again afterwards. */
const MARKERS: Array<[spec: string, marker: string, what: string]> = [
	['home.home', '.gw-hero', 'Overview hero'],
	['links.mylinks', '.gwl-row', 'My Links'],
	['layout.playbar', '.gwp-row', 'Play Bar'],
	['lib.games', '.gwy-bar', 'Your Games'],
	['lib.art', '.gwa-fr', 'Artwork'],
	['lib.sty', '.gws-hero', 'Stylizer'],
	['stores.games', '.gwd-bar', 'Add Games'],
	['stores.free', '.gwr .gs-seg', 'Free Games'],
	['stores.acc', '.gwc-card', 'Accounts'],
	['stores.care', '.gwi-card, .gwi-empty', 'Installs & Updates'],
	['console.games', '[data-gpe-consoletab]', 'Console Games'],
	['console.setup', '[data-gpe-consolesetup]', 'Console games, Folders & account'],
	['emu.egames', '.gwe-bar, .gwe-scan', 'Steam emulator, Games'],
	['emu.prof', '.gwe-hero', 'Steam emulator, Profile'],
	['data.mods', '.gwm-m', 'Modules'],
	['data.bk', '.gwb-card', 'Backups'],
	['about.about', '.gwo-top', 'About'],
];

export const ALL_SPECS = 'about.about ach.ach console.games console.setup data.bk data.mods dev.dev emu.egames emu.prof home.home layout.header layout.playbar layout.widgets lib.art lib.games lib.list lib.ovl lib.sty links.linkbox links.mylinks links.news notif.all steam.launch steam.menus stores.acc stores.browser stores.care stores.cloud stores.free stores.games'.split(' ');

/** Rectangles of the page frame and its cards (what a revisit must give back unchanged). */
/** Pages that fill from a live scan: their cards come and go while they load, so only the frame itself is compared. */
const LIVE = new Set(['stores.games', 'emu.egames', 'lib.games', 'stores.acc', 'stores.free', 'stores.cloud', 'stores.care', 'console.games', 'console.setup', 'emu.prof']);
const frame = (doc: Document, live = false) => {
	const out: string[] = [];
	doc.querySelectorAll(live ? '.gw-pane, .gw-pvl, .gw-pva' : '.gw-pane, .gw-pvl, .gw-pva, .gw-pane .gw-sf').forEach((e, i) => {
		if (i > 40) return;
		const r = e.getBoundingClientRect();
		out.push([Math.round(r.left), Math.round(r.top), Math.round(r.width)].join(','));
	});
	return out;
};

/** The frame once it has held still for 300 ms (or `max` ms are over). */
const settled = async (doc: Document, live: boolean, max: number): Promise<string[]> => {
	let last = '';
	let same = 0;
	let now: string[] = [];
	for (let t = 0; t < max && same < 3; t += 100) {
		await pause(100);
		now = frame(doc, live);
		same = now.length && now.join('|') === last ? same + 1 : 0;
		last = now.join('|');
	}
	return now;
};

/** What sticks out of its card: a box whose content is wider than it (clipped) or a child that ends past the card's right edge. */
const sticks = (doc: Document): string[] => {
	const bad: string[] = [];
	doc.querySelectorAll('.gw-pane .gw-sf').forEach((card) => {
		const c = card as HTMLElement;
		const r = c.getBoundingClientRect();
		if (r.width < 60) return;
		if (c.scrollWidth > c.clientWidth + 2 && getComputedStyle(c).overflowX !== 'visible') bad.push(`${String(c.className).slice(0, 30)} is ${c.scrollWidth - c.clientWidth}px wider than itself`);
		for (const k of Array.from(c.querySelectorAll('button, input, label, [role=switch], p, small, b'))) {
			if (k.closest('.gwv-in, .gwv, [data-nofit], .gwo-strip, .gwy-lst')) continue;
			let strip = k.parentElement; // a row that scrolls sideways goes on past the edge by design
			while (strip && strip !== c && !/auto|scroll/.test(getComputedStyle(strip).overflowX)) strip = strip.parentElement;
			if (strip && strip !== c) continue;
			const q = k.getBoundingClientRect();
			if (q.width > 0 && q.right > r.right + 2) {
				bad.push(`${k.tagName.toLowerCase()} "${String(k.textContent).trim().slice(0, 18)}" ends ${Math.round(q.right - r.right)}px past its card`);
				break;
			}
		}
	});
	return bad;
};

/** ms without a frame. Fixed pages stay under 50; the freezes this was written for were 400 to 2400. */
export const FROZEN = 200;

/** The longest time without a new frame from `go` until `done` is over. */
async function longest<T>(win: Window, go: () => void, done: () => Promise<T>): Promise<[number, T]> {
	let worst = 0;
	let last = win.performance.now();
	let on = true;
	const f = () => {
		const n = win.performance.now();
		worst = Math.max(worst, n - last);
		last = n;
		if (on) win.requestAnimationFrame(f);
	};
	win.requestAnimationFrame(f);
	go();
	const r = await done();
	on = false;
	return [Math.round(Math.max(worst, win.performance.now() - last)), r];
}

/** Steam's window in CSS px on common screens: 1080p at 125, 150 and 175 %, a 1366 laptop, and Steam made small. The breakpoints lie between them. */
const SCREENS: Array<[number, number]> = [[1536, 824], [1366, 728], [1301, 700], [1280, 680], [1200, 660], [1097, 577], [1010, 560]];

/** Settings nobody can get to: squashed flat, or under an edge that does not scroll. (At 150 % half the pages showed only their sample.) */
function unreachable(doc: Document): string[] {
	const body = doc.querySelector<HTMLElement>('.gpe-sw .gw-body');
	const view = doc.defaultView;
	if (!body || !view) return ['no page'];
	const bad = new Set<string>();
	const name = (e: Element) => (e.getAttribute('data-r') || e.textContent?.trim() || e.className).slice(0, 28);
	body.querySelectorAll<HTMLElement>('[data-r], .gw-sf, button, input').forEach((el) => {
		if (el.closest('.gw-pva') || !el.offsetWidth || !el.offsetHeight) return;
		let r = el.getBoundingClientRect();
		for (let a = el.parentElement; a && body.contains(a); a = a.parentElement) {
			const y = view.getComputedStyle(a).overflowY;
			if (y === 'visible') continue;
			if (!a.clientHeight) return; // shut on purpose (a fold)
			const b = a.getBoundingClientRect();
			if (y === 'auto' || y === 'scroll') {
				if (a.scrollHeight > a.clientHeight + 2 && a.clientHeight < 120) return void bad.add(`${name(el)}: only ${a.clientHeight} px of its list to see`);
				r = b;
			} else if (r.bottom > b.bottom + 2 && r.height > 2) return void bad.add(`${name(el)}: cut off`);
		}
	});
	return [...bad];
}

/** Every screen of SCREENS on the page that is open. Asks for the layout only, so it costs milliseconds. */
function onSmallScreens(doc: Document): string[] {
	const h = doc.querySelector<HTMLElement>('.gpe-sw:not(.leaving)');
	if (!h) return ['no settings window'];
	const keep = h.style.cssText;
	const bad: string[] = [];
	try {
		for (const [w, hi] of SCREENS) {
			h.style.cssText = `${keep};right:auto;bottom:auto;width:${w}px;height:${hi}px`;
			if (breaks.squash) h.querySelector<HTMLElement>('.gw-pvl')?.style.setProperty('height', '30px');
			const found = [...unreachable(doc), ...sticks(doc)];
			if (found.length) bad.push(`${w}x${hi} ${found.slice(0, 3).join(', ')}`);
		}
	} finally {
		h.style.cssText = keep;
		h.querySelector<HTMLElement>('.gw-pvl')?.style.removeProperty('height');
	}
	return bad;
}

/** Called on every page of a full walk, once the page holds still. */
export interface Looker {
	start: (doc: Document) => void;
	page: (doc: Document, spec: string) => void;
}
export const lookers: Looker[] = [];

export interface Walk {
	error?: string;
	/** pages that never drew their marker element */
	missing: string[];
	drew: number;
	/** what sticks out of its card */
	out: string[];
	/** settings that cannot be reached on a small or scaled-up screen */
	small: string[];
	/** pages that looked different on the second visit (full run only) */
	shift: string[];
	/** the longest pause of each page in ms; empty when Steam draws no frames (its window is hidden) */
	pauses: Record<string, number>;
}

/** The walk of this run; the first check that asks for it makes it. */
export const settingsWalk = (c: Ctx): Promise<Walk> => (c.shared.settingsWalk ??= walk(c.full));

async function walk(full: boolean): Promise<Walk> {
	const w: Walk = { missing: [], drew: 0, out: [], small: [], shift: [], pauses: {} };
	const s = (globalThis as any).__gpeSettings;
	const doc = getLibraryDocument();
	const win = doc.defaultView;
	if (!s?.open || !win) return { ...w, error: 'the settings window is not available' };
	const first = new Map<string, string[]>();
	try {
		s.open('home.home');
		await pause(900); // the window itself comes in with an animation
		if (full) lookers.forEach((l) => l.start(doc));
		for (const spec of ALL_SPECS) {
			let [ms, at] = await longest(win, () => s.open(spec), () => settled(doc, LIVE.has(spec), full ? 1500 : 900));
			if (ms > FROZEN && !doc.hidden) {
				// once more, in case something else was busy
				s.open(spec === 'home.home' ? 'about.about' : 'home.home');
				await pause(500);
				const again = await longest(win, () => s.open(spec), () => settled(doc, LIVE.has(spec), 900));
				ms = Math.min(ms, again[0]);
				at = again[1];
			}
			if (!doc.hidden) w.pauses[spec] = ms;
			const mark = MARKERS.find(([m]) => m === spec);
			if (mark) {
				for (let i = 0; i < 20 && !doc.querySelector(mark[1]); i++) await pause(100);
				if (doc.querySelector(mark[1])) w.drew++;
				else w.missing.push(mark[2]);
			}
			for (const b of sticks(doc)) w.out.push(`${spec}: ${b}`);
			for (const b of onSmallScreens(doc)) w.small.push(`${spec} ${b}`);
			first.set(spec, at);
		}
		// the second visit tests our own style sheet: only in the run made before a release
		for (const spec of full ? ALL_SPECS : []) {
			s.open(spec);
			const b = await settled(doc, LIVE.has(spec), 1500);
			const a = first.get(spec) ?? [];
			// a list that loads (the games list) may grow: compare the left and top edges and the widths only
			if (a.length === b.length && a.some((v, i) => v !== b[i])) w.shift.push(spec);
			lookers.forEach((l) => l.page(doc, spec));
		}
	} finally {
		s.close?.();
		await pause(300);
	}
	return w;
}
