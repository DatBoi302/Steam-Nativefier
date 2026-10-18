import { getLibraryDocument } from './dom';
import { isShortcutApp } from './matchStore';
import { getCurrentAppid, onAppPage } from './pageWatcher';
import { getPlaybarHidden, getPlaybarOrder, type StatScope } from './prefs';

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
};

/** Every item the user can order / hide, in the default order (ours and the native ones). */
export const PLAYBAR_ITEMS: Array<{ id: string; label: string; scopes: StatScope[]; native?: boolean }> = [
	{ id: 'cloud', label: 'Cloud status', scopes: ['steam'], native: true },
	{ id: 'lastplayed', label: 'Last played', scopes: ['steam', 'nonsteam'], native: true },
	{ id: 'playtime', label: 'Play time', scopes: ['steam', 'nonsteam'], native: true },
	{ id: 'achievements', label: 'Achievements', scopes: ['steam', 'nonsteam'] },
	{ id: 'version', label: 'Version', scopes: ['steam', 'nonsteam'] },
	{ id: 'size', label: 'Size on disk', scopes: ['steam', 'nonsteam'] },
	{ id: 'players', label: 'Players online', scopes: ['steam', 'nonsteam'] },
];

/** Order and hidden set for a scope: the saved list first (ids that no longer exist dropped), items it does not know appended in the default order. */
export function getPlaybarLayout(scope: StatScope): { order: string[]; hidden: Set<string> } {
	const known = PLAYBAR_ITEMS.filter((i) => i.scopes.includes(scope)).map((i) => i.id);
	const saved = (getPlaybarOrder(scope) ?? []).filter((id) => known.includes(id));
	const order = [...saved, ...known.filter((id) => !saved.includes(id))];
	return { order, hidden: new Set(getPlaybarHidden(scope).filter((id) => known.includes(id))) };
}

export const scopeOf = (appid: number): StatScope => (isShortcutApp(appid) ? 'nonsteam' : 'steam');

const MARK = 'data-gpe-pb';
const HIDE = 'data-gpe-pb-hide';
const APP = 'data-gpe-pb-app';
const STYLE_ID = 'gpe-pb-style';
const SECTION = '[class*="GameStatsSection"]';

const defs = new Map<string, StatDef<any>>();
let page: { appid: number; data: Map<string, unknown>; asked: Set<string> } = { appid: 0, data: new Map(), asked: new Set() };
let observer: MutationObserver | undefined;
let timers: Array<ReturnType<typeof setTimeout>> = [];

export function registerStat<T>(def: StatDef<T>) {
	defs.set(def.id, def);
}

function pageFor(appid: number) {
	if (page.appid !== appid) page = { appid, data: new Map(), asked: new Set() };
	return page;
}

/** Push-type stats: hand the host the data for this page (null removes the stat). */
export function setStat<T>(id: string, appid: number, data: T | null) {
	if (getCurrentAppid() !== appid) return;
	const p = pageFor(appid);
	const doc = getLibraryDocument();
	// the same numbers for the same page: nothing to rebuild (tearing a stat down and putting it back is a visible blink)
	const same = data !== null && p.data.has(id) && JSON.stringify(p.data.get(id)) === JSON.stringify(data);
	if (data === null) p.data.delete(id);
	else p.data.set(id, data);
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
	if (has('.MiniAchievements')) return 'achievements';
	if (has('.CloudIconSVG')) return 'cloud';
	if (has('.Playtime, .PlaytimeIcon')) return 'playtime';
	if (has('.LastPlayed')) return 'lastplayed';
	return null;
}

/** The flex items of one stats section: its direct children (a wrapper around a stat, like the one Steam puts the Cloud status in, is one item; it is classified by what it contains). */
const itemsOf = (section: Element): Element[] => Array.from(section.children);

function ensureStyle(doc: Document) {
	if (doc.getElementById(STYLE_ID)) return;
	const st = doc.createElement('style');
	st.id = STYLE_ID;
	st.textContent = `[${HIDE}] { display: none !important; }`;
	doc.head.appendChild(st);
}

// ---- keeping the row right ----------------------------------------------------------------------------------------------------

/** Idempotent: builds the missing boxes, then applies order and visibility. Writes nothing (so triggers no observer round) when all is in place. */
function ensure(doc: Document) {
	const appid = getCurrentAppid();
	if (!appid || page.appid !== appid) return;
	const scope = scopeOf(appid);
	const { order, hidden } = getPlaybarLayout(scope);
	const sections = Array.from(doc.querySelectorAll(SECTION));
	if (!sections.length) return;
	ensureStyle(doc);
	for (const section of sections) {
		// ours that are stale (another game's page kept in the DOM, a stat that no longer has data), hidden or not for this scope
		for (const n of Array.from(section.querySelectorAll(`[${MARK}]`))) {
			const id = n.getAttribute(MARK) ?? '';
			if (n.getAttribute(APP) !== String(appid) || !page.data.has(id) || hidden.has(id) || !defs.get(id)?.scopes.includes(scope)) n.remove();
		}
		for (const [id, def] of defs) {
			if (!def.scopes.includes(scope) || hidden.has(id) || !page.data.has(id)) continue;
			if (section.querySelector(`[${MARK}="${id}"]`)) continue;
			const box = def.build(doc, page.data.get(id));
			box.setAttribute(MARK, id);
			box.setAttribute(APP, String(appid));
			box.setAttribute('data-nsp', '1'); // Non-Steam Playtimes hides every stat box that reuses its classes unless it carries this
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
			const duplicate = (id === 'size' || id === 'players') && !item.hasAttribute(MARK) && !!section.querySelector(`[${MARK}="${id}"]`);
			const hide = duplicate || (!!id && hidden.has(id));
			if (hide !== el.hasAttribute(HIDE)) el.toggleAttribute(HIDE, hide);
		}
		const cs = doc.defaultView?.getComputedStyle(section);
		if (cs && cs.display === 'block') (section as HTMLElement).style.display = 'flex';
	}
}

function ask(appid: number) {
	const scope = scopeOf(appid);
	const { hidden } = getPlaybarLayout(scope);
	const p = pageFor(appid);
	for (const [id, def] of defs) {
		if (!def.compute || !def.scopes.includes(scope) || hidden.has(id) || p.asked.has(id)) continue;
		p.asked.add(id);
		void def.compute(appid).then(
			(data) => {
				if (getCurrentAppid() !== appid || page.appid !== appid) return;
				if (data !== null && data !== undefined) p.data.set(id, data);
				ensure(getLibraryDocument());
			},
			() => undefined,
		);
	}
}

function watch(doc: Document) {
	timers.forEach(clearTimeout);
	observer?.disconnect();
	const root = doc.querySelector('.PlayBar')?.parentElement ?? doc.body;
	const View = (doc.defaultView as any).MutationObserver as typeof MutationObserver;
	// While a game runs, other plugins and Steam itself rewrite this row every few seconds. An observer callback runs before the next paint,
	// so putting our boxes back (and re-applying the order) right here leaves no frame without them.
	observer = new View((records) => {
		if (records.some((r) => !!(r.target as Element).closest?.(SECTION) || Array.from(r.addedNodes).some((n) => n.nodeType === 1 && String((n as Element).className).includes('GameStat')))) ensure(doc);
	});
	observer.observe(root, { childList: true, subtree: true });
	timers = [400, 1200, 3000, 6000].map((ms) => setTimeout(() => ensure(doc), ms));
}

/** After the order / hidden settings changed: re-applies them to the open page (asks for stats that just became visible). */
export function applyPlaybarLayout() {
	const appid = getCurrentAppid();
	if (!appid) return;
	ask(appid);
	ensure(getLibraryDocument());
}

export function startPlaybarHost() {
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

(globalThis as any).__gpePlaybar = { PLAYBAR_ITEMS, getPlaybarLayout, applyPlaybarLayout, state: () => ({ appid: page.appid, data: [...page.data.keys()], defs: [...defs.keys()] }) };
