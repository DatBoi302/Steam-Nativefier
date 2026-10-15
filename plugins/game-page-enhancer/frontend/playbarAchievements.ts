import { findClassModule } from 'millennium';
import { getCurrentAppid } from './pageWatcher';

/**
 * The "Achievements 14/32 ▬▬▬" stat in the play bar, next to Last played / Play time, for non-Steam games whose
 * achievements we read from emulator saves (a real game shows this natively). Built from the same classes (hashed + literal,
 * resolved at runtime) and the same markup as Steam's `MiniAchievements` stat, so it takes the skin's look; clicking it
 * scrolls to the Achievements section.
 *
 *   div.GameStat.MiniAchievements
 *     div.GameStatIcon.AchievementSVG > svg
 *     div.GameStatRight > div.PlayBarLabel + div.AchievementProgressRow > (div.PlayBarDetailLabel.AchievementCountLabel + div.DetailsProgressContainer > div.DetailsProgressBar)
 */

export const PLAYBAR_ACH_MARKER = 'data-gpe-pb-ach';

type Bag = Record<string, string>;

const ICON =
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36" fill="none"><path fill="currentColor" fill-rule="evenodd" clip-rule="evenodd" d="M9.64304 9.49988L6.39294 12.8055L9.64304 16.1112V20.8333H14.2858L18.0001 24.6111L21.7143 20.8333H26.3573V16.111L29.6072 12.8055L26.3573 9.50012V4.77777H21.7143L18.0001 1L14.2858 4.77777H9.64304V9.49988ZM22.6432 12.8056C22.6432 15.4136 20.5645 17.5278 18.0004 17.5278C15.4362 17.5278 13.3575 15.4136 13.3575 12.8056C13.3575 10.1976 15.4362 8.08334 18.0004 8.08334C20.5645 8.08334 22.6432 10.1976 22.6432 12.8056Z"></path><path fill="currentColor" d="M5 30.2778L8.25 24.6111H12.4286L15.6786 27.9167L11.5 35L9.17857 30.2778H5Z"></path><path fill="currentColor" d="M30.9999 30.2778L27.7499 24.6111H23.5713L20.3213 27.9167L24.4999 35L26.8213 30.2778H30.9999Z"></path></svg>';

const pair = (bag: Bag | undefined, name: string) => (bag?.[name] ? `${bag[name]} ${name}` : name);

type Progress = { earned: number; total: number };
let current: { appid: number; progress: Progress } | undefined;
let observer: MutationObserver | undefined;
let timers: Array<ReturnType<typeof setTimeout>> = [];

function build(doc: Document, { earned, total }: Progress): HTMLElement {
	const stat = findClassModule((m: Bag) => !!(m?.MiniAchievements && m?.GameStatRight)) as Bag | undefined;
	const bar = findClassModule((m: Bag) => !!m?.DetailsProgressContainer) as Bag | undefined;
	const pct = total > 0 ? Math.round((100 * earned) / total) : 0;
	const el = doc.createElement('div');
	el.setAttribute(PLAYBAR_ACH_MARKER, '1');
	el.className = `${pair(stat, 'GameStat')} ${pair(stat, 'MiniAchievements')}`;
	el.style.cursor = 'pointer';
	el.innerHTML =
		`<div class="${pair(stat, 'GameStatIcon')} ${pair(stat, 'AchievementSVG')}">${ICON}</div>` +
		`<div class="${pair(stat, 'GameStatRight')}">` +
		`<div class="${pair(stat, 'PlayBarLabel')}">Achievements</div>` +
		`<div class="${pair(stat, 'AchievementProgressRow')}">` +
		`<div class="${pair(stat, 'PlayBarDetailLabel')} ${pair(stat, 'AchievementCountLabel')}">${earned}/${total}</div>` +
		`<div role="progressbar" aria-valuenow="${pct}" class="${pair(bar, 'DetailsProgressContainer')}"><div class="${pair(bar, 'DetailsProgressBar')}" style="width: ${pct}%;"></div></div>` +
		`</div></div>`;
	el.addEventListener('click', () => {
		const target = doc.querySelector('[data-gpe-ach]');
		(target as HTMLElement | null)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
	});
	return el;
}

function ensure(doc: Document) {
	if (!current || getCurrentAppid() !== current.appid) return;
	doc.querySelectorAll('[class*="GameStatsSection"]').forEach((section) => {
		if (section.querySelector(`[${PLAYBAR_ACH_MARKER}]`)) return;
		// the boxes are direct children of the section on a real game, one level down while a plugin (Size on Disk) is the only one drawing
		const stats = Array.from(section.querySelectorAll('.tool-tip-source, .GameStat')).filter((c) => c.parentElement === section || c.parentElement?.parentElement === section);
		const last = stats[stats.length - 1];
		const box = build(doc, current!.progress);
		if (last) last.after(box);
		else (section.firstElementChild ?? section).appendChild(box);
		// the wrapper another plugin draws its box in is a plain block: lay the boxes out in a row like the section itself does
		const row = box.parentElement;
		if (row && row !== section && doc.defaultView?.getComputedStyle(row).display === 'block') row.style.display = 'flex';
	});
}

export function removePlaybarAchievements(doc: Document) {
	timers.forEach(clearTimeout);
	timers = [];
	observer?.disconnect();
	observer = undefined;
	current = undefined;
	doc.querySelectorAll(`[${PLAYBAR_ACH_MARKER}]`).forEach((n) => n.remove());
}

/** Shows (or updates) the stat for this page; keeps it in place if the play bar re-renders. */
export function mountPlaybarAchievements(doc: Document, appid: number, progress: Progress) {
	// the same numbers for the same page: nothing to rebuild (tearing the stat down and putting it back is a visible blink in the play bar)
	if (current && current.appid === appid && current.progress.earned === progress.earned && current.progress.total === progress.total && observer && doc.querySelector(`[${PLAYBAR_ACH_MARKER}]`)) return;
	removePlaybarAchievements(doc);
	if (!progress.total) return;
	current = { appid, progress };
	ensure(doc);
	timers = [400, 1200, 3000].map((ms) => setTimeout(() => ensure(doc), ms));
	const root = doc.querySelector('.PlayBar')?.parentElement ?? doc.body;
	const View = (doc.defaultView as any).MutationObserver as typeof MutationObserver;
	// While a game runs, other plugins (Non-Steam Playtimes, Size on Disk) rewrite this row every few seconds and drop our box. An
	// observer callback runs before the next paint, so putting the box back right here leaves no frame without it (a delayed re-add blinked).
	observer = new View((records) => {
		const touched = records.some((r) => {
			const t = r.target as Element;
			return !!t.closest?.('[class*="GameStatsSection"]') || Array.from(r.addedNodes).some((n) => n.nodeType === 1 && String((n as Element).className).includes('GameStat'));
		});
		if (touched) ensure(doc);
	});
	observer.observe(root, { childList: true, subtree: true });
}
