import { getLibraryDocument } from './dom';
import { onAppPage } from './pageWatcher';

/**
 * Plays nicely with two other plugins on non-Steam game pages.
 *
 * "Non-Steam Playtimes" shows a game's last-played / play-time in Steam's own stat boxes and hides every other
 * stat box that reuses those classes unless it carries `data-nsp` (`.GameStat.LastPlayed:not([data-nsp])
 * { display: none }`). "Size on Disk" builds its stat box from the very same classes, so on non-Steam games it
 * was hidden although it measured the folder fine. Marking the Size on Disk box with `data-nsp` is all it takes;
 * nothing else is touched, and it is a no-op when neither plugin is installed.
 *
 * Size on Disk adds its box up to a few seconds after the page opens (it measures the folder first), so the page is
 * checked a few times.
 */

const MARK = 'data-nsp';
const SELECTOR = `[data-size-on-disk]:not([${MARK}])`;
const DELAYS = [700, 2000, 4500, 9000];
let timers: Array<ReturnType<typeof setTimeout>> = [];
let observer: MutationObserver | undefined;

function mark() {
	const doc = getLibraryDocument();
	doc.querySelectorAll(SELECTOR).forEach((el) => el.setAttribute(MARK, '1'));
}

/**
 * Size on Disk draws a NEW box every time it refreshes (while a game runs: every few seconds) and the fresh box has no mark, so the other
 * plugin's rule hides it again: the stat row blinked and the size never stayed. A cheap observer on the play bar's parent marks each new box in the
 * same frame it appears (the callback runs before paint).
 */
function watch() {
	const doc = getLibraryDocument();
	observer?.disconnect();
	observer = undefined;
	const root = doc.querySelector('.PlayBar')?.parentElement;
	if (!root) return;
	const View = (doc.defaultView as any).MutationObserver as typeof MutationObserver;
	observer = new View((records) => {
		if (records.some((r) => r.addedNodes.length) && root.querySelector(SELECTOR)) mark();
	});
	observer.observe(root, { childList: true, subtree: true });
}

export function startStatsHarmony() {
	onAppPage(() => {
		timers.forEach(clearTimeout);
		timers = [...DELAYS.map((ms) => setTimeout(mark, ms)), ...[300, 1500, 5000].map((ms) => setTimeout(watch, ms))];
		watch();
	});
}
