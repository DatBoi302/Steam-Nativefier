import { gameKind } from './gameType';
import { getOverride, isExcluded } from './matchStore';

/** A non-Steam game "needs a match" when it is Standalone (no store page of its own), has no Steam match and is not marked not-on-Steam. One rule for Your games and the Overview. */
export const needsMatch = (appid: number): boolean => gameKind(appid) === 'standalone' && !getOverride(appid) && !isExcluded(appid);

export function needsMatchCount(): number {
	let n = 0;
	try {
		for (const a of (globalThis as any).appStore?.allApps ?? []) if (a.app_type === 1073741824 && needsMatch(a.appid >>> 0)) n++;
	} catch {
		/* the list is not ready */
	}
	return n;
}
