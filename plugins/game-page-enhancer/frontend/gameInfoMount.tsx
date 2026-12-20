import { PageMenu } from './pageMenu';
import { getLibraryDocument, mountRowBeforeColumns, removeHosts } from './dom';
import { onAppPage } from './pageWatcher';

/** Puts the page menu (the hamburger's drawer: Game, Artwork, Achievements, Emulator, This page) in a row right under the tab row of every game page. */
export const INFO_MARKER = 'data-gpe-gameinfo';

export function startGameInfoSection() {
	onAppPage((appid) => {
		const doc = getLibraryDocument();
		removeHosts(doc, INFO_MARKER);
		mountRowBeforeColumns({ doc, marker: INFO_MARKER, appid, order: 5, render: () => <PageMenu appid={appid} /> });
	});
}
