import { gameKind } from './gameType';
import { getOverride, isExcluded } from './matchStore';

/** A non-Steam game "needs a match" when it is Standalone (no store page of its own), has no Steam match and is not marked not-on-Steam. One rule for Your games and the Overview. */
export const needsMatch = (appid: number): boolean => gameKind(appid) === 'standalone' && !getOverride(appid) && !isExcluded(appid);

