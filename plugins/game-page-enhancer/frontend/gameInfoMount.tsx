import { GameInfoSection } from './gameInfoSection';
import { getLibraryDocument, mountInLeftColumn, removeHosts } from './dom';
import { onAppPage } from './pageWatcher';

/** Puts the "Game Info" section (match, library name, version, play time) into the left column of every game page, above the Emulator widget. */
export const INFO_MARKER = 'data-gpe-gameinfo';

export function startGameInfoSection() {
	onAppPage((appid) => {
		const doc = getLibraryDocument();
		removeHosts(doc, INFO_MARKER);
		mountInLeftColumn({ doc, marker: INFO_MARKER, appid, order: 5, render: () => <GameInfoSection appid={appid} /> });
	});
}
