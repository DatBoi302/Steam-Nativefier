import { findClassModule } from 'millennium';
import { asJson } from './bridge';
import { getOverride, isShortcutApp } from './matchStore';
import { getPreferredOpenMethod, openInBrowser, openInSteam } from './openLink';
import { registerStat } from './playbarHost';

/**
 * "Players" in the play bar: how many people are in the game on Steam right now (`ISteamUserStats/GetNumberOfCurrentPlayers`, key-less; only
 * the AppID is sent). Non-Steam games use the Steam game they are matched to and show nothing when they are not matched. Cached 5 minutes
 * per game by the backend (`get_player_count`), a failed answer is not asked again for a minute. Click: the SteamDB player chart.
 */

type Bag = Record<string, string>;
type Data = { count: number; at: number; real: number };
const pair = (bag: Bag | undefined, name: string) => (bag?.[name] ? `${bag[name]} ${name}` : name);

const ICON =
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17.5" cy="9" r="2.4"/><path d="M17 14.2c2.4.2 4.2 2.2 4.2 4.8"/></svg>';

async function playerCount(real: number): Promise<{ count: number; at: number } | null> {
	// the backend asks (the Steam Web API answers without CORS headers for some games, so a frontend fetch is not reliable); it caches 5 minutes and rests a minute after a failure
	try {
		const r = asJson<{ ok: boolean; count?: number; at?: number }>(await backend.get_player_count(String(real)));
		return r.ok && typeof r.count === 'number' ? { count: r.count, at: (r.at ?? Math.floor(Date.now() / 1000)) * 1000 } : null;
	} catch {
		return null;
	}
}

function build(doc: Document, d: Data): HTMLElement {
	const stat = findClassModule((m: Bag) => !!(m?.MiniAchievements && m?.GameStatRight)) as Bag | undefined;
	const el = doc.createElement('div');
	el.className = `${pair(stat, 'GameStat')} ${pair(stat, 'ClickablePlayBarItem')}`;
	const time = new Date(d.at).toTimeString().slice(0, 5);
	el.title = `Players in-game on Steam right now (updated ${time}). Click: SteamDB chart`;
	el.style.cursor = 'pointer';
	el.innerHTML =
		`<div class="${pair(stat, 'GameStatIcon')}">${ICON}</div>` +
		`<div class="${pair(stat, 'GameStatRight')}"><div class="${pair(stat, 'PlayBarLabel')}">Players</div>` +
		`<div class="${pair(stat, 'PlayBarDetailLabel')}">${d.count.toLocaleString('en-US')}</div></div>`;
	el.addEventListener('click', (e) => {
		const link = { label: 'SteamDB charts', httpUrl: `https://steamdb.info/app/${d.real}/charts/` };
		if (getPreferredOpenMethod('custom') === 'steam') openInSteam(e as any, link);
		else openInBrowser(e as any, link.httpUrl);
	});
	return el;
}

async function compute(appid: number): Promise<Data | null> {
	const real = isShortcutApp(appid) ? getOverride(appid) : appid;
	if (!real) return null;
	const r = await playerCount(real);
	return r ? { count: r.count, at: r.at, real } : null;
}

registerStat<Data>({ id: 'players', label: 'Players online', scopes: ['steam', 'nonsteam'], build, compute, refreshMs: 5 * 60_000 });
