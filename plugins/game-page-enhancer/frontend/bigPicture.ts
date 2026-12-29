import { achGame, getAchievements, getAppInfo, getDisplayName, getOverride } from './matchStore';
import { breaks } from './diag/breaks';
import { offerNativeSection } from './nativeAchievements';
import { hideNativeGameInfo, offerNativeGameInfo } from './nativeGameInfo';
import { patchSections, SHORTCUT_MIN } from './nativeSections';
import { showPostGameSummary } from './nativeSummary';
import { getBigAppid, inBigPicture, onBigPage } from './pageWatcher';
import { getAchievementsEnabled, getNonSteamWidgets } from './prefs';
import { getStorePage } from './storePage';

/**
 * Non-Steam game pages in Big Picture. Its page is the same class as on the desktop, laid out as four tabs, and its sections read the same
 * stores: Steam draws everything, we only hand over the data when a page opens. Nothing of ours is put into that window, so a controller
 * moves through it as through any page. What Steam cannot draw (links, our panels, settings) stays on the desktop. See Docs/Big-Picture.md.
 */

type Given = { appid: number; achievements: string; info: string };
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
	// as on the desktop: a page left behind gives Steam's stores back
	if (withFacts && withFacts !== appid) {
		hideNativeGameInfo(withFacts);
		withFacts = null;
	}
	if (!appid && !inBigPicture()) healAddress();
	if (!appid || appid < SHORTCUT_MIN) return;
	patchSections(); // before the page is first drawn, so it is known when the data arrives
	if (!getNonSteamWidgets()) return;
	const given: Given = (last = { appid, achievements: '...', info: '...' });
	const resolved = getOverride(appid) ?? 0;
	const game = achGame(appid) ?? resolved;
	const fail = (what: 'achievements' | 'info') => (e: unknown) => {
		given[what] = String(e);
		console.warn(`[GamePageEnhancer] Big Picture, ${what}: ` + String(e));
	};
	if (game || achGame(appid) === 0) void giveAchievements(appid, game, (s) => (given.achievements = s)).catch(fail('achievements'));
	else given.achievements = 'no match';
	void giveInfo(appid, resolved, (s) => (given.info = s)).catch(fail('info'));
	void showPostGameSummary(appid);
}

export function startBigPicture(): void {
	onBigPage(opened);
	if (!inBigPicture()) healAddress(); // left before the plugin was loaded
}

/** For Run diagnostics and by hand: what the page opened last got. */
export const bigStatus = (): Given | null => last;
(globalThis as any).__gpeBig = { status: bigStatus, open: opened };
