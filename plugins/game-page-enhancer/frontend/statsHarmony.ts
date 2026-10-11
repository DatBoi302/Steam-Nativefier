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
const DELAYS = [700, 2000, 4500, 9000];
let timers: Array<ReturnType<typeof setTimeout>> = [];

function mark() {
	const doc = getLibraryDocument();
	doc.querySelectorAll(`[data-size-on-disk]:not([${MARK}])`).forEach((el) => el.setAttribute(MARK, '1'));
}

export function startStatsHarmony() {
	onAppPage(() => {
		timers.forEach(clearTimeout);
		timers = DELAYS.map((ms) => setTimeout(mark, ms));
	});
}
