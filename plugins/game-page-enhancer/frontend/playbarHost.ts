import { COMPAT_OTHER_PLUGINS } from './compat';
import { getLibraryDocument } from './dom';
import { breaks } from './diag/breaks';
import { isShortcutApp } from './matchStore';
import { countPage, timed } from './pageCost';
import { getCurrentAppid, onAppPage, onNavigate } from './pageWatcher';
import { getPlaybarHidden, getPlaybarOrder, playbarFor, type StatScope } from './prefs';
import { hasSteamClass, steamSel, steamSelectorEpoch } from './steamSelectors';

/**
 * The play bar (the row of stats in line with the Play button): ONE host for every stat we add, and the order / visibility of ALL stats,
 * Steam's own included, per scope (Steam games / non-Steam games, never per game).
 *
 *  - Our stats register with `registerStat`. Pull-type stats give a `compute(appid)`; push-type ones (the achievements stat is fed by the
 *    achievements loader) call `setStat(id, appid, data)`. The host builds the node, marks it `data-gpe-pb="<id>"` + `data-nsp` (Non-Steam
 *    Playtimes hides unmarked stat boxes) and puts it back synchronously whenever another plugin or Steam re-renders the row (a delayed
 *    re-add is a visible blink).
 *  - Steam's own boxes (Cloud, Last played, Play time, Achievements) and other plugins' (Size on Disk) are never removed: they are
 *    recognised by their class names, ordered with CSS `order` and hidden with an attribute (React keeps attributes it does not own).
 */

export type { StatScope };

export type StatDef<T = unknown> = {
	id: string;
	label: string;
	scopes: StatScope[];
	build(doc: Document, data: T): HTMLElement;
	/** pull-type: asked once per game page (not asked while the stat is hidden) */
	compute?(appid: number): Promise<T | null>;
	/** asked again this often (ms) while the page stays open (the box is only rebuilt when a number changed) */
	refreshMs?: number;
};

/** Every item the user can order / hide, in the default order (ours and the native ones). */
export const PLAYBAR_ITEMS: Array<{ id: string; label: string; scopes: StatScope[]; native?: boolean }> = [
	{ id: 'cloud', label: 'Cloud status', scopes: ['steam'], native: true },
	{ id: 'cloudsync', label: 'Cloud status', scopes: ['nonsteam'] }, // our own sync of Epic and GOG saves (cloudSaves.tsx); 'cloud' is Steam's box
	{ id: 'lastplayed', label: 'Last played', scopes: ['steam', 'nonsteam'], native: true },
	{ id: 'playtime', label: 'Play time', scopes: ['steam', 'nonsteam'], native: true },
	{ id: 'achievements', label: 'Achievements', scopes: ['steam', 'nonsteam'] },
	{ id: 'update', label: 'Update', scopes: ['nonsteam'] }, // only while something is done to its files (storeUpdates.ts)
	{ id: 'version', label: 'Version', scopes: ['steam', 'nonsteam'] },
	{ id: 'size', label: 'Size on disk', scopes: ['steam', 'nonsteam'] },
	{ id: 'players', label: 'Players online', scopes: ['steam', 'nonsteam'] },
	{ id: 'dateadded', label: 'Date added', scopes: ['steam', 'nonsteam'] }, // shortcuts: our own record (dateAdded.tsx)
];

/** Items this version cannot show yet: not offered in the settings, not laid out. */
const absent = new Set<string>();
export function setPlaybarAbsent(id: string, to: boolean): void {
	if (to) absent.add(id);
	else absent.delete(id);
}
export const playbarDefaults = (scope: StatScope): string[] => PLAYBAR_ITEMS.filter((i) => i.scopes.includes(scope) && !absent.has(i.id)).map((i) => i.id);

/** A saved order plus the items it does not know: each comes after the one it follows by default, not at the end. */
export function withNew(saved: string[], all: string[]): string[] {
	const out = [...saved];
	all.forEach((id, n) => {
		if (!out.includes(id)) out.splice(n ? out.indexOf(all[n - 1]) + 1 : 0, 0, id);
	});
	return out;
}

/** Order and hidden set for a scope: the saved list first (ids that no longer exist dropped), new items at their default place. */
export function getPlaybarLayout(scope: StatScope): { order: string[]; hidden: Set<string> } {
	const known = playbarDefaults(scope);
	const saved = (getPlaybarOrder(scope) ?? []).filter((id) => known.includes(id));
	const order = withNew(saved, known);
	return { order, hidden: new Set(getPlaybarHidden(scope).filter((id) => known.includes(id))) };
}

export const scopeOf = (appid: number): StatScope => (isShortcutApp(appid) ? 'nonsteam' : 'steam');

const MARK = 'data-gpe-pb';
const HIDE = 'data-gpe-pb-hide';
const APP = 'data-gpe-pb-app';
const STYLE_ID = 'gpe-pb-style';
const sectionSel = () => steamSel('playbar', 'GameStatsSection');

const defs = new Map<string, StatDef<any>>();
type PageState = { appid: number; data: Map<string, unknown>; asked: Set<string>; shown: Set<string> };
let page: PageState = { appid: 0, data: new Map(), asked: new Set(), shown: new Set() };
let rush = 0;

// ---- what each game showed last time -----------------------------------------------------------------------------------------
// The stats need Steam's app details, the backend or the network: a second or two. The last answer per game is kept, painted in the first
// frame the play bar exists, and refreshed behind it (the box is only rebuilt when a number really changed).

const CACHE_KEY = 'gpe-pb-cache-v1';
const CACHE_MAX = 300;
type Cache = Record<string, { at: number; data: Record<string, unknown> }>;

function readCache(): Cache {
	try {
		const raw = JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}');
		return raw && typeof raw === 'object' ? raw : {};
	} catch {
		return {};
	}
}

let cacheTimer: ReturnType<typeof setTimeout> | undefined;
const unsaved = new Map<string, [appid: number, id: string, data: unknown]>();
function remember(appid: number, id: string, data: unknown) {
	if (breaks.slowbar) unsaved.clear();
	unsaved.set(`${appid}:${id}`, [appid, id, data]);
	clearTimeout(cacheTimer);
	cacheTimer = setTimeout(() => {
		const c = readCache();
		for (const [app, stat, v] of unsaved.values()) {
			const entry = (c[String(app)] ??= { at: 0, data: {} });
			if (v === null || v === undefined) delete entry.data[stat];
			else entry.data[stat] = v;
			entry.at = Date.now();
		}
		unsaved.clear();
		const keys = Object.keys(c);
		if (keys.length > CACHE_MAX) for (const k of keys.sort((a, b) => c[a].at - c[b].at).slice(0, keys.length - CACHE_MAX)) delete c[k];
		try {
			localStorage.setItem(CACHE_KEY, JSON.stringify(c));
		} catch {
			/* storage full: the stats just come up a little later */
		}
	}, 400);
}
let observer: MutationObserver | undefined;
let timers: Array<ReturnType<typeof setTimeout>> = [];

/** Equal apart from the time it was fetched (`at`): a fresh timestamp alone must not rebuild a box. */
const sameData = (a: unknown, b: unknown) => JSON.stringify(a, (k, v) => (k === 'at' ? undefined : v)) === JSON.stringify(b, (k, v) => (k === 'at' ? undefined : v));

export function registerStat<T>(def: StatDef<T>) {
	defs.set(def.id, def);
}

function pageFor(appid: number) {
	if (page.appid !== appid) {
		const entry = readCache()[String(appid)];
		const data = new Map<string, unknown>();
		for (const [id, v] of Object.entries(entry?.data ?? {})) if (defs.has(id)) data.set(id, v);
		page = { appid, data, asked: new Set(), shown: new Set() };
	}
	return page;
}

/** Push-type stats: hand the host the data for this page (null removes the stat). */
export function setStat<T>(id: string, appid: number, data: T | null) {
	if (getCurrentAppid() !== appid) return;
	const p = pageFor(appid);
	const doc = getLibraryDocument();
	// the same numbers for the same page: nothing to rebuild (tearing a stat down and putting it back is a visible blink)
	const same = data !== null && p.data.has(id) && sameData(p.data.get(id), data);
	if (data === null) p.data.delete(id);
	else p.data.set(id, data);
	remember(appid, id, data);
	if (!same) doc.querySelectorAll(`[${MARK}="${id}"]`).forEach((n) => n.remove()); // rebuilt by ensure() with the new numbers
	ensure(doc);
}

// ---- recognising the boxes already in the row ------------------------------------------------------------------------------

function classify(el: Element): string | null {
	const own = el.getAttribute(MARK);
	if (own) return own;
	const has = (sel: string) => el.matches(sel) || !!el.querySelector(sel);
	if (has('[data-size-on-disk]')) return 'size';
	if (has('#playercount-badge')) return 'players';
	if (has(steamSel('playbar', 'MiniAchievements'))) return 'achievements';
	if (has(steamSel('playbar', 'CloudIconSVG'))) return 'cloud';
	if (has(`${steamSel('playbar', 'Playtime')}, ${steamSel('playbar', 'PlaytimeIcon')}`)) return 'playtime';
	if (has(steamSel('playbar', 'LastPlayed'))) return 'lastplayed';
	return null;
}

/**
 * Steam draws this stat itself right now (its own box, not ours): ours is not built, or taken out. Steam's achievements box appears for a
 * non-Steam game once its list is in Steam's cache (nativeAchievements.ts); whenever Steam stops drawing it, ours comes back by itself.
 * Only Steam's own boxes win: other plugins' Size / Players boxes are the ones dropped while ours shows (below).
 */
const STEAM_OWN = new Set(['achievements', 'playtime', 'lastplayed']);
const steamShows = (section: Element, id: string): boolean => {
	if (!STEAM_OWN.has(id) || (page.data.get(id) as { over?: boolean } | undefined)?.over) return false; // `over`: ours replaces Steam's box
	// the page has two play bars (in the page, and the sticky header that scrolls in); Steam draws its achievements box only in the in-page one,
	// so a game page with Steam's box anywhere gets ours in neither (what a Steam game looks like)
	const row = section.closest(steamSel('appMain', 'AppDetailsMain')) ?? section.parentElement ?? section;
	return Array.from(row.querySelectorAll(sectionSel())).some((sec) => itemsOf(sec).some((i) => !i.hasAttribute(MARK) && classify(i) === id));
};

/** The flex items of one stats section: its direct children (a wrapper around a stat, like the one Steam puts the Cloud status in, is one item; it is classified by what it contains). */
const itemsOf = (section: Element): Element[] => Array.from(section.children);

function ensureStyle(doc: Document) {
	let st = doc.getElementById(STYLE_ID) as HTMLStyleElement | null;
	if (!st) {
		st = doc.createElement('style');
		st.id = STYLE_ID;
		doc.head.appendChild(st);
	}
	const iconSel = steamSel('playbar', 'GameStatIcon');
	// themes that draw the stat icons as a white plate with a mask picked by the SVG's class (Zehn): our SVGs have no such class, so they would be white squares
	const css = `html body ${`[${HIDE}]`.repeat(breaks.barhide ? 1 : 8)} { display: none !important; } @keyframes gpe-pb-in { from { opacity: 0; } to { opacity: 1; } } .gpe-pb-in { animation: gpe-pb-in .24s ease-out both; } [data-gpe-pbmask] [${MARK}] ${iconSel} > svg { background: none !important; -webkit-mask: none !important; mask: none !important; color: var(--gpe-pb-ink, #fff) !important; width: 16px !important; height: 16px !important; min-width: 16px; flex: none; } [data-gpe-pbmask] [${MARK}] ${iconSel} > svg > * { display: inline !important; }`;
	const ver = steamSelectorEpoch() + (breaks.barhide ? 'x' : '');
	if (st.getAttribute('data-v') === ver) return;
	st.setAttribute('data-v', ver);
	st.textContent = css;
}

const maskChecked = new WeakMap<Document, string>();
/** Does the theme paint Steam's own stat icons as a coloured plate with a mask? Then ours (an outline in currentColor) gets that colour instead. */
export function checkMaskedIcons(doc: Document) {
	const worn = doc.getElementById('gpe-theme')?.textContent ?? ''; // another theme is another question
	if (breaks.pbmask ? maskChecked.has(doc) : maskChecked.get(doc) === worn) return;
	const native = doc.querySelector(`${steamSel('playbar', 'GameStat')}:not([${MARK}]) ${steamSel('playbar', 'GameStatIcon')} > svg`);
	if (!native) return; // nothing of Steam's to look at yet: try again on the next pass
	maskChecked.set(doc, worn);
	const cs = (doc.defaultView as any).getComputedStyle(native);
	const mask = cs.maskImage || cs.webkitMaskImage || 'none';
	if (mask !== 'none') {
		doc.documentElement.setAttribute('data-gpe-pbmask', '1');
		doc.documentElement.style.setProperty('--gpe-pb-ink', cs.backgroundColor);
	} else doc.documentElement.removeAttribute('data-gpe-pbmask');
}

// ---- keeping the row right ----------------------------------------------------------------------------------------------------

/** Idempotent: builds the missing boxes, then applies order and visibility. Writes nothing (so triggers no observer round) when all is in place. */
/**
 * A theme that lays the bar out as a block would ignore our order. Asked from a ResizeObserver: there the styles are worked out already and the
 * answer is free. Anywhere else the question makes Steam restyle the whole page (50 ms per page change, when it was asked in every frame).
 */
/**
 * A theme that stacks the stats hangs them over the page, with room for the few Steam has (aerothemesteam: four). The ones after those stood behind
 * the first box of the page: they go into a second column instead.
 */
export function intoColumns(section: HTMLElement, stacked: boolean): void {
	const st = section.style;
	if (!stacked) {
		if (st.gridAutoFlow) st.display = st.gridAutoFlow = st.gridTemplateRows = st.columnGap = st.alignContent = st.justifyContent = '';
		return;
	}
	if (st.gridAutoFlow || breaks.barrows) return;
	const top = section.getBoundingClientRect().top;
	let page = section.offsetParent as HTMLElement | null;
	while (page && page.getBoundingClientRect().top <= top + 1) page = page.offsetParent as HTMLElement | null;
	const room = page ? page.getBoundingClientRect().top - top : 0;
	if (room < 40 || section.offsetHeight <= room) return;
	const fit = Array.from(section.children).filter((c) => c.getBoundingClientRect().bottom - top <= room).length;
	// a grid, not a wrapping flex column: that one does not grow wider with its second column
	Object.assign(st, { display: 'grid', gridAutoFlow: 'column', gridTemplateRows: `repeat(${Math.max(1, fit)}, auto)`, columnGap: '28px', alignContent: 'start', justifyContent: 'start' });
}

const watched = new WeakSet<Element>();
let sizes: ResizeObserver | undefined;
let sizesOf: Window | undefined;
function keepFlex(section: Element): void {
	const win = section.ownerDocument.defaultView as (Window & typeof globalThis) | null;
	if (!win || watched.has(section)) return;
	watched.add(section);
	if (sizesOf !== win) {
		sizesOf = win;
		sizes = new win.ResizeObserver((all) => {
			for (const { target } of all)
				if (!target.isConnected) {
					sizes?.unobserve(target); // Steam made a new bar
					watched.delete(target);
				} else {
					const look = win.getComputedStyle(target);
					if (look.display === 'block') (target as HTMLElement).style.display = 'flex';
					intoColumns(target as HTMLElement, look.flexDirection === 'column');
				}
		});
	}
	sizes!.observe(section);
}

/**
 * The stats sections of the page. A list the browser keeps up to date by itself: asking it costs nothing while the page does not change. A search
 * of the whole window in every frame of a page change cost 24 ms.
 */
let live: { doc: Document; sel: string; lists: HTMLCollectionOf<Element>[] } | undefined;
function sectionsOf(doc: Document): Element[] {
	const sel = sectionSel();
	if (breaks.slowbar) return Array.from(doc.querySelectorAll(sel));
	if (live?.doc !== doc || live.sel !== sel) live = { doc, sel, lists: [...sel.matchAll(/\.([\w-]+)/g)].map((m) => doc.getElementsByClassName(m[1])) };
	const full = live.lists.filter((l) => l.length);
	// Steam's own name and the skin's can both be on the page, on one element or on two
	return full.length > 1 ? [...new Set(full.flatMap((l) => Array.from(l)))] : Array.from(full[0] ?? []);
}

const ensure = (doc: Document): void => timed('play bar', () => put(doc));
function put(doc: Document) {
	const appid = getCurrentAppid();
	if (!appid || page.appid !== appid) return;
	const scope = scopeOf(appid);
	const { order, hidden } = getPlaybarLayout(scope);
	const sections = sectionsOf(doc);
	if (!sections.length) return;
	if (!playbarFor(scope !== 'steam')) {
		// switched off for these pages: the bar as Steam draws it
		for (const section of sections) {
			section.querySelectorAll(`[${MARK}]`).forEach((n) => n.remove());
			for (const item of itemsOf(section)) {
				(item as HTMLElement).style.removeProperty('order');
				item.removeAttribute(HIDE);
			}
		}
		return;
	}
	ensureStyle(doc);
	checkMaskedIcons(doc);
	for (const section of sections) {
		// ours that are stale (another game's page kept in the DOM, a stat that no longer has data), hidden or not for this scope
		for (const n of Array.from(section.querySelectorAll(`[${MARK}]`))) {
			const id = n.getAttribute(MARK) ?? '';
			if (n.getAttribute(APP) !== String(appid) || !page.data.has(id) || hidden.has(id) || !defs.get(id)?.scopes.includes(scope) || steamShows(section, id)) n.remove();
		}
		for (const [id, def] of defs) {
			if (!def.scopes.includes(scope) || hidden.has(id) || !page.data.has(id)) continue;
			if (section.querySelector(`[${MARK}="${id}"]`) || steamShows(section, id)) continue;
			const box = def.build(doc, page.data.get(id));
			box.setAttribute(MARK, id);
			box.setAttribute(APP, String(appid));
			// a stat that shows up a moment after the page fades in; one put back after a re-render does not (that would be a blink)
			if (!page.shown.has(id)) box.classList.add('gpe-pb-in');
			page.shown.add(id);
			if (COMPAT_OTHER_PLUGINS) box.setAttribute('data-nsp', '1'); // Non-Steam Playtimes hides every stat box that reuses its classes unless it carries this
			const items = itemsOf(section);
			const last = items[items.length - 1];
			if (last) last.after(box);
			else section.appendChild(box);
		}
		for (const item of itemsOf(section)) {
			const id = classify(item);
			const pos = id ? order.indexOf(id) : -1;
			const want = String(pos < 0 ? 1000 : (pos + 1) * 10);
			const el = item as HTMLElement;
			if (el.style.order !== want) el.style.order = want;
			// another plugin's box for the same thing (Size on Disk, Player Count Badge) is dropped while ours shows it (two boxes for one number)
			const duplicate = COMPAT_OTHER_PLUGINS && (id === 'size' || id === 'players') && !item.hasAttribute(MARK) && !!section.querySelector(`[${MARK}="${id}"]`);
			const replaced = !!id && STEAM_OWN.has(id) && !item.hasAttribute(MARK) && !!section.querySelector(`[${MARK}="${id}"]`);
			const hide = duplicate || replaced || (!!id && hidden.has(id));
			if (hide !== el.hasAttribute(HIDE)) el.toggleAttribute(HIDE, hide);
		}
		keepFlex(section);
	}
}

const lastRun = new Map<string, number>();

function ask(appid: number) {
	const scope = scopeOf(appid);
	const { hidden } = getPlaybarLayout(scope);
	const p = pageFor(appid);
	if (!playbarFor(scope !== 'steam')) return;
	for (const [id, def] of defs) {
		if (!def.compute || !def.scopes.includes(scope) || hidden.has(id) || p.asked.has(id)) continue;
		p.asked.add(id);
		lastRun.set(`${appid}:${id}`, Date.now());
		void def.compute(appid).then(
			(data) => {
				if (getCurrentAppid() !== appid || page.appid !== appid) return;
				const doc = getLibraryDocument();
				if (data !== null && data !== undefined) {
					const same = p.data.has(id) && sameData(p.data.get(id), data);
					p.data.set(id, data);
					remember(appid, id, data);
					if (!same) doc.querySelectorAll(`[${MARK}="${id}"]`).forEach((n) => n.remove()); // a number changed since last time: rebuilt below
				} else if (p.data.has(id)) {
					p.data.delete(id); // nothing to show any more (uninstalled, no match...)
					remember(appid, id, null);
					doc.querySelectorAll(`[${MARK}="${id}"]`).forEach((n) => n.remove());
				}
				ensure(doc);
			},
			() => undefined,
		);
	}
}

function watch(doc: Document) {
	timers.forEach(clearTimeout);
	observer?.disconnect();
	const root = doc.querySelector(steamSel('playbar', 'PlayBar'))?.parentElement ?? doc.body;
	const secSel = sectionSel();
	const View = (doc.defaultView as any).MutationObserver as typeof MutationObserver;
	// While a game runs, other plugins and Steam itself rewrite this row every few seconds. An observer callback runs before the next paint,
	// so putting our boxes back (and re-applying the order) right here leaves no frame without them.
	observer = new View((records) => {
		if (records.some((r) => !!(r.target as Element).closest?.(secSel) || Array.from(r.addedNodes).some((n) => n.nodeType === 1 && hasSteamClass(n as Element, 'playbar', 'GameStat')))) ensure(doc);
	});
	observer.observe(root, { childList: true, subtree: true });
	timers = [400, 1200, 3000, 6000].map((ms) => setTimeout(() => ensure(doc), ms));
}

/** A stat's data changed under it (a setting, a value typed by the user): ask for it again and rebuild its box. */
export function recomputeStat(id: string) {
	const appid = getCurrentAppid();
	if (!appid) return;
	const doc = getLibraryDocument();
	const p = pageFor(appid);
	p.asked.delete(id);
	doc.querySelectorAll(`[${MARK}="${id}"]`).forEach((n) => n.remove());
	ask(appid);
	ensure(doc);
}

/** The same without taking the box away: it is only rebuilt when the answer is another one. */
export function refreshStat(id: string) {
	const appid = getCurrentAppid();
	if (!appid) return;
	pageFor(appid).asked.delete(id);
	ask(appid);
}

/** After the order / hidden settings changed: re-applies them to the open page (asks for stats that just became visible). */
export function applyPlaybarLayout() {
	const appid = getCurrentAppid();
	if (!appid) return;
	ask(appid);
	ensure(getLibraryDocument());
}

/** For the first moments of a page: look every frame (cheap) so the stats are in the very frame Steam draws the bar, then stop. */
function rushEnsure(appid: number) {
	const mine = ++rush;
	let frames = 0;
	let before: unknown[] = [];
	let calm = 0; // frames without a change since the bar is there
	// the same bars with the same boxes and the same stats as a frame ago: nothing to do (every tenth frame looks properly, and `watch` hears of changes)
	const still = (): boolean => {
		const now: unknown[] = [page.data.size];
		for (const s of sectionsOf(getLibraryDocument())) now.push(s, s.childElementCount, s.firstElementChild, s.lastElementChild);
		const same = now.length === before.length && now.every((x, i) => x === before[i]);
		before = now;
		return same;
	};
	const win = getLibraryDocument().defaultView;
	const tick = () => {
		if (mine !== rush || getCurrentAppid() !== appid || !win) return;
		// the bar has settled: `watch` hears of changes, so a look now and then is enough (this ran 120 times per page)
		if (calm < 20 || frames % 10 === 0)
			timed('play bar', () => {
				const same = still();
				calm = same && before.length > 1 ? calm + 1 : 0;
				if (frames % 10 === 0 || !same) put(getLibraryDocument());
			});
		if (++frames < 150) win.requestAnimationFrame(tick);
	};
	win?.requestAnimationFrame(tick);
}

export function startPlaybarHost() {
	// stats that go stale while a page stays open (players online) are asked again every few minutes
	setInterval(() => {
		const appid = getCurrentAppid();
		if (!appid || page.appid !== appid) return;
		for (const [id, def] of defs) if (def.refreshMs && Date.now() - (lastRun.get(`${appid}:${id}`) ?? 0) >= def.refreshMs) page.asked.delete(id);
		ask(appid);
	}, 60_000);
	// the router reports the page BEFORE it renders: start asking for the stats (and paint what was cached) right away
	onNavigate((appid) => {
		if (!appid) {
			rush++;
			return;
		}
		countPage();
		pageFor(appid);
		ask(appid);
		rushEnsure(appid);
	});
	onAppPage((appid) => {
		const doc = getLibraryDocument();
		const fresh = page.appid !== appid;
		pageFor(appid);
		if (fresh) doc.querySelectorAll(`[${MARK}]`).forEach((n) => n.remove());
		ask(appid);
		watch(doc);
		ensure(doc);
	});
}

/** For Run diagnostics: two numbers that arrive together are both remembered, and finding the bar costs next to nothing (ms per look). */
export async function testBar(): Promise<{ kept: string[]; ms: number }> {
	remember(1, 'diag-a', 1);
	remember(1, 'diag-b', 2);
	await new Promise((r) => setTimeout(r, 700));
	const c = readCache();
	const kept = Object.keys(c['1']?.data ?? {});
	delete c['1'];
	localStorage.setItem(CACHE_KEY, JSON.stringify(c));
	const doc = getLibraryDocument();
	let ms = 9;
	for (let run = 0; run < 5; run++) {
		const t = performance.now();
		for (let i = 0; i < 200; i++) sectionsOf(doc);
		ms = Math.min(ms, (performance.now() - t) / 200);
	}
	return { kept, ms };
}

(globalThis as any).__gpePlaybar = { PLAYBAR_ITEMS, getPlaybarLayout, applyPlaybarLayout, state: () => ({ appid: page.appid, data: [...page.data.keys()], defs: [...defs.keys()] }) };
