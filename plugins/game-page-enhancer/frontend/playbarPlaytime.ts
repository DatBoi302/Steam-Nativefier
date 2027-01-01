import { breaks } from './diag/breaks';
import { isShortcutApp } from './matchStore';
import { registerStat } from './playbarHost';
import { playtimeSummary } from './playtime';
import { steamClass } from './steamSelectors';
import { steamDate, steamWord } from './steamWords';

/**
 * "Play time" and "Last played" for non-Steam games whose numbers Steam's own boxes do not show.
 *
 * Steam draws those two boxes from the game's app DETAILS (`nPlaytimeForever`), which only hold what Steam itself tracked for that exact
 * shortcut. Hours imported from another plugin, and sessions Steam credited to a different id (Over the Hill: the process was tracked under
 * the low 24 bits of the shortcut id), never reach them, so the page showed no box although this plugin has the numbers (`playtime.ts`).
 * Here the boxes are drawn from our record when Steam shows none itself (details say 0) or counted less than we did; then ours takes the place
 * of Steam's (`over`, playbarHost.ts hides the other), so a game never gets two. Placed,
 * ordered and hidden through the same play bar settings as Steam's own (ids `playtime` / `lastplayed`).
 */

/** Steam's own box has a solid clock here, and no icon at all on "Last Played". */
const CLOCK = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM11 6.5h2v5l3.6 2.4-1.1 1.7L11 12.6z"/></svg>';

type Info = { text: string; tip: string; over?: boolean };

/** "22 minutes", "1.5 hours", "134 hours" (the way Steam words it). */
export function formatPlayTime(minutes: number): string {
	if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
	const h = minutes / 60;
	return h >= 100 ? `${Math.round(h)} hours` : `${Math.round(h * 10) / 10} hours`;
}

/** "Today", "Yesterday", "Oct 17" (with the year when it is not this one). */
export function formatLastPlayed(epoch: number, now = new Date()): string {
	const d = new Date(epoch * 1000);
	const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
	const diff = Math.round((day(now) - day(d)) / 86_400_000);
	if (diff === 0) return steamWord('Today');
	if (diff === 1) return steamWord('Yesterday');
	return steamDate(epoch, false, now);
}

export function box(doc: Document, label: string, icon: string, info: Info): HTMLElement {
	const cls = (name: string) => steamClass('playbar', name);
	const el = doc.createElement('div');
	el.className = `${cls('GameStat')} ${cls('ClickablePlayBarItem')}`; // not `LastPlayed` / `Playtime`: other plugins hide unmarked boxes that carry them
	el.title = info.tip;
	el.innerHTML = `${icon && `<div class="${cls('GameStatIcon')}">${icon}</div>`}<div class="${cls('GameStatRight')}"><div class="${cls('PlayBarLabel')}">${label}</div><div class="${cls('PlayBarDetailLabel')}">${info.text.replace(/</g, '&lt;')}</div></div>`;
	return el;
}

export const playTimeBox = (doc: Document, info: Info): HTMLElement => box(doc, 'Play Time', breaks.pticon ? CLOCK.replace('currentColor', 'none') : CLOCK, info);
export const lastPlayedBox = (doc: Document, info: Info): HTMLElement => box(doc, 'Last Played', '', info);

/** Minutes Steam itself counted for this shortcut (0 = it shows no box of its own). */
function steamMinutes(appid: number): Promise<number> {
	return new Promise((resolve) => {
		const sc = (globalThis as any).SteamClient;
		let done = false;
		const t = setTimeout(() => !done && ((done = true), resolve(0)), 4000);
		const h = sc?.Apps?.RegisterForAppDetails?.(appid, (d: { nPlaytimeForever?: number }) => {
			if (done) return;
			done = true;
			clearTimeout(t);
			h?.unregister?.();
			resolve(d?.nPlaytimeForever ?? 0);
		});
	});
}

async function ours(appid: number): Promise<{ f: number; w: number; l: number; h?: boolean; steam: number } | null> {
	if (!isShortcutApp(appid)) return null;
	const s = playtimeSummary(appid);
	if (!s || s.f <= 0) return null;
	const steam = await steamMinutes(appid);
	// Steam counted something, but less than we did (it only saw part of the sessions): ours wins and replaces Steam's box
	return steam > 0 && s.f <= steam && !s.h ? null : { ...s, steam };
}

registerStat<Info>({
	id: 'playtime',
	label: 'Play time',
	scopes: ['nonsteam'],
	refreshMs: 60_000,
	build: playTimeBox,
	compute: async (appid) => {
		const s = await ours(appid);
		return s ? { text: formatPlayTime(s.f), tip: s.w ? `${formatPlayTime(s.w)} in the last two weeks` : 'Counted by this plugin', over: s.steam > 0 } : null;
	},
});

registerStat<Info>({
	id: 'lastplayed',
	label: 'Last played',
	scopes: ['nonsteam'],
	refreshMs: 60_000,
	build: lastPlayedBox,
	compute: async (appid) => {
		const s = await ours(appid);
		return s && s.l ? { text: formatLastPlayed(s.l), tip: new Date(s.l * 1000).toLocaleString(), over: s.steam > 0 } : null;
	},
});
