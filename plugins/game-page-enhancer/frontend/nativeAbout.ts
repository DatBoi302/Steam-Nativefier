import { Millennium } from 'millennium';
import { isAboutOpen, setAboutOpen } from './aboutStore';
import { getLibraryDocument } from './dom';
import { isShortcutApp } from './matchStore';
import { getCurrentAppid, onAppPage } from './pageWatcher';
import { hasSteamClass, steamSel } from './steamSelectors';

/**
 * Steam keeps ONE expanded / folded state for the About panel of real games: open it on one game and the next game's page
 * opens expanded too (and a closed panel can stay "open" for a few pages). That reads as a bug, so on real games the panel
 * follows the same rule as our own: per game, remembered for the session, starting from the "Open the About Panel by
 * Default" setting. Steam's info button is the only control -- when the remembered state differs from what Steam shows on
 * arrival, the button is pressed once (a short fold / unfold), and presses by the user are recorded.
 */

const infoSel = () => `${steamSel('playbar', 'AppButtonsContainer')} ${steamSel('playbar', 'MenuButton')}:has(.SVGIcon_Information, ${steamSel('playbar', 'InfoIcon')}):not([data-gpe-info])`;
const panelSel = () => `${steamSel('gameInfoOuter', 'AppGameInfoContainer')}:not([data-gpe-about])`;
const inPageSel = () => steamSel('playbar', 'InPage');

const visible = (el: Element) => el.getBoundingClientRect().width > 0;
// the page has the button twice: in the play bar and in the sticky header that scrolls in (whose click only scrolls to the top)
const infoButton = (doc: Document) => {
	const all = Array.from(doc.querySelectorAll(infoSel())).filter(visible) as HTMLElement[];
	return all.find((b) => b.closest(inPageSel())) ?? all[all.length - 1];
};
const nativeOpen = (doc: Document) => hasSteamClass(doc.querySelector(panelSel()), 'gameInfoOuter', 'AppDetailsExpanded');

let installedDoc: Document | undefined;
let settleTimer: ReturnType<typeof setTimeout> | undefined;

function install(doc: Document) {
	installedDoc = doc;
	// the user pressing Steam's own info button: remember what it did (after its own animation started)
	doc.addEventListener(
		'click',
		(e) => {
			const hit = (e.target as Element | null)?.closest?.(infoSel());
			if (hit?.closest(inPageSel()) === null) return; // the sticky header's copy
			const appid = getCurrentAppid();
			if (!hit || appid === null || appid === undefined || isShortcutApp(appid)) return;
			clearTimeout(settleTimer);
			settleTimer = setTimeout(() => getCurrentAppid() === appid && setAboutOpen(appid, nativeOpen(doc)), 120);
		},
		true,
	);
}

function align(appid: number) {
	const doc = getLibraryDocument();
	if (installedDoc !== doc) install(doc);
	Millennium.findElement(doc, steamSel('playbar', 'AppButtonsContainer'), 5000)
		.then(() => {
			if (getCurrentAppid() !== appid) return;
			let tries = 0;
			const attempt = () => {
				if (getCurrentAppid() !== appid) return;
				const button = infoButton(doc);
				const panel = doc.querySelector(panelSel());
				if (!button || !panel) {
					if (++tries < 20) setTimeout(attempt, 100);
					return;
				}
				if (nativeOpen(doc) !== isAboutOpen(appid)) button.click();
			};
			attempt();
		})
		.catch(() => undefined);
}

export function startNativeAbout() {
	onAppPage((appid) => {
		if (!isShortcutApp(appid)) align(appid);
	});
}
