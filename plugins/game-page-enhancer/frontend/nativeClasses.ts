import { findClassModule } from 'millennium';
import { steamPair, steamSel } from './steamSelectors';

/**
 * Class names of Steam's own Achievements section (right column of a real game)
 * and Achievements page (the overlay "View My Achievements" opens), so ours
 * inherit Steam's layout AND the user's skin. Every native node carries the
 * hashed CSS-module class plus the literal name; `nat(name)` returns that pair
 * (hash resolved at runtime from whichever CSS module exports the key -- hashes
 * change with every Steam build, key names don't) or just the literal when the
 * module can't be found. Markup copied from live DOM dumps, 2026-10-09.
 */

/** One distinctive key per CSS module that holds these classes; modules are looked up by key, not by hash. */
const ANCHORS = [
	'HighlightDiv',
	'ItemWrapper',
	'UnlockedLabel', // section: UnlockedLabel, AchievementProgress, GlobalStatLabel, Highlight...
	'AdditionalItem', // icon strips: AdditionalItem, ItemWrapper, InnerContainer, Remainder...
	'RightAchievementSection',
	'AchievementIconWrapper',
	'RareAchievementIconGlow',
	'RemainderText',
	'UnachievedSection',
	'AchievementsOverlayContainer', // page overlay
	'AchievementListItemBase', // list rows
	'AchievementTitle',
	'AchievementTabs',
	'HeaderContainer',
	'StatsBlock',
	'ProgressLabel',
	'AchievementSearchHeader',
	'TabRowTabs', // tabs
	'TabHeaderRowWrapper',
	'BottomRight', // native small button
];

type Bag = Record<string, string>;
const bagCache = new Map<string, Bag>();
const failedAnchors = new Map<string, number>();
const natCache = new Map<string, string>();
const resolvedLog = new Set<string>();

function bagFor(anchor: string): Bag | undefined {
	const cached = bagCache.get(anchor);
	if (cached) return cached;
	const failedAt = failedAnchors.get(anchor);
	if (failedAt !== undefined && Date.now() - failedAt < 5000) return undefined; // each miss scans every CSS module
	const bag = findClassModule((m: Bag) => !!m?.[anchor]) as Bag | undefined;
	if (bag) bagCache.set(anchor, bag);
	else failedAnchors.set(anchor, Date.now());
	return bag;
}

/** `hash name` for a native class (literal only if it can't be resolved). `prefer` = an anchor whose module should be tried first. */
export function nat(name: string, prefer?: string): string {
	const key = `${prefer ?? ''}|${name}`;
	const hit = natCache.get(key);
	if (hit) return hit;
	const out = resolveNat(name, prefer);
	if (out !== name) natCache.set(key, out);
	return out;
}

function resolveNat(name: string, prefer?: string): string {
	const order = prefer ? [prefer, ...ANCHORS] : ANCHORS;
	for (const a of order) {
		const hash = bagFor(a)?.[name];
		const paired = steamPair(hash, name);
		if (paired !== name) return paired;
	}
	if (!resolvedLog.has(name)) {
		resolvedLog.add(name);
		console.log('[GamePageEnhancer] native class not resolved (using literal): ' + name);
	}
	return name;
}

/** Several native classes joined: `natAll('A', 'B')`. */
export const natAll = (...names: string[]) => names.map((n) => nat(n)).join(' ');

// debugging aid: lets a CDP session probe the CSS modules (`__gpeFind(m => m.Highlight)`), see the millennium-plugin-dev skill
(globalThis as any).__gpeFind = (pred: (m: Bag) => boolean) => findClassModule(pred);

/**
 * Whole-module lookups for names that exist in several CSS modules under
 * different hashes (`Container`, `Content`, `Title`, `Right`, `ProgressBar`,
 * `Percent`, `Label`...). Each group is identified by keys only that module
 * has -- never by hash -- and `nc(group, name)` returns `hash name` from it.
 * Groups (all from Steam's achievements UI, 2026-10-09):
 *   page    the achievements page  (Page, Container, Background, Blur, HeaderImage, HeaderContainer, AchievementTabs, MyAchievementsHeader)
 *   list    achievement rows       (AchievementListItemBase, Container, Content, Right, Media?, UnlockDate, GlobalAchievementListItem...)
 *   head    page header + search   (StatsBlock, BigStat, ProgressLabel, Label, Progress, Title, GameIcon, AchievementSearchHeader, SearchField)
 *   prog    progress bar           (ProgressBar, Percent)
 *   tabs    tab strip              (Tab, Selected, TabTitle, TabRowTabs...)
 *   wrap    tab content transition (ContentWrapper, TransitionGroup)
 *   overlay the overlay            (AchievementsOverlayContainer, AchievementsPageContainer, CloseButton)
 *   gp      GamepadPage / Flexed / OverflowHidden
 *   scroll  ScrollPanel / ScrollX / ScrollY
 *   gimg    game image             (Container, GreyBackground, Image, Visibility, Visible)
 *   icon    achievement icon       (AchievementIconWrapper, HiddenLabel, Icon, IconGlow, Rare...)
 *   hover   hover card + section   (Hover, TopSection, TopSectionAchievementIcon, Unlocked, RareLabel, ...)
 *   ahover  blurred-art hover base (AppDetailsHover, Background, BlurContainer)
 *   menu    context menu           (contextMenu, contextMenuContents, contextMenuItem)
 *   tip     native tooltip         (TextToolTip: accent text, 60% acrylic bg, 13px; Steam shows it inside HoverPosition)
 *   avatar  friend avatar          (avatarHolder, avatarStatus, avatar; `Small` / `no-drag` are plain global classes)
 */
const GROUPS: Record<string, (m: Bag) => boolean> = {
	page: (m) => !!(m?.AchievementTabs && m?.Page),
	list: (m) => !!(m?.GlobalAchievementListItem && m?.AchievementListItemBase && !m?.Page),
	head: (m) => !!(m?.StatsBlock && m?.AchievementSearchHeader),
	prog: (m) => !!(m?.Indeterminate && m?.Percent && m?.ProgressBar && !m?.GlobalAchievementListItem),
	tabs: (m) => !!(m?.GamepadTabbedPage && m?.TabRowTabs),
	wrap: (m) => !!(m?.ContentWrapper && m?.TransitionGroup && Object.keys(m).length < 8),
	overlay: (m) => !!(m?.AchievementsOverlayContainer && (m?.AchievementsPageContainer || m?.CloseButton)),
	gp: (m) => !!(m?.GamepadPage && m?.Flexed && m?.OverflowHidden && Object.keys(m).length < 60),
	scroll: (m) => !!(m?.ScrollPanel && m?.ScrollY && Object.keys(m).length < 10),
	gimg: (m) => !!(m?.GreyBackground && m?.Visibility && m?.Visible && m?.Container),
	icon: (m) => !!(m?.AchievementIconWrapper && m?.HiddenLabel),
	hover: (m) => !!(m?.Hover && m?.TopSection && m?.RareLabel),
	ahover: (m) => !!(m?.AppDetailsHover && m?.BlurContainer),
	menu: (m) => !!(m?.contextMenuContents && m?.contextMenuItem && m?.ForceDesktop && m?.ContextMenuPosition), // the desktop menu module (the gamepad one has the same key names)
	tip: (m) => !!(m?.TextToolTip && m?.ToolTipCustom && m?.ToolTipTitle),
	avatar: (m) => !!(m?.avatarHolder && m?.avatarStatus && m?.avatar && Object.keys(m).length < 12),
};
const groupCache = new Map<string, Bag>();
const groupFailed = new Map<string, number>();

function groupBag(group: string): Bag | undefined {
	const hit = groupCache.get(group);
	if (hit) return hit;
	const failedAt = groupFailed.get(group);
	if (failedAt !== undefined && Date.now() - failedAt < 5000) return undefined;
	const pred = GROUPS[group];
	const bag = pred ? (findClassModule(pred) as Bag | undefined) : undefined;
	if (bag) groupCache.set(group, bag);
	else groupFailed.set(group, Date.now());
	return bag;
}

/** `hash name` of `name` from the module identified by `group` (literal name alone if it can't be resolved). */
export function nc(group: string, name: string): string {
	const paired = steamPair(groupBag(group)?.[name], name);
	if (paired !== name) return paired;
	const key = `${group}.${name}`;
	if (!resolvedLog.has(key)) {
		resolvedLog.add(key);
		console.log('[GamePageEnhancer] native class not resolved (using literal): ' + key);
	}
	return name;
}

/**
 * For Run diagnostics (`sel.bags`): does every `nc()` group still find its CSS module, and every `nat()` anchor? Looks them up now,
 * ignoring the 5 s miss memory, so the answer is what Steam has at this moment.
 */
export function ncStatus(): { groups: Record<string, boolean>; anchors: Record<string, boolean> } {
	const groups: Record<string, boolean> = {};
	for (const g of Object.keys(GROUPS)) {
		groupFailed.delete(g);
		groups[g] = !!groupBag(g);
	}
	const anchors: Record<string, boolean> = {};
	for (const a of ANCHORS) {
		failedAnchors.delete(a);
		anchors[a] = !!bagFor(a);
	}
	return { groups, anchors };
}

/** Several classes of one group joined: `ncAll('list', 'A', 'B')`. */
export const ncAll = (group: string, ...names: string[]) => names.map((n) => nc(group, n)).join(' ');

/** A raw CSS-module value (e.g. the `nAchievementGap` constant) from a group. */
export function ncValue(group: string, name: string): string | undefined {
	return groupBag(group)?.[name];
}

type MenuLook = { bg: string; border: string; radius: string };
let menuLook: MenuLook | undefined;

/** The look of an open Steam context menu, read from its popup window when one exists (they are kept around after first use). */
function readPopupMenuLook(): MenuLook | undefined {
	try {
		let found: MenuLook | undefined;
		(globalThis as any).g_PopupManager?.m_mapPopups?.forEach((p: any, k: string) => {
			if (found || !String(k).startsWith('contextmenu')) return;
			const c = p?.window?.document?.querySelector?.(steamSel('ctxMenu', 'contextMenuContents'));
			if (!c) return;
			const cs = p.window.getComputedStyle(c);
			if (cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)') found = { bg: cs.backgroundColor, border: cs.border, radius: cs.borderRadius };
		});
		return found;
	} catch {
		return undefined;
	}
}

/**
 * Steam's context-menu box only gets its background inside a menu popup window
 * (the rule is scoped to that window's root). Elements we build in the library
 * window from the same classes (drop-down lists, tooltips) would be see-through, so
 * when no background arrives, copy the one from a real menu popup (or Steam's default).
 */
export function applyMenuLook(el: HTMLElement) {
	const cs = el.ownerDocument.defaultView?.getComputedStyle(el);
	if (cs && cs.backgroundColor !== 'rgba(0, 0, 0, 0)') return;
	menuLook ??= readPopupMenuLook() ?? { bg: 'rgb(38, 38, 38)', border: '1px solid rgb(18, 18, 18)', radius: '5px' };
	el.style.background = menuLook.bg;
	el.style.border = menuLook.border;
	el.style.borderRadius = menuLook.radius;
	el.style.boxShadow = '0 8px 24px rgba(0,0,0,0.45)';
}
