import { breaks } from './diag/breaks';
import { getFriendsOnce, getFriendsSeen, setFriendsSeen } from './prefs';

/**
 * "X is now online" again and again: a friend whose connection drops goes offline and comes back, and Steam holds the same pop-up back for 10 seconds
 * only (`NotificationStore.BIsToastRateLimited`, asked before each pop-up with its kind and the friend). With the switch on, the same friend gets one
 * pop-up an hour at most. The times are kept on this PC: a reload of Steam's window would forget them, and the friend would be announced again.
 */
const QUIET_MS = 60 * 60_000;
/** Steam's kinds of pop-up: 3 a friend started a game (held per game), 4 a friend came online. */
const KINDS = [3, 4];
type Store = { BIsToastRateLimited?: (kind: number, who: string, seconds: number) => boolean; __gpeOnce?: boolean; __gpeOncePatched?: boolean; __gpeSeen?: Map<string, number> };

/** Was there one of these within the hour? If not, this one is shown and noted. */
export function seenLately(seen: Map<string, number>, key: string, now: number): boolean {
	const last = seen.get(key);
	if (last !== undefined && now >= last && now - last < QUIET_MS && !breaks.friendagain) return true;
	seen.set(key, now);
	return false;
}

/** The times from before a reload, without those older than an hour. */
export function loadSeen(raw: string | null, now: number): Map<string, number> {
	try {
		const all: [string, number][] = JSON.parse(raw || '[]');
		return new Map(breaks.friendforget ? [] : all.filter(([k, at]) => typeof k === 'string' && at <= now && now - at < QUIET_MS));
	} catch {
		return new Map();
	}
}

export function applyFriendsOnce(on = getFriendsOnce()): void {
	const store: Store | undefined = (globalThis as any).NotificationStore;
	if (!store?.BIsToastRateLimited) return;
	store.__gpeOnce = on; // on the store, so a reloaded plugin keeps working with one patch
	if (!on || store.__gpeOncePatched) return;
	const ask = store.BIsToastRateLimited;
	const seen = (store.__gpeSeen = loadSeen(getFriendsSeen(), Date.now()));
	store.BIsToastRateLimited = function (this: unknown, kind, who, seconds) {
		const held = ask.call(this, kind, who, seconds);
		if (!store.__gpeOnce || !KINDS.includes(kind)) return held;
		if (held) return true; // not shown, so it does not count
		if (seenLately(seen, `${kind}:${who}`, Date.now())) return true;
		setFriendsSeen(JSON.stringify([...loadSeen(JSON.stringify([...seen]), Date.now())]));
		return false;
	};
	store.__gpeOncePatched = true;
}
