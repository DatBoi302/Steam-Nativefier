import { COMPAT_OTHER_PLUGINS } from './compat';
import { getLibraryDocument } from './dom';
import { asJson } from './bridge';
import { getCurrentAppid, onAppPage } from './pageWatcher';
import { getSizeFeed } from './prefs';
import { resolveSteamId3 } from './steamUser';
import { steamSel } from './steamSelectors';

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
// The last Size on Disk box seen on this page. That plugin patches the play bar ONCE per route change (it appends its box, with its own React
// root, to every stats section); when Steam re-renders the section (play time ticking while the game runs...) the box is gone until the next
// navigation. The same node, put back, keeps its click handler and tooltip.
let lastSize: { appid: number; node: HTMLElement } | undefined;

function keepSizeBox(root: Element) {
	const appid = getCurrentAppid();
	if (!appid) return;
	const present = root.querySelector('[data-size-on-disk]') as HTMLElement | null;
	if (present) {
		if (!lastSize || lastSize.node !== present) lastSize = { appid, node: present };
		return;
	}
	if (lastSize?.appid !== appid) return;
	if (root.querySelector('[data-gpe-pb="size"]')) return; // our own Size on disk stat is showing: playbarHost.ts hides the other plugin's box, no reason to keep it alive
	const section = root.querySelector(steamSel('playbar', 'GameStatsSection'));
	if (section && !lastSize.node.isConnected) section.appendChild(lastSize.node);
}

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
	const root = doc.querySelector(steamSel('playbar', 'PlayBar'))?.parentElement;
	if (!root) return;
	const View = (doc.defaultView as any).MutationObserver as typeof MutationObserver;
	observer = new View((records) => {
		if (records.some((r) => r.addedNodes.length || r.removedNodes.length)) {
				if (root.querySelector(SELECTOR)) mark();
				keepSizeBox(root);
			}
	});
	observer.observe(root, { childList: true, subtree: true });
}

/**
 * Size on Disk finds a non-Steam game's folder by asking Steam for the shortcut's details and waiting up to 5 s for the answer; when that is
 * slow the page gets no size at all (it only remembers a folder once it found one). We know every shortcut's folder from shortcuts.vdf, so the
 * ones it has not stored yet are filled in (its own choices, including "no folder", are never overwritten).
 */
async function feedSizeFolders() {
	if (!getSizeFeed()) return;
	try {
		const id3 = await resolveSteamId3();
		if (!id3) return;
		const r = asJson<{ ok: boolean; games?: Array<{ appid: number; dir: string }> }>(await backend.emu_game_dirs(id3));
		const KEY = 'size-on-disk:app-folders';
		const map = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string | null>;
		let added = 0;
		for (const g of r.games ?? []) {
			if (!g.dir || String(g.appid) in map) continue;
			map[String(g.appid)] = g.dir.replace(/\//g, '\\');
			added++;
		}
		if (added) {
			localStorage.setItem(KEY, JSON.stringify(map));
			console.log('[GamePageEnhancer] gave Size on Disk the folder of ' + added + ' non-Steam game(s)');
		}
	} catch (e) {
		console.warn('[GamePageEnhancer] could not prepare Size on Disk folders: ' + String(e));
	}
}

export function startStatsHarmony() {
	if (!COMPAT_OTHER_PLUGINS) return; // the other plugins are replaced by our own stats (compat.ts)
	void feedSizeFolders();
	onAppPage(() => {
		timers.forEach(clearTimeout);
		timers = [...DELAYS.map((ms) => setTimeout(mark, ms)), ...[300, 1500, 5000].map((ms) => setTimeout(watch, ms))];
		watch();
	});
}
