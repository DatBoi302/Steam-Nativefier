import { PageMenu, redrawPageMenu } from './pageMenu';
import { gameKind } from './gameType';
import { getOverride } from './matchStore';
import { getLibraryDocument, mountRowBeforeColumns, removeHosts } from './dom';
import { onAppPage } from './pageWatcher';

/** Puts the page menu (the hamburger's drawer: Game, Artwork, Steam Emulator, This Page) in a row right under the tab row of every game page. */
export const INFO_MARKER = 'data-gpe-gameinfo';

export function startGameInfoSection() {
	let last = '';
	onAppPage((appid) => {
		const doc = getLibraryDocument();
		// a setting pressed in the menu itself plays the page again: the menu stays where it is, or it would blink and lose its place
		const now = [appid, getOverride(appid) ?? 0, gameKind(appid)].join();
		if (now === last && doc.querySelector(`[${INFO_MARKER}][data-appid="${appid}"]`)) redrawPageMenu();
		else removeHosts(doc, INFO_MARKER);
		last = now;
		mountRowBeforeColumns({ doc, marker: INFO_MARKER, appid, order: 5, render: () => <PageMenu appid={appid} /> });
	});
}
