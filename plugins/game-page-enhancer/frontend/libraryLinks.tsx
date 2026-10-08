import { ABOUT_OPEN_HEIGHT, AboutPanel } from './aboutPanel';
import { isAboutOpen, subscribeAbout } from './aboutStore';
import { asJson } from './bridge';
import { getAboutClasses, getLibraryDocument, getSectionClasses, markNonSteamPage, mountInLeftColumn, mountRowBeforeColumns, removeHosts } from './dom';
import { LinksRow } from './linksRow';
import {
	autoGuessOutcome,
	getAppInfo,
	getDisplayName,
	getOverride,
	isShortcutApp,
	refreshOverrideCache,
	type AppInfo,
	type GuessCandidate,
} from './matchStore';
import { UnmatchedPanel } from './matchPanel';
import { NewsPanel } from './newsPanel';
import type { LinkDescriptor } from './openLink';
import { onAppPage, getCurrentAppid, refreshCurrentPage } from './pageWatcher';
import { getHideNativeNotice, getNewsCount, getNewsEnabled, getNewsMode } from './prefs';
import { INFO_MARKER, mountInfoButton } from './infoButton';
import { resolveSteamId3 } from './steamUser';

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

/**
 * `steamUrl`s: real `steam://url/<Name>/<appid>` commands for the original
 * four (confirmed working live); `steam://openurl/<https url>` (a standard
 * Steam command) for DLC and Support, which have no confirmed named route.
 * Right-click opens the https form in the OS browser; middle-click opens it in
 * a Steam browser tab. DLC only appears when the store says the game has DLC,
 * like the native row.
 */
function buildLinks(id: number, info: AppInfo | undefined): LinkDescriptor[] {
	const dlc = `https://store.steampowered.com/dlc/${id}/`;
	const support = `https://help.steampowered.com/en/wizard/HelpWithGame/?appid=${id}`;
	const links: LinkDescriptor[] = [
		{ label: 'Store Page', httpUrl: `https://store.steampowered.com/app/${id}`, steamUrl: `steam://url/StoreAppPage/${id}` },
	];
	if (info?.ok && (info.dlc_count ?? 0) > 0) {
		links.push({ label: 'DLC', httpUrl: dlc, steamUrl: `steam://openurl/${dlc}` });
	}
	links.push(
		{ label: 'Community Hub', httpUrl: `https://steamcommunity.com/app/${id}`, steamUrl: `steam://url/CommunityFilePage/${id}` },
		{
			label: 'Discussions',
			httpUrl: `https://steamcommunity.com/app/${id}/discussions/`,
			steamUrl: `steam://url/SteamPIDiscussionsPage/${id}`,
		},
		{ label: 'Guides', httpUrl: `https://steamcommunity.com/app/${id}/guides/`, steamUrl: `steam://url/SteamPIGuidesPage/${id}` },
		{ label: 'Support', httpUrl: support, steamUrl: `steam://openurl/${support}` },
	);
	return links;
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

/** `appid` = the library page's own (pseudo) appid; `resolved` = the real Steam game it was matched to. */
function injectMatched(appid: number, resolved: number) {
	const doc = getLibraryDocument();
	console.log('[GamePageEnhancer] injectMatched: page appid=' + appid + ' resolved=' + resolved);

	mountInfoButton(doc, appid);

	// Row first without waiting for store facts would flash in a DLC link late;
	// the lookup is cached and fast, and on failure the row just omits DLC.
	getAppInfo(resolved).then((info) => {
		mountRowBeforeColumns({
			doc,
			marker: ROW_MARKER,
			appid,
			order: 0,
			hostClass: `${getSectionClasses().AppDetailsSection} ${getSectionClasses().LinksSection} Panel`,
			onHost: (host) => host.setAttribute('role', 'region'),
			render: () => <LinksRow links={buildLinks(resolved, info)} />,
		});
		// directly under the play bar, above the links row -- same order as a native game's page
		mountRowBeforeColumns({
			doc,
			marker: ABOUT_MARKER,
			appid,
			order: -1,
			hostClass: `${getAboutClasses().AppGameInfoContainer} ${getAboutClasses().Glassy}`,
			onHost: (host) => bindAboutHost(host, appid),
			render: () => <AboutPanel appid={appid} resolved={resolved} />,
		});
	});

	if (getNewsEnabled()) {
		const mode = getNewsMode();
		const count = getNewsCount();
		mountInLeftColumn({
			doc,
			marker: NEWS_MARKER,
			appid,
			render: () => <NewsPanel appid={resolved} mode={mode} count={count} />,
		});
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
		});
}

export function startLibraryLinksFeature() {
	onAppPage((appid) => {
		const doc = getLibraryDocument();
		// A host left over from the previous page (React can reuse the same
		// container node across games) must never leak onto this one.
		removeHosts(doc, ROW_MARKER);
		removeHosts(doc, NEWS_MARKER);
		removeHosts(doc, MATCH_MARKER);
		removeHosts(doc, ABOUT_MARKER);
		removeHosts(doc, INFO_MARKER);

		if (!isShortcutApp(appid)) return; // real Steam games already have all of this natively

		markNonSteamPage(doc, appid, getHideNativeNotice());

		const resolved = getOverride(appid);
		console.log('[GamePageEnhancer] appid=' + appid + ' match lookup -> ' + resolved);
		if (resolved) {
			injectMatched(appid, resolved);
			return;
		}
		const displayName = getDisplayName(appid);
		if (!displayName) return;
		injectUnmatched(appid, displayName);
		tryAutoGuess(appid, displayName);
	});
}
