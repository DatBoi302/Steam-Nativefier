import { getLibraryDocument } from './dom';
import { onAppPage } from './pageWatcher';
import { getTidyButtons } from './prefs';

/**
 * The button row on a game page (right of the play bar): our fold-all and About buttons, the heart, Steam's Manage gear and
 * whatever other plugins add (SteamGridDB's "SG", Collections+'s "C+", both cloned from the gear's container).
 *
 * "Tidy" mode (default on) puts the row in a fixed order -- fold all, About, favourite, then the Manage gear -- and tucks
 * the other plugins' buttons away: they stay in the DOM (their own click handlers keep working) as zero-width, invisible
 * items beside the gear, and appear as entries in the Manage menu instead, which clicks the hidden button. Their buttons
 * are found by the class names those plugins give them, so a plugin that is not installed simply adds nothing.
 */

const STYLE_ID = 'gpe-tidy-styles';
const STYLE_VERSION = '1';
const ATTR = 'data-gpe-tidy';
const ROW = 'html[' + ATTR + '] .AppButtonsContainer';

type Tucked = { selector: string; label: string; order: number };

const TUCKED: Tucked[] = [
	{ selector: '.easygrid-button', label: 'SteamGridDB…', order: 2 },
	{ selector: '.coll-plus-app-button', label: 'Collections+…', order: 3 },
];

const CSS = `
${ROW} > [data-gpe-collapse-all] { order: -4; }
${ROW} > [data-gpe-info], ${ROW} > .MenuButton:has(.SVGIcon_Information) { order: -3; }
${ROW} > .FavoriteButton { order: -2; }
${ROW} > .MenuButtonContainer { order: 1; }
${TUCKED.map((t) => `${ROW} > ${t.selector}`).join(',\n')} { flex: 0 0 0 !important; width: 0 !important; min-width: 0 !important; margin: 0 !important; padding: 0 !important; overflow: hidden !important; opacity: 0 !important; pointer-events: none !important; }
${TUCKED.map((t) => `${ROW} > ${t.selector} { order: ${t.order}; }`).join('\n')}
`;

/** Applies (or removes) the tidy layout on the library window; called at start-up, on every page and when the setting changes. */
export function applyTidyButtons() {
	const doc = getLibraryDocument();
	if (!doc?.documentElement) return;
	if (getTidyButtons()) {
		let style = doc.getElementById(STYLE_ID) as HTMLStyleElement | null;
		if (!style) {
			style = doc.createElement('style');
			style.id = STYLE_ID;
			doc.head.appendChild(style);
		}
		if (style.getAttribute('data-v') !== STYLE_VERSION) {
			style.setAttribute('data-v', STYLE_VERSION);
			style.textContent = CSS;
		}
		doc.documentElement.setAttribute(ATTR, '1');
	} else {
		doc.documentElement.removeAttribute(ATTR);
	}
}

export function startPageButtons() {
	applyTidyButtons();
	onAppPage(() => applyTidyButtons());
}

const ITEM_ATTR = 'data-gpe-tucked';

/**
 * Adds the tucked buttons to a Manage menu opened from the page's gear: after our "Open save location" item, else after
 * "Browse local files", else at the end. `closeMenu` dismisses the menu before the hidden button is clicked.
 */
export function decorateManageMenu(menu: Element, doc: Document, closeMenu: () => void) {
	if (!getTidyButtons() || menu.querySelector(`[${ITEM_ATTR}]`)) return;
	const items = Array.from(menu.querySelectorAll('.contextMenuItem'));
	let anchor: Element | undefined = menu.querySelector('[data-gpe-savemenu]') ?? items.find((i) => /browse local files/i.test(i.textContent ?? '')) ?? items[items.length - 1];
	if (!anchor) return;
	for (const t of TUCKED) {
		if (!doc.querySelector(`.AppButtonsContainer > ${t.selector}`)) continue;
		const item = anchor.cloneNode(false) as HTMLElement;
		item.setAttribute(ITEM_ATTR, t.selector);
		item.textContent = t.label;
		item.addEventListener('click', () => {
			closeMenu();
			// the menu has to be gone first: SteamGridDB's own menu is anchored to its (hidden) button
			setTimeout(() => (doc.querySelector(`.AppButtonsContainer > ${t.selector}`) as HTMLElement | null)?.click(), 60);
		});
		anchor.after(item);
		anchor = item;
	}
}
