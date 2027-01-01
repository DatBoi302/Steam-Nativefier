import { breaks } from './diag/breaks';
import { getFriendsOnce } from './prefs';

/**
 * "X is now online" again and again: a friend whose connection drops goes offline and comes back, and Steam holds the same pop-up back for 10 seconds
 * only (`NotificationStore.BIsToastRateLimited`, asked before each pop-up with its kind and the friend). With the switch on, a pop-up of the same friend
 * comes again after an hour without one: every one that is held back starts the hour anew.
 */
const QUIET_MS = 60 * 60_000;
/** Steam's kinds of pop-up: 3 a friend started a game (held per game), 4 a friend came online. */
const KINDS = [3, 4];
type Store = { BIsToastRateLimited?: (kind: number, who: string, seconds: number) => boolean; __gpeOnce?: boolean; __gpeOncePatched?: boolean; __gpeSeen?: Map<string, number> };

/** Was there one of these within the hour? Notes this one. */
export function seenLately(seen: Map<string, number>, key: string, now: number): boolean {
	const last = seen.get(key);
	seen.set(key, now);
	return last !== undefined && now - last < QUIET_MS && !breaks.friendagain;
}

export function applyFriendsOnce(on = getFriendsOnce()): void {
	const store: Store | undefined = (globalThis as any).NotificationStore;
	if (!store?.BIsToastRateLimited) return;
	store.__gpeOnce = on; // on the store, so a reloaded plugin keeps working with one patch
	if (!on || store.__gpeOncePatched) return;
	const ask = store.BIsToastRateLimited;
	const seen = (store.__gpeSeen = new Map<string, number>());
	store.BIsToastRateLimited = function (this: unknown, kind, who, seconds) {
		const held = ask.call(this, kind, who, seconds);
		if (!store.__gpeOnce || !KINDS.includes(kind)) return held;
		return seenLately(seen, `${kind}:${who}`, Date.now()) || held;
	};
	store.__gpeOncePatched = true;
}
