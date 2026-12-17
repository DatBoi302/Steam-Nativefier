import { getLibraryDocument } from './dom';
import { showLinkMenuFor, type LinkDescriptor } from './openLink';
import { getCurrentAppid, onAppPage } from './pageWatcher';
import { steamSel } from './steamSelectors';

/**
 * Right-click on Steam's own Store Page / DLC / Community Hub row (a real Steam game, not our copy of that row).
 * The menu is the same one our buttons use: Open in Steam, Open in Browser, Copy Link.
 */

const OFF = '__gpeNativeLinkMenuOff';

/** The buttons by Steam's own text tokens, so the menu works in every Steam language. */
const TOKENS: Record<string, string> = {
	'store page': 'AppDetails_Links_Store',
	dlc: 'AppDetails_Links_DLC',
	'community hub': 'AppDetails_Links_Community',
	'points shop': 'AppDetails_Links_PointsShop',
	discussions: 'AppDetails_Link_Discussions',
	guides: 'AppDetails_Link_Guides',
	workshop: 'AppDetails_Link_Workshop',
	market: 'AppDetails_Link_Market',
	support: 'AppDetails_Link_Support',
};
const plain = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
function buttonName(label: string): string {
	const want = plain(label);
	const loc = (globalThis as any).LocalizationManager;
	for (const [name, token] of Object.entries(TOKENS)) if (plain(loc?.LocalizeString?.('#' + token)) === want) return name;
	return want;
}

function linkFor(appid: number, label: string): LinkDescriptor | null {
	const name = buttonName(label);
	const store = `https://store.steampowered.com/app/${appid}`;
	const dlc = `https://store.steampowered.com/dlc/${appid}/`;
	const hub = `https://steamcommunity.com/app/${appid}`;
	const points = `https://store.steampowered.com/points/shop/app/${appid}`;
	const support = `https://help.steampowered.com/en/wizard/HelpWithGame/?appid=${appid}`;
	const byName: Record<string, LinkDescriptor> = {
		'store page': { label: 'Store Page', httpUrl: store, steamUrl: `steam://url/StoreAppPage/${appid}` },
		dlc: { label: 'DLC', httpUrl: dlc, steamUrl: `steam://openurl/${dlc}` },
		'community hub': { label: 'Community Hub', httpUrl: hub, steamUrl: `steam://url/GameHub/${appid}` },
		'points shop': { label: 'Points Shop', httpUrl: points, steamUrl: `steam://openurl/${points}` },
		discussions: { label: 'Discussions', httpUrl: `${hub}/discussions/`, steamUrl: `steam://url/GameHubDiscussions/${appid}` },
		guides: { label: 'Guides', httpUrl: `${hub}/guides/`, steamUrl: `steam://url/GameHubGuides/${appid}` },
		workshop: { label: 'Workshop', httpUrl: `${hub}/workshop/`, steamUrl: `steam://url/SteamWorkshopPage/${appid}` },
		market: { label: 'Market', httpUrl: `https://steamcommunity.com/market/search?appid=${appid}`, steamUrl: `steam://url/CommunityMarketApp/${appid}` },
		support: { label: 'Support', httpUrl: support, steamUrl: `steam://url/HelpAppPage/${appid}` },
	};
	return byName[name] ?? null;
}

function onMenu(ev: Event) {
	const e = ev as MouseEvent;
	const t = e.target as Element | null;
	if (!t?.closest || t.closest('[data-gpe-links]')) return;
	const anchor = t.closest(steamSel('links', 'Anchor'));
	if (!anchor) return;
	const section = anchor.closest(steamSel('links', 'LinksSection'));
	if (!section || section.hasAttribute('data-gpe-links') || section.closest('[data-gpe-links]')) return;
	const appid = getCurrentAppid();
	const link = appid ? linkFor(appid, anchor.textContent ?? '') : null;
	if (!link) return;
	e.preventDefault();
	e.stopPropagation();
	showLinkMenuFor(e, anchor as HTMLElement, link, 'native');
}

/** One listener on the library document. Steam redraws the row; the listener does not care. */
export function startNativeLinkMenu() {
	let armed: Document | undefined;
	const arm = () => {
		const doc = getLibraryDocument();
		const popup = (window as any).g_PopupManager?.GetExistingPopup?.('SP Desktop_uid0');
		if (!popup?.window?.document || doc !== popup.window.document || armed === doc) return;
		// a reloaded plugin takes over from the copy before it (the window can outlive the plugin)
		const root = doc.documentElement as any;
		try {
			root[OFF]?.();
		} catch {
			/* the old copy is gone */
		}
		doc.addEventListener('contextmenu', onMenu, true);
		root[OFF] = () => doc.removeEventListener('contextmenu', onMenu, true);
		armed = doc;
	};
	arm();
	onAppPage(() => arm());
}
