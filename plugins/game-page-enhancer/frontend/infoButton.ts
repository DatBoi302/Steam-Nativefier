import { Millennium } from 'millennium';
import { isAboutOpen, subscribeAbout, toggleAbout } from './aboutStore';
import { ensureStyles } from './dom';
import { getCurrentAppid } from './pageWatcher';
import { steamClass, steamSel } from './steamSelectors';

/**
 * The native-style "i in a circle" details button, injected into the play
 * bar's button group (`.AppButtonsContainer`) just left of the favourite
 * heart -- where a real game's info button sits. It expands/collapses the
 * About panel. Built like a real game's (2026-12):
 *
 *   div.MenuButton.Focusable[role=button] > div.DotDotDot > svg.InfoIcon
 *
 * Non-Steam pages have no info button of their own (only the gear and the
 * heart). Built as plain DOM (no React root): it's one static icon.
 */

export const INFO_MARKER = 'data-gpe-info';

/** Steam's info mark since 2026-12: a full disc with the i cut out. Its class carries the size and what a theme says about it. */
const infoSvg = (): string =>
	`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36" width="22" height="22" fill="none" class="${steamClass('playbar', 'InfoIcon')}">` +
	'<path fill="currentColor" fill-rule="evenodd" clip-rule="evenodd" d="M18 3a15 15 0 1 0 0 30 15 15 0 0 0 0-30Zm2.5 23h-5V16h5v10ZM18 14a3 3 0 1 1 0-6 3 3 0 0 1 0 6Z"></path></svg>';

export function mountInfoButton(doc: Document, appid: number) {
	ensureStyles(doc);
	Millennium.findElement(doc, steamSel('playbar', 'AppButtonsContainer'), 5000)
		.then((nodes) => {
			if (getCurrentAppid() !== appid) return;
			nodes.forEach((container) => {
				if (container.querySelector(`[${INFO_MARKER}]`)) return;
				const favourite = container.querySelector(steamSel('playbar', 'FavoriteButton'));

				const button = doc.createElement('div');
				button.setAttribute(INFO_MARKER, 'true');
				button.className = `${steamClass('playbar', 'MenuButton')} Focusable`;
				button.tabIndex = 0;
				button.setAttribute('role', 'button');
				button.setAttribute('aria-label', 'About this game');
				button.title = 'About this game';
				button.innerHTML = `<div class="${steamClass('playbar', 'DotDotDot')}">${infoSvg()}</div>`;

				const sync = () => button.classList.toggle('gpe-on', isAboutOpen(appid));
				sync();
				const unsubscribe = subscribeAbout(() => {
					if (!button.isConnected) return unsubscribe();
					sync();
				});
				button.addEventListener('click', () => toggleAbout(appid));
				button.addEventListener('keydown', (e) => {
					if (e.key === 'Enter' || e.key === ' ') {
						e.preventDefault();
						toggleAbout(appid);
					}
				});

				container.insertBefore(button, favourite);
			});
		})
		.catch((e: unknown) => console.warn('[GamePageEnhancer] info button: .AppButtonsContainer not found: ' + String(e)));
}
