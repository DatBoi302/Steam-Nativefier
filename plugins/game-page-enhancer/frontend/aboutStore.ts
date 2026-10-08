import { useSyncExternalStore } from 'react';
import { getAboutOpenDefault } from './prefs';

/** Open/closed state of the About panel per game page, shared between the toggle (in the links row) and the panel itself -- two separate React roots. */
const open = new Map<number, boolean>();
const listeners = new Set<() => void>();

export function isAboutOpen(appid: number): boolean {
	return open.get(appid) ?? getAboutOpenDefault();
}

export function toggleAbout(appid: number) {
	open.set(appid, !isAboutOpen(appid));
	listeners.forEach((l) => l());
}

export function useAboutOpen(appid: number): boolean {
	return useSyncExternalStore(
		(cb) => {
			listeners.add(cb);
			return () => listeners.delete(cb);
		},
		() => isAboutOpen(appid),
	);
}

export function subscribeAbout(cb: () => void): () => void {
	listeners.add(cb);
	return () => listeners.delete(cb);
}
