import { anniversaryToday } from './anniversary';
import { setLead } from './exampleGame';
import { breaks } from './diag/breaks';
import { drawnFact, readLibrary, type Library } from './libraryCards';
import { influenceArt } from './prefs';

/**
 * About > Influence Artwork: the window wears the artwork of the game the Overview's box tells about, also over a game picked in About. A card without games
 * ("What You Play") leaves the artwork to that pick. Called whenever the box can have changed; the same card changes nothing.
 */
export function followOverview(l: Library = readLibrary(), next = false): void {
	const party = influenceArt.get() ? anniversaryToday(l) : null;
	const ids = !influenceArt.get() || breaks.leadoff ? [] : party ? [party.first.id, party.most.id] : drawnFact(l)?.lines.map((x) => x.id) ?? [];
	void setLead([...new Set(ids.filter(Boolean))], next);
}
