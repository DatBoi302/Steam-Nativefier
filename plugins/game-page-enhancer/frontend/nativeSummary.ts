import { patchSections, provideSection, rerenderPage, SHORTCUT_MIN } from './nativeSections';
import { steamPart } from './steamParts';
import { getNativeSummary, getNonSteamWidgets } from './prefs';

/**
 * Steam's Post-Game Summary (screenshots and clips from the last sessions) on non-Steam pages. The page never lists the section for a
 * shortcut, and Steam's own loader can't fill it: `SteamClient.Apps.GetAchievementsInTimeRange` never answers for a shortcut (seen
 * live 2026-12-10), so the loader stops there, and it asks the recording service for clips under the 32-bit appid instead of the
 * shortcut's 64-bit game id. So we put the screenshots and clips into Steam's session object ourselves and list the section when it
 * has something. Which captures count (Steam's time window) and the close button stay Steam's. Only shortcuts.
 * Recordings & Screenshots needs nothing: Steam lists that section for shortcuts itself.
 * The approach is from Steam Cartridges (MIT), surfaces/captures.
 */

const SECTION = 'postgamesummary';
const wanted = new Set<number>();
let last = '';

const spotlight = () => (globalThis as any).appSpotlightStore;

provideSection(SECTION, (appid) => wanted.has(appid));

const clipsPart = steamPart('game recording service', 'post-game summary', (e) => typeof e?.GetClips === 'function' && typeof e?.GetAndTrimPostGameHighlights === 'function');
async function clipsOf(appid: number, since: number): Promise<any[]> {
	const gameid = (globalThis as any).appStore?.GetAppOverviewByAppID?.(appid)?.m_gameid;
	const service = clipsPart();
	if (!gameid || !service) return [];
	const response = await service.GetClips({ game_id: String(gameid), created_after: since });
	return (response?.Body?.().clip?.() ?? []).map((c: any) => c.toObject());
}

export async function showPostGameSummary(appid: number): Promise<void> {
	if (appid < SHORTCUT_MIN) return;
	if (!getNativeSummary() || !getNonSteamWidgets()) {
		if (wanted.delete(appid)) rerenderPage(appid);
		return;
	}
	try {
		const store = spotlight();
		const apps = (globalThis as any).SteamClient?.Apps;
		if (typeof store?.GetStartOfSessionTimestamp !== 'function' || typeof apps?.GetScreenshotsInTimeRange !== 'function' || !patchSections()) return;
		const since = store.GetStartOfSessionTimestamp(appid);
		const [shots, clips] = await Promise.all([
			Promise.resolve(apps.GetScreenshotsInTimeRange(appid, since, 0)).catch(() => []),
			clipsOf(appid, since).catch(() => []),
		]);
		const data = store.GetOrCreateAppData(appid);
		data.m_bLoadedPreviousSessionData = true; // keeps Steam's loader (the one that hangs) from starting
		for (const d of (shots as any[]) ?? []) data.m_session.BAddScreenshotNotification({ strOperation: 'written', unAppID: appid, hScreenshot: d.hHandle, details: d });
		clips.forEach((c) => data.m_session.AddClip(c)); // both skip what the session already has
		const events = data.m_session.GetSessionEvents().length;
		data.m_postGameSummary = events ? data.m_session : null;
		last = `${appid}: ${events} event(s), ${clips.length} clip(s)`;
		const changed = events ? !wanted.has(appid) && !!wanted.add(appid) : wanted.delete(appid);
		if (changed) rerenderPage(appid);
	} catch (e) {
		last = `${appid}: ${String(e)}`;
		console.log('[GamePageEnhancer] post-game summary: ' + last);
	}
}

(window as any).__gpeSummary = {
	status: () => ({ enabled: getNativeSummary(), listed: [...wanted], last }),
	show: showPostGameSummary,
};
