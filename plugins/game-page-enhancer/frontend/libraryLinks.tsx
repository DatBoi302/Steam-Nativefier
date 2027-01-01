import { useEffect, useState } from 'react';
import { autoUpdateOfficial, replaceFiller } from './artwork';
import { AchievementsPanel } from './achievementsPanel';
import { clearNativeAchievements, hideNativeSection, seedNativeAchievements, showNativeSection } from './nativeAchievements';
import { scanGame } from './emulators';
import { ABOUT_OPEN_HEIGHT, AboutPanel } from './aboutPanel';
import { hideNativeGameInfo, leaveNativeGameInfo, showNativeGameInfo } from './nativeGameInfo';
import { showPostGameSummary } from './nativeSummary';
import { mountPlaybarAchievements, removePlaybarAchievements } from './playbarAchievements';
import { isAboutOpen, subscribeAbout } from './aboutStore';
import { asJson } from './bridge';
import { COLUMN_END, getAboutClasses, getLibraryDocument, getSectionClasses, mountInLeftColumn, mountInRightColumn, mountRowBeforeColumns, removeHosts } from './dom';
import { closeAchievementsOverlay } from './achievementsOverlay';
import { LinksRow } from './linksRow';
import { matchByStoreId, useStoreLink } from './storeOrigin';
import {
	autoGuessOutcome,
	achGame,
	getAchievements,
	getAppInfo,
	getDisplayName,
	getOverride,
	isExcluded,
	isShortcutApp,
	refreshOverrideCache,
	type AppInfo,
	type GuessCandidate,
} from './matchStore';
import { UnmatchedPanel } from './matchPanel';
import { CommunityHub, getNativeCommunityContent } from './communityHub';
import { setOwnActivity } from './ownActivity';
import { dlcOf, loadDlc, startDlc } from './dlc';
import { DlcSection } from './dlcBox';
import { SteamSection } from './steamSections';
import { redoNewsChip } from './nativeNewsChip';
import { NewsPanel } from './newsPanel';
import type { LinkDescriptor } from './openLink';
import { onAppPage, getCurrentAppid, refreshCurrentPage } from './pageWatcher';
import { getAchievementColumn, getAchievementsEnabled, getArtAutoUpdate, getCardsBox, getCommunityHubEnabled, getDlcBox, getFeaturedBox, getListMode, getNewsCount, getNonSteamWidgets, getOwnUnlocks, getReviewBox, getStatusBox, getWorkshopBox, inScope } from './prefs';
import { INFO_MARKER, mountInfoButton } from './infoButton';
import { resolveSteamId3 } from './steamUser';
import { breaks } from './diag/breaks';
import { getStorePage, hasOwnPage, pagePicture, type StorePage } from './storePage';

/**
 * Non-Steam entries: the native-style Store/DLC/Community/Discussions/Guides/
 * Support row (right under the play bar, like a real game's), the News &
 * Updates section, and -- when the game has no Steam match yet -- a "find this
 * game" panel in the spot of Steam's own useless "information is unavailable"
 * box (hidden, see dom.ts), so the plugin never looks switched off.
 *
 * DOM injection (`Millennium.findElement` + our own `createRoot`), not chunk
 * patching -- see backend/main.lua's comment for why that was abandoned.
 */

const ROW_MARKER = 'data-gpe-links';
const NEWS_MARKER = 'data-gpe-news';
const MATCH_MARKER = 'data-gpe-match';
const ABOUT_MARKER = 'data-gpe-about';
const ACH_MARKER = 'data-gpe-ach';
const HUB_MARKER = 'data-gpe-hub';
const FRIENDS_MARKER = 'data-gpe-friends';
const CARDS_MARKER = 'data-gpe-cards';
const REVIEW_MARKER = 'data-gpe-review';
const FEATURED_MARKER = 'data-gpe-featured';
const WORKSHOP_MARKER = 'data-gpe-workshop';
const DLC_MARKER = 'data-gpe-dlc';

/**
 * Mirrors the native row's logic (read from Steam's own bundle, 2026-10-08):
 *   Store Page, DLC (if the store lists DLC), Community Hub, Points Shop (if
 *   the game has trading cards), Discussions, Guides, Workshop (if it has
 *   Steam Workshop), Market (if it has trading cards), Support.
 * `steamUrl`s are real `steam://url/<Route>/<appid>` commands where the route
 * is one Steam itself defines (confirmed live for the first four; Workshop,
 * Market, Support are the routes the native row uses); Points Shop and DLC
 * have none, so they use `steam://openurl/<https url>`. Right-click offers the
 * https form in the OS browser. Optional entries need the store lookup to have
 * succeeded; without it the row simply omits them.
 */
export function buildLinks(id: number, info: AppInfo | undefined, store?: LinkDescriptor | null): LinkDescriptor[] {
	const known = !!info?.ok;
	const dlc = `https://store.steampowered.com/dlc/${id}/`;
	const points = `https://store.steampowered.com/points/shop/app/${id}`;
	const support = `https://help.steampowered.com/en/wizard/HelpWithGame/?appid=${id}`;
	const entries: Array<LinkDescriptor | false> = [
		!!store && !breaks.xbox && store, // the store this copy came from (GOG, Epic...: storeOrigin.ts) comes first, Steam's own links after it
		{ label: 'Store Page', httpUrl: `https://store.steampowered.com/app/${id}`, steamUrl: `steam://url/StoreAppPage/${id}` },
		!!store && breaks.xbox && store,
		known && (info?.dlc_count ?? 0) > 0 && { label: 'DLC', httpUrl: dlc, steamUrl: `steam://openurl/${dlc}` },
		{ label: 'Community Hub', httpUrl: `https://steamcommunity.com/app/${id}`, steamUrl: `steam://url/GameHub/${id}` },
		known && !!info?.has_cards && { label: 'Points Shop', httpUrl: points, steamUrl: `steam://openurl/${points}` },
		{ label: 'Discussions', httpUrl: `https://steamcommunity.com/app/${id}/discussions/`, steamUrl: `steam://url/GameHubDiscussions/${id}` },
		{ label: 'Guides', httpUrl: `https://steamcommunity.com/app/${id}/guides/`, steamUrl: `steam://url/GameHubGuides/${id}` },
		known && !!info?.has_workshop && { label: 'Workshop', httpUrl: `https://steamcommunity.com/app/${id}/workshop/`, steamUrl: `steam://url/SteamWorkshopPage/${id}` },
		known && !!info?.has_cards && { label: 'Market', httpUrl: `https://steamcommunity.com/market/search?appid=${id}`, steamUrl: `steam://url/CommunityMarketApp/${id}` },
		{ label: 'Support', httpUrl: support, steamUrl: `steam://url/HelpAppPage/${id}` },
	];
	return entries.filter((e): e is LinkDescriptor => !!e);
}

/** The links row's host: native section classes, so it is the same strip (and themed the same) as on a Steam game's page. */
function mountLinksRow(appid: number, render: () => React.ReactNode) {
	mountRowBeforeColumns({
		doc: getLibraryDocument(),
		marker: ROW_MARKER,
		appid,
		order: 0,
		hostClass: `${getSectionClasses().AppDetailsSection} ${getSectionClasses().LinksSection} Panel`,
		onHost: (host) => host.setAttribute('role', 'region'),
		render,
	});
}

/** Mounted before the store facts are in, so the row (and the page-menu button in it) has its place from the start; the links show all at once. */
function MatchedLinks({ appid, resolved }: { appid: number; resolved: number }) {
	const [info, setInfo] = useState<AppInfo | null>(null);
	const store = useStoreLink(appid);
	useEffect(() => {
		let dead = false;
		void getAppInfo(resolved).then((i) => !dead && setInfo(i));
		return () => {
			dead = true;
		};
	}, [resolved]);
	return <LinksRow links={buildLinks(resolved, info ?? undefined, store)} hidden={!info} />;
}

/**
 * A non-Steam game without a match keeps the row (the page-menu button sits where it does on every other page): empty, or with the page of
 * the store the copy came from.
 */
function EmptyLinksRow({ appid }: { appid: number }) {
	const store = useStoreLink(appid);
	return store ? <LinksRow links={[store]} /> : <LinksRow links={buildLinks(0, undefined)} hidden />;
}

/** Keeps the About host's open/closed class + height in sync with the toggle in the links row (they live in separate React roots). */
function bindAboutHost(host: HTMLElement, appid: number) {
	const expanded = getAboutClasses().AppDetailsExpanded.split(' ');
	const apply = () => {
		const open = isAboutOpen(appid);
		expanded.forEach((cls) => host.classList.toggle(cls, open));
		host.style.height = open ? `${ABOUT_OPEN_HEIGHT}px` : '0px';
		host.style.padding = open ? '' : '0';
		host.setAttribute('aria-hidden', String(!open));
	};
	apply();
	const unsubscribe = subscribeAbout(() => {
		if (!host.isConnected) return unsubscribe();
		apply();
	});
}

/**
 * A matched game with no unlocks found yet: the Achievements widget shows the list as locked and, with an achievement emulator, offers "Add achievements"
 * (faded, with the reason, when the game's emulator cannot take a list). Only when Steam lists achievements for the game at all.
 */
async function injectAchievementsPending(appid: number, resolved: number) {
	const doc = getLibraryDocument();
	const row = await scanGame(appid);
	if (getCurrentAppid() !== appid) return;
	const noEmu = !row?.installs.length; // still shown, all locked, like an unplayed Steam game; the note then says why nothing will unlock
	const data = await getAchievements(resolved, appid, true);
	if (getCurrentAppid() !== appid) return;
	if (data.ok && !data.found) return removePlaybarAchievements(doc); // nothing to show: drop the one remembered from last time
	if (!data.ok || !data.found) return;
	mountPlaybarAchievements(doc, appid, { earned: data.earned ?? 0, total: data.total ?? data.list?.length ?? 0 });
	const gameName = getDisplayName(appid) ?? `AppID ${resolved}`;
	const right = getAchievementColumn() === 'right';
	const render = () => <AchievementsPanel data={data} resolved={resolved} shortcutAppid={appid} gameName={gameName} noEmu={noEmu} rightColumn={right} onDone={refreshAchievementsSection} />;
	if (right) mountInRightColumn({ doc, marker: ACH_MARKER, appid, order: 1, render });
	else mountInLeftColumn({ doc, marker: ACH_MARKER, appid, order: 10, render });
}

/** Mounts the Achievements section (right or left column, per the user's setting) when a save exists for this game. */
function injectAchievements(appid: number, resolved: number) {
	const doc = getLibraryDocument();
	if (!getAchievementsEnabled() || !getNonSteamWidgets()) {
		clearNativeAchievements(appid);
		return removePlaybarAchievements(doc);
	}
	getAchievements(resolved, appid).then(async (data) => {
		if (!data.ok || getCurrentAppid() !== appid) return;
		if (!data.found) {
			hideNativeSection(appid);
			if (!resolved) return removePlaybarAchievements(doc); // a console game without an answer yet: its card in the page menu says why
			void injectAchievementsPending(appid, resolved);
			return;
		}
		mountPlaybarAchievements(doc, appid, { earned: data.earned ?? 0, total: data.total ?? data.list?.length ?? 0 }); // dropped by the play bar while Steam draws its own
		const gameName = getDisplayName(appid) ?? `AppID ${resolved}`;
		const right = getAchievementColumn() === 'right';
		// Steam's own section (and play bar stat) with our list: follows Steam's redesigns and the theme by itself. Ours when the list is
		// partial (Steam's would count wrong), the user wants it in the left column (Steam's lives on the right), or Steam's does not appear.
		const full = !data.partial && !data.pending && data.source !== 'saved copy' && !!data.list?.length; // a saved copy keeps ours: it says the list is from the last read
		if (full && right && (await showNativeSection(appid, data, resolved))) {
			if (getCurrentAppid() === appid) removeHosts(doc, ACH_MARKER);
			return;
		}
		if (getCurrentAppid() !== appid) return;
		hideNativeSection(appid);
		if (full) seedNativeAchievements(appid, data, resolved); // Steam's play bar stat and page still work with our section
		else clearNativeAchievements(appid);
		const render = () => <AchievementsPanel data={data} resolved={resolved} shortcutAppid={appid} gameName={gameName} rightColumn={right} onDone={refreshAchievementsSection} />;
		if (right) mountInRightColumn({ doc, marker: ACH_MARKER, appid, order: 1, render });
		else mountInLeftColumn({ doc, marker: ACH_MARKER, appid, order: 10, render });
	});
}

/** Re-mounts only the Achievements section (after the column setting changed) -- re-injecting the whole page would close the gear panel. */
export function refreshAchievementsSection() {
	const appid = getCurrentAppid();
	if (!appid || !isShortcutApp(appid)) return;
	const resolved = achGame(appid);
	if (resolved === undefined) return;
	const match = getOverride(appid);
	if (match) void getAchievements(resolved, appid).then((d) => setOwnActivity(match, d), () => undefined);
	removeHosts(getLibraryDocument(), ACH_MARKER);
	removePlaybarAchievements(getLibraryDocument());
	injectAchievements(appid, resolved);
}

/**
 * Steam's own Game Info drawer for the matched game, or our panel when it is switched off or does not appear. `resolved` 0 + `page` = a game
 * with no Steam match, shown from its store page.
 */
async function injectAbout(appid: number, resolved: number, info: AppInfo, page?: StorePage) {
	if (await showNativeGameInfo(appid, resolved, info, page ? () => pagePicture(page, 'cover') : undefined)) return;
	const doc = getLibraryDocument();
	if (getCurrentAppid() !== appid) return;
	// directly under the play bar, above the links row -- same order as a native game's page
	mountRowBeforeColumns({
		doc,
		marker: ABOUT_MARKER,
		appid,
		order: -1,
		hostClass: `${getAboutClasses().AppGameInfoContainer} ${getAboutClasses().Glassy}`,
		onHost: (host) => bindAboutHost(host, appid),
		render: () => <AboutPanel appid={appid} resolved={resolved} page={page} />,
	});
}

/**
 * A game with no Steam match gets the About drawer (and its info button) from its store page: the store's facts and cover, by store id for
 * a proven GOG / Epic copy, else by title. Nothing when no source knows the game. A match set meanwhile wins (its page is drawn instead).
 */
async function injectStorePage(appid: number, displayName: string) {
	const page = await getStorePage(appid, displayName);
	if (!page || getCurrentAppid() !== appid || getOverride(appid)) return;
	if (!getNonSteamWidgets()) return;
	mountInfoButton(getLibraryDocument(), appid);
	await injectAbout(appid, 0, page, page);
}

/** Steam's own Activity (or our news list), Friends who play and Trading cards of the matched game. */
function injectSocial(appid: number, resolved: number) {
	const doc = getLibraryDocument();
	if (inScope('activity', true, appid)) {
		const news = <NewsPanel appid={resolved} mode={getListMode()} count={getNewsCount()} />;
		const box = getStatusBox();
		const own = () => getAchievements(achGame(appid) ?? resolved, appid);
		// on top of the column, as on a Steam game's page; Activity leaves the featured post out, so the two go together
		if (getFeaturedBox()) mountInLeftColumn({ doc, marker: FEATURED_MARKER, appid, order: 1, boxed: true, render: () => <SteamSection name="activityrollup" appid={appid} real={resolved} /> });
		mountInLeftColumn({
			doc,
			marker: NEWS_MARKER,
			appid,
			order: 20,
			boxed: true,
			render: () => <SteamSection name="activity" appid={appid} real={resolved} fallback={news} more={{ showTextBox: box }} own={getOwnUnlocks() ? own : undefined} />,
		});
	}
	// both draw nothing when there is nothing to show, as on a Steam game's page
	if (inScope('friends', true, appid)) mountInRightColumn({ doc, marker: FRIENDS_MARKER, appid, order: 0.5, render: () => <SteamSection name="friends" appid={appid} real={resolved} /> });
	if (getCardsBox()) mountInRightColumn({ doc, marker: CARDS_MARKER, appid, order: COLUMN_END, render: () => <SteamSection name="cards" appid={appid} real={resolved} /> });
	if (getWorkshopBox())
		void getAppInfo(resolved).then((info) => {
			if (!info?.has_workshop || !getWorkshopBox() || !getNonSteamWidgets() || getCurrentAppid() !== appid || getOverride(appid) !== resolved) return;
			mountInRightColumn({ doc, marker: WORKSHOP_MARKER, appid, order: COLUMN_END + 0.5, render: () => <SteamSection name="workshop" appid={appid} real={resolved} /> });
		}, () => undefined);
	if (getReviewBox()) mountInRightColumn({ doc, marker: REVIEW_MARKER, appid, order: COLUMN_END + 1, render: () => <SteamSection name="review" appid={appid} real={resolved} /> });
}

/** Steam's DLC box for a game installed from here, matched or not. What is known shows at once, the store is asked again behind it. */
function injectDlc(appid: number) {
	if (!getDlcBox() || !getNonSteamWidgets()) return;
	const show = (): void => {
		if (getCurrentAppid() !== appid || !getDlcBox() || !getNonSteamWidgets() || !dlcOf(appid)?.list.length) return;
		mountInRightColumn({ doc: getLibraryDocument(), marker: DLC_MARKER, appid, order: COLUMN_END + 0.25, render: () => <DlcSection appid={appid} /> });
	};
	show();
	void loadDlc(appid).then(show);
}
export function refreshDlc() {
	const appid = getCurrentAppid();
	removeHosts(getLibraryDocument(), DLC_MARKER);
	if (appid && isShortcutApp(appid)) injectDlc(appid);
}

/** After one of their settings changed: these sections of the open page only, the rest stays as it is. */
export function refreshSocial() {
	const appid = getCurrentAppid();
	const resolved = appid && isShortcutApp(appid) ? getOverride(appid) : 0;
	if (!appid || !resolved || !getNonSteamWidgets()) return;
	for (const m of [FEATURED_MARKER, NEWS_MARKER, FRIENDS_MARKER, CARDS_MARKER, WORKSHOP_MARKER, REVIEW_MARKER]) removeHosts(getLibraryDocument(), m);
	injectSocial(appid, resolved);
	redoNewsChip();
}

/** `appid` = the library page's own (pseudo) appid; `resolved` = the real Steam game it was matched to. */
function injectMatched(appid: number, resolved: number) {
	void replaceFiller(appid, resolved);
	if (getArtAutoUpdate()) void autoUpdateOfficial(appid, resolved);
	const doc = getLibraryDocument();
	console.log('[GamePageEnhancer] injectMatched: page appid=' + appid + ' resolved=' + resolved);

	const widgets = getNonSteamWidgets();
	if (widgets) mountInfoButton(doc, appid);

	mountLinksRow(appid, () => <MatchedLinks appid={appid} resolved={resolved} />);
	// the lookup is cached and fast, and on failure the row just omits DLC
	if (widgets) void getAppInfo(resolved).then((info) => injectAbout(appid, resolved, info));

	injectAchievements(appid, achGame(appid) ?? resolved);
	if (!widgets) return;

	injectSocial(appid, resolved);

	// Steam's own Community Content widget for the matched game, last in the left column like on a real game's page
	if (getCommunityHubEnabled() && getNativeCommunityContent()) {
		mountInLeftColumn({ doc, marker: HUB_MARKER, appid, order: 30, boxed: true, render: () => <CommunityHub appid={resolved} /> });
	}
}

function injectUnmatched(appid: number, displayName: string) {
	mountInLeftColumn({
		doc: getLibraryDocument(),
		marker: MATCH_MARKER,
		appid,
		render: () => <UnmatchedPanel appid={appid} displayName={displayName} />,
	});
}

/**
 * First visit to a non-Steam page with no match: guess automatically (once per
 * appid per plugin session; the backend also cooldown-gates repeat failures).
 * `steamid3` lets the backend use the shortcut's exe / install-folder name too.
 * The outcome (including low-confidence candidates) is kept so the "find this
 * game" panel can offer them.
 */
function tryAutoGuess(appid: number, displayName: string) {
	if (autoGuessOutcome.has(appid)) return;
	autoGuessOutcome.set(appid, { done: false, candidates: [] });

	console.log('[GamePageEnhancer] tryAutoGuess: no match for shortcut appid=' + appid + ' name=' + displayName);
	void matchByStoreId(appid, displayName)
		.catch(() => null)
		.then((byId) => {
			if (!byId) return guessByName(appid, displayName);
			autoGuessOutcome.set(appid, { done: true, candidates: [] });
			void refreshOverrideCache().then(refreshCurrentPage);
		});
}

function guessByName(appid: number, displayName: string) {
	resolveSteamId3()
		.then((steamid3) => backend.guess_appid_for_shortcut(appid, displayName, steamid3 ?? '', false))
		.then(asJson<{ ok: boolean; results?: GuessCandidate[]; applied?: boolean; error?: string }>)
		.then((result) => {
			console.log('[GamePageEnhancer] tryAutoGuess: ok=' + result.ok + ' applied=' + result.applied + ' candidates=' + (result.results?.length ?? 0));
			autoGuessOutcome.set(appid, { done: true, candidates: result.ok && !result.applied ? (result.results ?? []) : [] });
			if (result.ok && result.applied) {
				refreshOverrideCache().then(refreshCurrentPage);
			} else if (getCurrentAppid() === appid) {
				refreshCurrentPage(); // re-render the panel with the outcome
			}
		})
		.catch((e: unknown) => {
			console.warn('[GamePageEnhancer] tryAutoGuess RPC error: ' + String(e));
			autoGuessOutcome.set(appid, { done: true, candidates: [] });
			if (getCurrentAppid() === appid) refreshCurrentPage();
		});
}

export function startLibraryLinksFeature() {
	startDlc();
	onAppPage((appid) => {
		const doc = getLibraryDocument();
		// A host left over from the previous page (React can reuse the same
		// container node across games) must never leak onto this one.
		removeHosts(doc, ROW_MARKER);
		removeHosts(doc, NEWS_MARKER);
		removeHosts(doc, MATCH_MARKER);
		removeHosts(doc, ABOUT_MARKER);
		removeHosts(doc, ACH_MARKER);
		removeHosts(doc, HUB_MARKER);
		removeHosts(doc, FRIENDS_MARKER);
		removeHosts(doc, CARDS_MARKER);
		removeHosts(doc, REVIEW_MARKER);
		removeHosts(doc, WORKSHOP_MARKER);
		removeHosts(doc, DLC_MARKER);
		removeHosts(doc, FEATURED_MARKER);
		removeHosts(doc, INFO_MARKER);
		// a matched game keeps the stat remembered from last time until its achievements are loaded (no pop-in); any other page has none
		if (!isShortcutApp(appid) || achGame(appid) === undefined) removePlaybarAchievements(doc);
		closeAchievementsOverlay();
		leaveNativeGameInfo(appid);

		if (!isShortcutApp(appid)) return; // real Steam games already have all of this natively
		void showPostGameSummary(appid);
		injectDlc(appid);

		const resolved = getOverride(appid);
		console.log('[GamePageEnhancer] appid=' + appid + ' match lookup -> ' + resolved);
		if (!resolved) hideNativeGameInfo(appid); // match removed: its facts leave Steam's stores
		if (resolved) {
			injectMatched(appid, resolved);
			return;
		}
		mountLinksRow(appid, () => <EmptyLinksRow appid={appid} />);
		const console_ = achGame(appid) === 0;
		if (console_) injectAchievements(appid, 0);
		if (isExcluded(appid)) return; // excluded from matching in settings: no guessing, no "find this game" panel
		const displayName = getDisplayName(appid);
		if (!displayName) return;
		// an itch.io game is hardly ever on Steam: its page shows the game, and "Match on Steam…" stays in the About card
		if (!hasOwnPage(appid) && !console_) injectUnmatched(appid, displayName);
		tryAutoGuess(appid, displayName);
		// only once matching has ended without a match (it redraws the page when it ends): no store page fetched for a game matched a moment later
		if (autoGuessOutcome.get(appid)?.done) void injectStorePage(appid, displayName);
	});
}
