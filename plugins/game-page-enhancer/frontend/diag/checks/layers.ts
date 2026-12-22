import { getLibraryDocument } from '../../dom';
import { LAYER } from '../../layers';
import { closeSettingsWindow, openSettingsWindow } from '../../settingsWindow';
import { closeSgdbBrowser, openSgdbBrowser } from '../../sgdbBrowser';
import { closeSignIn, openSignIn } from '../../storeSignIn';
import { register } from '../runner';
import { F, P } from '../types';
import { docked } from './storebrowser';

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Which window lies over which is decided in frontend/layers.ts alone. Asked of the page itself: what is under the middle of the window? */
register({
	id: 'ui.layers',
	group: 'settings window',
	title: 'The window opened last is in front, under Steam’s own dialogs, and Esc closes only that one',
	limitMs: 30_000,
	run: () =>
		docked(async () => {
			const doc = getLibraryDocument();
			const win = doc.defaultView as any;
			const bad: string[] = [];
			const open = (sel: string): HTMLElement | null => doc.querySelector<HTMLElement>(`body > ${sel}:not(.leaving)`);
			const front = (sel: string): boolean => !!doc.elementFromPoint(win.innerWidth / 2, win.innerHeight / 2)?.closest(sel);
			const esc = (): boolean => doc.body.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
			const settings = '[data-gpe-settings]';
			const card = '.gpe-signin-host';
			const studio = '[data-gpe-sgdb]';
			let steam: HTMLElement | null = null;
			try {
				openSettingsWindow('home');
				await wait(300);
				closeSettingsWindow(); // reopened while it still fades out: the new one once lost its Esc to the old one
				openSettingsWindow('home');
				await wait(500);
				if (!front(settings)) bad.push('Settings is not in front');
				openSignIn('itch', 'key');
				await wait(350);
				if (!front(card)) bad.push('a card opened from Settings is behind it');
				openSettingsWindow('home');
				await wait(200);
				if (!front(settings)) bad.push('Settings asked for again does not come to the front');
				esc();
				await wait(300);
				if (open(settings) || !open(card)) bad.push(open(settings) ? 'Esc did not close the window in front' : 'one Esc closed two windows');
				closeSignIn();
				openSettingsWindow('home');
				await wait(400);
				openSgdbBrowser({ appid: 0, real: 0, name: '', native: false, slot: 'capsule', mode: 'browse' });
				await wait(400);
				if (!front(studio)) bad.push('the artwork window opened from Settings is behind it');
				closeSgdbBrowser();
				// a stand-in at the height of Steam's own dialogs
				steam = doc.createElement('div');
				steam.style.cssText = 'position:fixed;inset:0;z-index:1500;opacity:0';
				steam.id = 'gpe-diag-steam';
				doc.body.prepend(steam);
				if (!front('#gpe-diag-steam')) bad.push('a dialog of Steam’s would open behind our windows');
				steam.remove();
				// a big layer that did not come through layers.ts will be wrong one day
				const loose = Array.from(doc.body.children).filter((n) => /\b(gpe|gst|gw|ga)-/.test(n.className) && !n.hasAttribute(LAYER) && win.getComputedStyle(n).position === 'fixed' && n.clientWidth > 300 && n.clientHeight > 300);
				if (loose.length) bad.push(`not in the layer order: ${loose.map((n) => n.className).join(', ')}`);
			} finally {
				steam?.remove();
				closeSgdbBrowser();
				closeSignIn();
				closeSettingsWindow();
				await wait(260);
			}
			return bad.length ? F(bad.join('; '), 'frontend/layers.ts openLayer / escFor; every window must be put on the page with openLayer()', { bad }) : P('Settings, a card, the artwork window and a stand-in for Steam’s dialog each lay where they should');
		}),
});
