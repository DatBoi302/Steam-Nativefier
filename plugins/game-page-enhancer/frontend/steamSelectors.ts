import { findClassModule } from 'millennium';
import { breaks } from './diag/breaks';

/**
 * Self-healing CSS-module class & selector resolver for Steam's UI.
 *
 * Steam builds CSS modules into hashed class names (e.g. `HXrEg6CEJKI-`). Previously Millennium's
 * resident patcher appended the literal key (`HXrEg6CEJKI- ColumnContainer`); when Steam changes
 * bundlers (e.g. Webpack -> Vite) or Millennium stops rewriting classes, only the hashed names exist
 * in the DOM. Moreover, several unrelated CSS modules share generic names (`LeftColumn`,
 * `AppDetailsMain`, `MenuButton`, `Body`), so looking up a single key can return the wrong module.
 *
 * This module resolves each Steam CSS module by a multi-key signature (with fallback keys and
 * live-DOM disambiguation across `MILLENNIUM_API.classMapList`), and builds `:is(.hash, .Literal)`
 * selectors that work whether Steam emits hashed-only, hash+literal, or plain global classes.
 *
 * Debug: `__gpeSelectors.status()` / `reset()`.
 */

export type Bag = Record<string, string>;

type BagSpec = {
	keys: string[];
	fallbackKeys?: string[];
	apiKey?: string;
	probeKey?: string;
};

const SPECS = {
	columns: { keys: ['ColumnContainer', 'LeftColumn', 'RightColumn'], fallbackKeys: ['ColumnContainer'], probeKey: 'ColumnContainer' },
	appMain: { keys: ['AppDetailsMain', 'AchievementsOverlayContainer', 'CloseButton'], fallbackKeys: ['AppDetailsMain', 'MainPanel'], probeKey: 'AppDetailsMain' },
	overview: { keys: ['AppDetailsOverviewPanel', 'Container', 'Glassy', 'PlayBar'], fallbackKeys: ['AppDetailsOverviewPanel'], apiKey: 'appDetailsClasses', probeKey: 'AppDetailsOverviewPanel' },
	playbar: { keys: ['AppButtonsContainer', 'MenuButton', 'FavoriteButton', 'InPage'], fallbackKeys: ['AppButtonsContainer'], apiKey: 'playSectionClasses', probeKey: 'AppButtonsContainer' },
	toggle: { keys: ['Toggle', 'ToggleRail', 'ToggleSwitch', 'On'], fallbackKeys: ['ToggleRail', 'ToggleSwitch'], probeKey: 'ToggleRail' },
	topCap: { keys: ['TopCapsule', 'BoxSizerContainer', 'BoxSizerValidRegion', 'TitleLogo'], fallbackKeys: ['TopCapsule', 'BoxSizerValidRegion'], probeKey: 'TopCapsule' },
	playBtn: { keys: ['PlayButtonContainer', 'PlayButton', 'ButtonText'], fallbackKeys: ['PlayButtonContainer'], probeKey: 'PlayButtonContainer' },
	section: { keys: ['AppDetailsSection', 'AppDetailsSectionContainer', 'RightColumnSection', 'Body'], fallbackKeys: ['AppDetailsSection', 'Body'], probeKey: 'AppDetailsSection' },
	feed: { keys: ['ActivityFeedContainer', 'InnerContainer', 'EndofFeed'], fallbackKeys: ['ActivityFeedContainer'] },
	links: { keys: ['LinksSection', 'LinksSectionBody', 'Anchor'], fallbackKeys: ['LinksSection', 'LinksSectionBody'] },
	header: { keys: ['SectionHeader', 'Label', 'LabelText', 'PadLeft'], fallbackKeys: ['SectionHeader', 'LabelText'] },
	appBtn: { keys: ['AppDetailsButton'], fallbackKeys: ['AppDetailsButton'] },
	gameInfoOuter: { keys: ['AppGameInfoContainer', 'AppDetailsExpanded', 'GameInfoShadow'], fallbackKeys: ['AppGameInfoContainer'], probeKey: 'AppGameInfoContainer' },
	gameInfoInner: { keys: ['GameDescription', 'Portrait', 'Stats', 'FeaturesList'], fallbackKeys: ['AssociationList', 'GameDescription'] },
	gimg: { keys: ['GreyBackground', 'Visibility', 'Visible', 'Container'], fallbackKeys: ['PortraitImage', 'Image'] },
	gameList: { keys: ['GameListEntryContainer', 'Installed', 'Uninstalled'], fallbackKeys: ['GameListEntryContainer'], probeKey: 'GameListEntryContainer' },
	libraryItem: { keys: ['LibraryItemBox', 'InRecentGames', 'PortraitImage'], fallbackKeys: ['LibraryItemBox'] },
	recentGame: { keys: ['RecentGame', 'AddedDate'], fallbackKeys: ['RecentGame'] },
	achList: { keys: ['AchievementListItemBase', 'GlobalAchievementListItem', 'Content'], fallbackKeys: ['AchievementListItemBase'], apiKey: 'achievementListClasses' },
	achIcon: { keys: ['AchievementIconWrapper', 'HiddenLabel'], fallbackKeys: ['AchievementIconWrapper'] },
	ctxOuter: { keys: ['LibraryContextMenu', 'AppDetailsMain'], fallbackKeys: ['LibraryContextMenu'], probeKey: 'LibraryContextMenu' },
	ctxMenu: { keys: ['contextMenuContents', 'contextMenuItem', 'ForceDesktop', 'ContextMenuPosition'], fallbackKeys: ['contextMenuContents', 'contextMenuItem'] },
	assoc: { keys: ['AssociationList', 'Association', 'Label', 'Name'], fallbackKeys: ['AssociationList'] },
	browser: { keys: ['URLBar', 'URLBarText', 'BrowserWrapper', 'URLBarReplacement'], fallbackKeys: ['URLBar', 'URLBarText'] },
	partner: { keys: ['AppPartnerEventsPage', 'AppPartnerEventsBody', 'PartnerEvent'], fallbackKeys: ['AppPartnerEventsPage', 'AppPartnerEventsBody'] },
	partnerItem: { keys: ['EventDetailsPageContainer', 'InLibraryView'], fallbackKeys: ['InLibraryView'] },
	comm: { keys: ['HeaderStyles', 'CommunityContentContainer'], fallbackKeys: ['HeaderStyles'] },
	moreInfo: { keys: ['MoreInfoIcon', 'MoreInfoIconQuestionMark'], fallbackKeys: ['MoreInfoIcon'] },
	tip: { keys: ['TextToolTip', 'ToolTipCustom', 'ToolTipTitle'], fallbackKeys: ['TextToolTip'] },
	dialogContent: { keys: ['DialogTitle', 'DialogContent'], fallbackKeys: ['DialogContent'] },
	// Steam's own Settings window: its list of pages
	pages: { keys: ['PagedSettingsDialog_PageListColumn', 'PagedSettingsDialog_PageListItem', 'PageListItem_Icon', 'Active'], fallbackKeys: ['PagedSettingsDialog_PageListItem'], probeKey: 'PagedSettingsDialog_PageListItem' },
	// Steam's Properties window: its DLC page
	props: { keys: ['AppProperties', 'DlcTopRow', 'DlcGrid', 'DlcHeader'], fallbackKeys: ['DlcGrid', 'DlcHeader'], probeKey: 'DlcGrid' },
	dlc: { keys: ['DLCSection', 'DLCArt', 'Banner', 'Gloss'], fallbackKeys: ['DLCArt', 'Banner'], probeKey: 'DLCSection' },
	modal: { keys: ['GamepadDialogContent', 'ModalPosition'], fallbackKeys: ['ModalPosition'] },
	// the heading of a Steam dialog (the "launch with arguments" question); several modules carry the name, the one with the most hashed keys wins
	dialogHeader: { keys: ['DialogHeader'], probeKey: 'DialogHeader' },
	// Steam's SVG icon class: a global literal today, a hashed name if the module is ever built differently
	svgIcon: { keys: ['SVGIcon_Button', 'PortraitImage'], fallbackKeys: ['SVGIcon_Button'], probeKey: 'SVGIcon_Button' },
} as const satisfies Record<string, BagSpec>;

export type BagId = keyof typeof SPECS;
/** The CSS-module key names a bag is looked up by (Run diagnostics lists the near misses). */
export const bagKeys = (id: BagId): readonly string[] => SPECS[id].keys;

type Resolution = {
	bag: Bag;
	how: 'api' | 'strict' | 'fallback';
	candidates: number;
	/** Several modules fit and none was on screen: looked at again after this time, so a guess made before the page opened is not kept. */
	until?: number;
};

const resolved = new Map<BagId, Resolution>();
const failedAt = new Map<BagId, number>();
const RETRY_MS = 3000;
let epoch = 0;

function libraryDoc(): Document | undefined {
	try {
		const g = globalThis as any;
		const popup = g.g_PopupManager?.GetExistingPopup?.('SP Desktop_uid0');
		return popup?.window?.document ?? (typeof document !== 'undefined' ? document : undefined);
	} catch {
		return undefined;
	}
}

function findMatchingBags(keys: readonly string[]): Bag[] {
	const api = (globalThis as any).MILLENNIUM_API;
	const list = api?.classMapList as Bag[] | undefined;
	if (Array.isArray(list) && list.length > 0) {
		const out: Bag[] = [];
		for (const m of list) {
			if (m && typeof m === 'object' && keys.every((k) => typeof m[k] === 'string' && m[k].length > 0)) out.push(m);
		}
		return out;
	}
	const single = findClassModule((m: Record<string, string>) => keys.every((k) => typeof m?.[k] === 'string' && m[k].length > 0)) as Bag | undefined;
	return single ? [single] : [];
}

/** First token of a CSS-module value that is not the readable key. Millennium used to store `hash Literal`; current Steam stores `hash` only. */
function hashToken(value: string | undefined, name: string): string | undefined {
	if (!value) return undefined;
	for (const part of value.split(/\s+/)) {
		if (part && part !== name) return part;
	}
	return undefined;
}

function hashedScore(bag: Bag, keys: readonly string[]): number {
	let n = 0;
	for (const k of keys) if (hashToken(bag[k], k)) n++;
	return n;
}

function inDoc(bag: Bag, probe: string | undefined): boolean {
	const h = probe ? hashToken(bag[probe], probe) : undefined;
	const doc = libraryDoc();
	if (!doc || !h) return false;
	try {
		return doc.getElementsByClassName(h).length > 0;
	} catch {
		return false;
	}
}

function pickCandidate(candidates: Bag[], spec: BagSpec): Bag | undefined {
	if (candidates.length === 0) return undefined;
	const probe = spec.probeKey ?? spec.keys[0];
	let best: Bag | undefined;
	let bestScore = -1;
	let bestLive = false;
	for (const bag of candidates) {
		const score = hashedScore(bag, spec.keys);
		const live = inDoc(bag, probe);
		if (!best || (live && !bestLive) || (live === bestLive && score > bestScore)) {
			best = bag;
			bestScore = score;
			bestLive = live;
		}
	}
	return best;
}

/** `hash name` for markup we create. A value that is already `hash name`, or only the hash, both become one pair. */
export function steamPair(value: string | undefined, name: string): string {
	const h = hashToken(value, name);
	return h ? `${h} ${name}` : name;
}

function resolve(id: BagId): Bag | undefined {
	if (breaks.selectors) return undefined; // Developer tools: "break it on purpose" (diag/breaks.ts)
	const hit = resolved.get(id);
	if (hit && (hit.until === undefined || Date.now() < hit.until)) return hit.bag;
	const lastFail = failedAt.get(id);
	if (lastFail !== undefined && Date.now() - lastFail < RETRY_MS) return undefined;

	const spec: BagSpec = SPECS[id];
	const api = (globalThis as any).MILLENNIUM_API;
	const probe = spec.probeKey ?? spec.keys[0];
	const keep = (bag: Bag, how: Resolution['how'], candidates: number): Bag => {
		const sure = candidates < 2 || inDoc(bag, probe);
		if (hit?.bag !== bag) epoch++;
		resolved.set(id, { bag, how, candidates, until: sure ? undefined : Date.now() + RETRY_MS });
		return bag;
	};

	// Millennium's own shortcut bag is one candidate among the others: a stale one loses to the module that is on screen
	const apiBag = spec.apiKey ? (api?.[spec.apiKey] as Bag | undefined) : undefined;
	const apiOk = !!apiBag && typeof apiBag === 'object' && spec.keys.some((k) => typeof apiBag[k] === 'string');
	const strict = findMatchingBags(spec.keys);
	if (apiOk && !strict.includes(apiBag)) strict.unshift(apiBag);
	const pickedStrict = pickCandidate(strict, spec);
	if (pickedStrict) return keep(pickedStrict, pickedStrict === apiBag ? 'api' : 'strict', strict.length);

	if (spec.fallbackKeys) {
		const loose = findMatchingBags(spec.fallbackKeys);
		const pickedLoose = pickCandidate(loose, spec);
		if (pickedLoose) return keep(pickedLoose, 'fallback', loose.length);
	}

	failedAt.set(id, Date.now());
	return undefined;
}

/** Returns the live resolved CSS-module bag (or undefined if not loaded yet). */
export function getSteamBag(id: BagId): Bag | undefined {
	return resolve(id);
}

/** Returns the hashed class name for `name` inside `id`, or `undefined` if unresolved or identical to `name`. */
export function steamHash(id: BagId, name: string): string | undefined {
	return hashToken(resolve(id)?.[name], name);
}

/** Returns `"hash literal"` when resolved, or `"literal"` when unresolved. Works whether the module value is the hash alone or `hash literal`. */
export function steamClass(id: BagId, name: string): string {
	return steamPair(resolve(id)?.[name], name);
}

/**
 * Returns a CSS/DOM selector matching `name` regardless of whether Millennium rewrote classes:
 * `:is(.hash, .literal)` when a distinct hash is known, otherwise `.literal`.
 */
export function steamSel(id: BagId, name: string): string {
	const h = hashToken(resolve(id)?.[name], name);
	if (!h) return `.${CSS.escape(name)}`;
	return `:is(.${CSS.escape(h)}, .${CSS.escape(name)})`;
}

/** Checks whether `el` carries `name` (either its resolved hashed class or literal class). */
export function hasSteamClass(el: Element | null | undefined, id: BagId, name: string): boolean {
	if (!el) return false;
	if (el.classList.contains(name)) return true;
	const h = steamHash(id, name);
	return !!h && el.classList.contains(h);
}

/**
 * Strips both the literal and resolved hashed forms of `names` from a copied `className` string.
 */
export function stripSteamClasses(className: string, id: BagId, ...names: string[]): string {
	const drop = new Set<string>();
	for (const n of names) {
		drop.add(n);
		const h = steamHash(id, n);
		if (h) drop.add(h);
	}
	return className
		.split(/\s+/)
		.filter((c) => c && !drop.has(c))
		.join(' ');
}

/** Monotonically bumps whenever any new bag resolves (used to invalidate generated `<style>` text). */
export function steamSelectorEpoch(): number {
	return epoch;
}

/** Resolves all known bags eagerly (safe to call on startup/page open) and returns a status summary. */
export function selectorStatus() {
	const out: Record<string, { ok: boolean; how?: string; candidates?: number; sample?: string }> = {};
	for (const id of Object.keys(SPECS) as BagId[]) {
		resolve(id);
		const r = breaks.selectors ? undefined : resolved.get(id);
		const primary = SPECS[id].keys[0];
		out[id] = r ? { ok: true, how: r.how, candidates: r.candidates, sample: r.bag[primary] } : { ok: false };
	}
	return out;
}

(globalThis as any).__gpeSelectors = {
	status: selectorStatus,
	bag: (id: BagId) => resolve(id) ?? null,
	sel: (id: BagId, name: string) => steamSel(id, name),
	cls: (id: BagId, name: string) => steamClass(id, name),
	reset: () => {
		resolved.clear();
		failedAt.clear();
		epoch++;
	},
};
