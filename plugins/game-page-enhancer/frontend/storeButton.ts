import { Millennium } from 'millennium';
import { attention } from './attention';
import { onCloud } from './cloudSaves';
import { ensureStyles, getLibraryDocument } from './dom';
import { openGameWindow } from './gameWindowOpen';
import { copyOf } from './importer';
import { onDownloads } from './itchInstall';
import { getCurrentAppid, onAppPage } from './pageWatcher';
import { steamClass, steamSel } from './steamSelectors';
import { storeMark, STORE_PATHS } from './storeGlyphs';
import { careGame, keeper, onCare, SHORT } from './storeUpdates';

/**
 * The store a linked game is from, as the first of the round buttons in the play bar: opens the game's window. A dot says that something there waits
 * for the user (attention.ts). The button is Steam's, so themes dress it like its
 * neighbours; the logo has the ink of their icons, also where a theme swaps those for a font.
 */
export const STORE_MARKER = 'data-gpe-fromstore';

function sync(): void {
	const id = getCurrentAppid();
	if (!id) return;
	const calls = keeper(id) ? attention(id) : [];
	for (const b of Array.from(getLibraryDocument().querySelectorAll<HTMLElement>(`[${STORE_MARKER}]`))) {
		const store = SHORT[b.getAttribute(STORE_MARKER) as keyof typeof SHORT] ?? '';
		const text = [store, ...calls.map((c) => c.text)].join(' · ');
		if (b.title !== text && b.getAttribute('data-gpe-tip') !== text) b.title = text; // (tooltip.ts has taken the title away: given back, the browser would show its own bubble)
		b.setAttribute('aria-label', text);
		b.toggleAttribute('data-call', calls.length > 0);
	}
}

function mount(appid: number): void {
	const store = keeper(appid) ? careGame(appid)?.store ?? copyOf(appid)?.store : undefined;
	if (!store || !STORE_PATHS[store]) return;
	const doc = getLibraryDocument();
	ensureStyles(doc);
	Millennium.findElement(doc, steamSel('playbar', 'AppButtonsContainer'), 5000)
		.then((rows) => {
			if (getCurrentAppid() !== appid) return;
			rows.forEach((row) => {
				const there = row.querySelector(`[${STORE_MARKER}]`);
				if (there?.getAttribute(STORE_MARKER) === store) return;
				there?.remove();
				const b = doc.createElement('div');
				b.setAttribute(STORE_MARKER, store);
				b.className = `${steamClass('playbar', 'MenuButton')} Focusable`;
				b.tabIndex = 0;
				b.setAttribute('role', 'button');
				b.innerHTML = `${storeMark(store, 'gpe-fs')}`;
				const go = (): void => {
					const id = getCurrentAppid();
					if (id) openGameWindow(id, { page: attention(id)[0]?.page ?? 'updates' });
				};
				b.addEventListener('click', go);
				b.addEventListener('keydown', (e) => {
					if (e.key !== 'Enter' && e.key !== ' ') return;
					e.preventDefault();
					go();
				});
				row.append(b); // last: some themes hand out their icons by the place in the row, counted from the front (what is seen is ordered by CSS)
			});
			sync();
		})
		.catch((e: unknown) => console.warn('[GamePageEnhancer] store button: ' + String(e)));
}

export function startStoreButton(): void {
	onAppPage((appid) => {
		getLibraryDocument().querySelectorAll(`[${STORE_MARKER}]`).forEach((b) => b.remove());
		mount(appid);
		// what the copy is may be known a moment after the page opens
		setTimeout(() => getCurrentAppid() === appid && mount(appid), 2500);
	});
	onCare(sync);
	onCloud(sync);
	onDownloads(sync);
}
