import { achGame, getAchievements, getAppInfo, getDisplayName, getOverride } from './matchStore';
import { getNativeCommunityContent } from './communityHub';
import { breaks } from './diag/breaks';
import { offerNativeSection } from './nativeAchievements';
import { hideNativeGameInfo, offerNativeGameInfo } from './nativeGameInfo';
import { patchSections, provideSection, rerenderPage, SHORTCUT_MIN } from './nativeSections';
import { showPostGameSummary } from './nativeSummary';
import { getBigAppid, inBigPicture, onBigPage } from './pageWatcher';
import { hookProps } from './propsHook';
import { getAchievementsEnabled, getCommunityHubEnabled, getNonSteamWidgets, getOwnUnlocks, getPlaybarHidden, playbarFor, getStatusBox, inScope } from './prefs';
import { getStorePage } from './storePage';
import { holdOwnActivity, pressLink, setOwnActivity } from './ownActivity';
import { steamPart } from './steamParts';
import { hold, isStandIn } from './steamSections';

/**
 * Non-Steam game pages in Big Picture. Its page is the same class as on the desktop, laid out as four tabs, and its sections read the same
 * stores: Steam draws everything, we only hand over the data when a page opens. Nothing of ours is put into that window, so a controller
 * moves through it as through any page. What Steam cannot draw (links, our panels, settings) stays on the desktop. See Docs/Big-Picture.md.
 */

type Given = { appid: number; achievements: string; info: string; activity: string };

/** The page that is open, and the Steam game its Activity and Friends are about. */
let social: { appid: number; real: number; letGo: (() => void)[] } | null = null;
const isSocial = (appid: number): boolean => inBigPicture() && social?.appid === appid;
const activityBox = steamPart<any>('activity box', 'Activity on non-Steam games in Big Picture', (e) => typeof e?.prototype?.OnPostStatusClicked === 'function' && typeof e.prototype.ShowMoreContent === 'function');
provideSection('activity', (appid) => isSocial(appid) && inScope('activity', true, appid) && !!activityBox());
// Steam draws it from the friends that are handed over with the achievements, and nothing without them
provideSection('friends', (appid) => isSocial(appid) && inScope('friends', true, appid));

let hub: unknown = null;
provideSection('community', (appid) => {
	if (!isSocial(appid) || !getCommunityHubEnabled()) return false;
	const Hub = getNativeCommunityContent(); // Steam loads it with the first game page: looked for here, not when the page opens
	if (Hub && hub !== Hub) {
		hookProps(Hub, (props) => (social && Number(props.appid) === social.appid ? { appid: social.real } : null));
		hub = Hub;
	}
	return !!Hub;
});

const statsBar = steamPart<any>('play bar numbers', 'Play time and last played on non-Steam games in Big Picture', (e) => typeof e?.prototype?.BUserHasContentToClaim === 'function');
/** Steam's play bar reads both numbers from the game's details, which know nothing of a shortcut; its library entry has them (`playtime.ts`). */
export function withPlaytime(props: any): Record<string, unknown> | null {
	const { overview: o, details: d } = props;
	if (!d || !(Number(o?.appid) >= SHORTCUT_MIN) || breaks.bigtime) return null;
	const hidden = playbarFor(true) ? getPlaybarHidden('nonsteam') : [];
	return {
		details: Object.create(d, {
			// not a number = Steam leaves this one out and still shows last played, which it hides at 0
			nPlaytimeForever: { get: () => (hidden.includes('playtime') ? NaN : Math.max(d.nPlaytimeForever || 0, o.minutes_playtime_forever || 0)) },
			rtLastTimePlayed: { get: () => (hidden.includes('lastplayed') ? 0 : Math.max(d.rtLastTimePlayed || 0, o.rt_last_time_played || 0)) },
		}),
	};
}

/** A click on a post goes to the page of its game, which a game that is not in the library does not have: it opens over the page that is open. */
function patchNavigator(): void {
	const win = (globalThis as any).SteamUIStore?.WindowStore?.GamepadUIMainWindowInstance;
	const nav = win?.Navigator;
	if (typeof nav?.App !== 'function') return;
	const app = nav.App.__gpeOrig ?? nav.App;
	const ours: any = (id: number, to?: { gidPartnerEvent?: string }, ...more: unknown[]) => {
		const gid = to?.gidPartnerEvent;
		if (!gid || Number(id) !== social?.real || !isStandIn((globalThis as any).appStore?.GetAppOverviewByAppID?.(id))) return app(id, to, ...more);
		const article = pressLink(gid);
		if (article && typeof nav.SteamWeb === 'function') return nav.SteamWeb(article);
		win.m_history.push({ pathname: win.m_history.location.pathname, state: { event_to_show: { appid: social.real, eventid: gid } } });
	};
	ours.__gpeOrig = app;
	nav.App = ours;
	// one's own card asks for the list of the matched game, which is empty: this game's own list has the unlocks
	const mine = nav.MyAchievements?.__gpeOrig ?? nav.MyAchievements;
	if (typeof mine !== 'function') return;
	const list: any = (id: number, ...more: unknown[]) => mine(social && Number(id) === social.real && isStandIn((globalThis as any).appStore?.GetAppOverviewByAppID?.(id)) ? social.appid : id, ...more);
	list.__gpeOrig = mine;
	nav.MyAchievements = list;
}

function giveSocial(appid: number, real: number): string {
	if (!real) return 'no match';
	const Box = activityBox();
	if (!Box) return 'Steam’s Activity was not found';
	hookProps(Box, (props) => (social && Number(props.appid) === social.appid ? { appid: social.real, showTextBox: getStatusBox() } : null));
	social = { appid, real, letGo: [hold(real, appid), holdOwnActivity(real)] };
	patchNavigator();
	if (getOwnUnlocks()) void getAchievements(achGame(appid) ?? real, appid).then((d) => setOwnActivity(real, d), () => undefined);
	return 'given';
}

function leaveSocial(): void {
	const was = social;
	social = null;
	was?.letGo.forEach((f) => f());
}
let last: Given | null = null;
let withFacts: number | null = null;

async function giveAchievements(appid: number, game: number, say: (s: string) => void): Promise<void> {
	if (!getAchievementsEnabled()) return say('switched off');
	let data = await getAchievements(game, appid);
	// nothing unlocked yet: the list as Steam shows it for a game that was never played
	if (data.ok && !data.found && game) data = await getAchievements(game, appid, true);
	if (getBigAppid() !== appid) return say('left the page');
	if (!data.ok || !data.list?.length) return say('no list');
	if (data.partial) return say('list not complete'); // Steam would count wrong
	say(offerNativeSection(appid, data, game) ? `${data.earned ?? 0} of ${data.list.length}` : 'Steam cannot draw it');
}

async function giveInfo(appid: number, resolved: number, say: (s: string) => void): Promise<void> {
	const name = getDisplayName(appid);
	const info = resolved ? await getAppInfo(resolved) : name ? await getStorePage(appid, name) : null;
	const still = (): boolean => getBigAppid() === appid;
	if (!info || !still()) return say(info ? 'left the page' : 'nothing known');
	if (await offerNativeGameInfo(appid, resolved, info, still)) {
		withFacts = appid;
		say('given');
	} else say('not given');
}

/**
 * Big Picture's router writes its path into the address of the page all of Steam runs in, and Steam leaves it there. The next reload (a theme
 * change, a plugin update, Reload UI) then asks for `/routes/library/app/1/tab/GameInfo`, gets something that is no page, opens a "Save As"
 * window for it, and Steam is left without windows. So the address the page was loaded from is put back once Big Picture is gone.
 */
export function healAddress(win: Window = window): boolean {
	const from = (win.performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.name ?? '';
	if (breaks.bigaddress || !win.location.pathname.startsWith('/routes/') || !/\/index\.html/.test(from) || new URL(from).origin !== win.location.origin) return false;
	win.history.replaceState(null, '', from);
	return true;
}

function opened(appid: number | null): void {
	leaveSocial();
	// as on the desktop: a page left behind gives Steam's stores back
	if (withFacts && withFacts !== appid) {
		hideNativeGameInfo(withFacts);
		withFacts = null;
	}
	if (!appid && !inBigPicture()) healAddress();
	if (!appid || appid < SHORTCUT_MIN) return;
	const Bar = statsBar();
	if (Bar) hookProps(Bar, (props) => (inBigPicture() ? withPlaytime(props) : null));
	patchSections(); // before the page is first drawn, so it is known when the data arrives
	if (!getNonSteamWidgets()) return;
	const given: Given = (last = { appid, achievements: '...', info: '...', activity: '...' });
	const resolved = getOverride(appid) ?? 0;
	const game = achGame(appid) ?? resolved;
	const fail = (what: 'achievements' | 'info') => (e: unknown) => {
		given[what] = String(e);
		console.warn(`[GamePageEnhancer] Big Picture, ${what}: ` + String(e));
	};
	if (game || achGame(appid) === 0) void giveAchievements(appid, game, (s) => (given.achievements = s)).catch(fail('achievements'));
	else given.achievements = 'no match';
	void giveInfo(appid, resolved, (s) => (given.info = s)).catch(fail('info'));
	try {
		given.activity = giveSocial(appid, resolved);
	} catch (e) {
		given.activity = String(e);
		console.warn('[GamePageEnhancer] Big Picture, activity: ' + String(e));
	}
	rerenderPage(appid);
	void showPostGameSummary(appid);
}

export function startBigPicture(): void {
	onBigPage(opened);
	if (!inBigPicture()) healAddress(); // left before the plugin was loaded
}

/** For Run diagnostics and by hand: what the page opened last got. */
export const bigStatus = (): Given | null => last;
(globalThis as any).__gpeBig = { status: bigStatus, open: opened };
