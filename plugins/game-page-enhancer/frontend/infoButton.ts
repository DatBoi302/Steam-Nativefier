import { Millennium, findClassModule } from 'millennium';
import { isAboutOpen, subscribeAbout, toggleAbout } from './aboutStore';
import { ensureStyles } from './dom';
import { getCurrentAppid } from './pageWatcher';

/**
 * The native-style "i in a circle" details button, injected into the play
 * bar's button group (`.AppButtonsContainer`) just left of the favourite
 * heart -- where a real game's info button sits. It expands/collapses the
 * About panel. Markup copied from a real game's DOM (2026-10-08):
 *
 *   div.MenuButton.Focusable[role=button] > div.DotDotDot > svg.SVGIcon_Button.SVGIcon_Information
 *
 * Non-Steam pages have no info button of their own (only the gear and the
 * heart). Built as plain DOM (no React root): it's one static icon.
 */

export const INFO_MARKER = 'data-gpe-info';

const INFO_SVG =
	'<svg version="1.1" xmlns="http://www.w3.org/2000/svg" class="SVGIcon_Button SVGIcon_Information" x="0px" y="0px" width="256px" height="256px" viewBox="0 0 256 256">' +
	'<polyline class="I" points="86.883,110.957 152.894,110.957 152.894,181.406 177.117,181.406 177.117,202.485 86.883,202.485 86.883,181.775 109.441,181.775 109.441,130.372 86.883,130.372 "></polyline>' +
	'<circle class="I" cx="128.47" cy="67.607" r="25.517"></circle>' +
	'<circle fill="none" stroke="#000000" stroke-width="14" stroke-miterlimit="10" cx="128" cy="128" r="116.833"></circle></svg>';

/** hashed class + literal name, like native markup (falls back to the literal alone). */
function pairOf(bag: Record<string, string> | undefined, name: string): string {
	return bag?.[name] ? `${bag[name]} ${name}` : name;
}

export function mountInfoButton(doc: Document, appid: number) {
	ensureStyles(doc);
	Millennium.findElement(doc, '.AppButtonsContainer', 5000)
		.then((nodes) => {
			if (getCurrentAppid() !== appid) return;
			nodes.forEach((container) => {
				if (container.querySelector(`[${INFO_MARKER}]`)) return;
				const favourite = container.querySelector('.FavoriteButton');
				const menuBag = findClassModule((m: Record<string, string>) => !!(m?.MenuButton && m?.FavoriteButton)) as Record<string, string> | undefined;
				const dotsBag = findClassModule((m: Record<string, string>) => !!m?.DotDotDot) as Record<string, string> | undefined;

				const button = doc.createElement('div');
				button.setAttribute(INFO_MARKER, 'true');
				button.className = `${pairOf(menuBag, 'MenuButton')} Focusable`;
				button.tabIndex = 0;
				button.setAttribute('role', 'button');
				button.setAttribute('aria-label', 'About this game');
				button.title = 'About this game';
				button.innerHTML = `<div class="${pairOf(dotsBag, 'DotDotDot')}">${INFO_SVG}</div>`;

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
