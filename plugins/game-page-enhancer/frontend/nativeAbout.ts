import { Millennium } from 'millennium';
import { isAboutOpen, setAboutOpen, subscribeAbout } from './aboutStore';
import { breaks } from './diag/breaks';
import { getLibraryDocument } from './dom';
import { isShortcutApp } from './matchStore';
import { getCurrentAppid, onAppPage, onNavigate } from './pageWatcher';
import { hasSteamClass, steamSel } from './steamSelectors';

/**
 * Steam remembers per game whether the About panel is open (a set on its page component, until it restarts), but the component itself stays
 * when one game's page follows another's, and with it the panel of the game before. So on real games the panel follows the same rule as our
 * own: per game, remembered for the session, starting from the "About starts open" setting. The state is put on Steam's component, without its
 * animation; the info button is pressed only when the component is not found (that shows a short fold, and on a scrolled page it only scrolls).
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

type Page = { state?: any; setState(s: any): void; constructor: { s_setGameInfoVisible?: Set<number> } };
let known: Set<number> | undefined;

/** Steam's page component around the panel. */
function pageOf(panel: Element): Page | null {
	const key = Object.keys(panel).find((k) => k.startsWith('__reactFiber$'));
	for (let f = key && (panel as any)[key], i = 0; f && i < 60; f = f.return, i++) {
		const s = f.stateNode as Page | null;
		if (typeof s?.setState === 'function' && typeof s.state?.bShowGameInfo === 'boolean' && 'suppressTransition' in s.state) {
			known = s.constructor.s_setGameInfoVisible instanceof Set ? s.constructor.s_setGameInfoVisible : undefined;
			return s;
		}
	}
	return null;
}

/** What Steam starts a page with that it builds anew. */
function tellSteam(appid: number): void {
	if (isAboutOpen(appid)) known?.add(appid);
	else known?.delete(appid);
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
				const want = isAboutOpen(appid);
				const page = breaks.aboutclick ? null : pageOf(panel);
				tellSteam(appid);
				if (page) {
					if (page.state.bShowGameInfo !== want) page.setState({ bShowGameInfo: want, suppressTransition: true });
				} else if (nativeOpen(doc) !== want) button.click();
			};
			attempt();
		})
		.catch(() => undefined);
}

export function startNativeAbout() {
	subscribeAbout(() => {
		const appid = getCurrentAppid();
		if (appid && !isShortcutApp(appid)) align(appid);
	});
	onNavigate((appid) => void (appid && !isShortcutApp(appid) && tellSteam(appid)));
	onAppPage((appid) => {
		if (!isShortcutApp(appid)) align(appid);
	});
}
