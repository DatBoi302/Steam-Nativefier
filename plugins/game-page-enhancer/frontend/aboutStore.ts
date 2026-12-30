
import { isShortcutApp } from './matchStore';
import { breaks } from './diag/breaks';
import { inScope } from './prefs';

/** Open/closed state of the About panel per game page: what the user did by hand until Steam restarts (like Steam's own), else the setting of
 * this game or the one for all games ("About starts open"). Shared between the toggle (in the links row) and the panel itself -- two separate React roots. */
const open = new Map<number, boolean>();
const listeners = new Set<() => void>();

export function isAboutOpen(appid: number): boolean {
	return open.get(appid) ?? inScope('about', isShortcutApp(appid), breaks.aboutown ? null : appid);
}

export function toggleAbout(appid: number) {
	open.set(appid, !isAboutOpen(appid));
	listeners.forEach((l) => l());
}

export function subscribeAbout(cb: () => void): () => void {
	listeners.add(cb);
	return () => listeners.delete(cb);
}

/** A setting changed: it counts again, for this game or for all, also on the page that is open. */
export function forgetAbout(appid?: number) {
	if (appid === undefined) open.clear();
	else open.delete(appid);
	listeners.forEach((l) => l());
}

/** Records a state that was changed elsewhere (Steam's own info button on a real game's page). */
export function setAboutOpen(appid: number, value: boolean) {
	if (open.get(appid) === value) return;
	open.set(appid, value);
	listeners.forEach((l) => l());
}
