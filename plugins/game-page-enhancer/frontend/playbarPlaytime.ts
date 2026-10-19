import { findClassModule } from 'millennium';
import { isShortcutApp } from './matchStore';
import { registerStat } from './playbarHost';
import { playtimeSummary } from './playtime';

/**
 * "Play time" and "Last played" for non-Steam games whose numbers Steam's own boxes do not show.
 *
 * Steam draws those two boxes from the game's app DETAILS (`nPlaytimeForever`), which only hold what Steam itself tracked for that exact
 * shortcut. Hours imported from another plugin, and sessions Steam credited to a different id (Over the Hill: the process was tracked under
 * the low 24 bits of the shortcut id), never reach them, so the page showed no box although this plugin has the numbers (`playtime.ts`).
 * Here the boxes are drawn from our record, but only when Steam shows none itself (details say 0), so a game never gets two. Placed,
 * ordered and hidden through the same play bar settings as Steam's own (ids `playtime` / `lastplayed`).
 */

type Bag = Record<string, string>;
const pair = (bag: Bag | undefined, name: string) => (bag?.[name] ? `${bag[name]} ${name}` : name);

const CLOCK = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
const CAL = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>';

type Info = { text: string; tip: string };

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
	if (diff === 0) return 'Today';
	if (diff === 1) return 'Yesterday';
	const base = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
	return d.getFullYear() === now.getFullYear() ? base : `${base}, ${d.getFullYear()}`;
}

function box(doc: Document, label: string, icon: string, info: Info): HTMLElement {
	const stat = findClassModule((m: Bag) => !!(m?.MiniAchievements && m?.GameStatRight)) as Bag | undefined;
	const el = doc.createElement('div');
	el.className = `${pair(stat, 'GameStat')} ${pair(stat, 'ClickablePlayBarItem')}`; // not `LastPlayed` / `Playtime`: other plugins hide unmarked boxes that carry them
	el.title = info.tip;
	el.innerHTML = `<div class="${pair(stat, 'GameStatIcon')}">${icon}</div><div class="${pair(stat, 'GameStatRight')}"><div class="${pair(stat, 'PlayBarLabel')}">${label}</div><div class="${pair(stat, 'PlayBarDetailLabel')}">${info.text.replace(/</g, '&lt;')}</div></div>`;
	return el;
}

/** What Steam knows for this shortcut: when it already shows its own boxes (it has play time), ours stay away. */
function steamHasPlaytime(appid: number): Promise<boolean> {
	return new Promise((resolve) => {
		const sc = (globalThis as any).SteamClient;
		let done = false;
		const t = setTimeout(() => !done && ((done = true), resolve(false)), 4000);
		const h = sc?.Apps?.RegisterForAppDetails?.(appid, (d: { nPlaytimeForever?: number }) => {
			if (done) return;
			done = true;
			clearTimeout(t);
			h?.unregister?.();
			resolve((d?.nPlaytimeForever ?? 0) > 0);
		});
	});
}

async function ours(appid: number): Promise<{ f: number; w: number; l: number } | null> {
	if (!isShortcutApp(appid)) return null;
	const s = playtimeSummary(appid);
	if (!s || s.f <= 0) return null;
	return (await steamHasPlaytime(appid)) ? null : s;
}

registerStat<Info>({
	id: 'playtime',
	label: 'Play time',
	scopes: ['nonsteam'],
	refreshMs: 60_000,
	build: (doc, info) => box(doc, 'Play Time', CLOCK, info),
	compute: async (appid) => {
		const s = await ours(appid);
		return s ? { text: formatPlayTime(s.f), tip: s.w ? `${formatPlayTime(s.w)} in the last two weeks` : 'Counted by Game Page Enhancer' } : null;
	},
});

registerStat<Info>({
	id: 'lastplayed',
	label: 'Last played',
	scopes: ['nonsteam'],
	refreshMs: 60_000,
	build: (doc, info) => box(doc, 'Last Played', CAL, info),
	compute: async (appid) => {
		const s = await ours(appid);
		return s && s.l ? { text: formatLastPlayed(s.l), tip: new Date(s.l * 1000).toLocaleString() } : null;
	},
});
