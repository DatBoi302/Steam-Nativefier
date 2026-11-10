import { notifyPrefChanged } from './prefBus';
import { getScope, setScope, type Scope, type ScopeFeature } from './prefs';
import type { Applies, Bind, Kind, ScopeSel } from './settingsModel';

/**
 * Small builders that turn the plugin's get/set pref pairs into the `Bind`s the settings window reads. A bind never stores anything itself.
 * `after` is the follow-up call some prefs need (re-apply a page feature, refresh the open game page...): the old Settings page made the
 * same call after the same setter.
 */

/** A value kept as one pref, whatever kind of game. */
export function val<T>(get: () => T, set: (v: T) => void, def: T, after?: () => void, notify = false): Bind<T> {
	return {
		get: () => get(),
		set: (v) => {
			set(v);
			if (notify) notifyPrefChanged(); // some setters write localStorage directly and stay silent
			after?.();
		},
		def,
	};
}

/** A value kept separately for Steam games and Non-Steam games. */
export function perKind<T>(get: (k: Kind) => T, set: (v: T, k: Kind) => void, def: T, defNs?: T, after?: () => void): Bind<T> {
	return {
		get,
		set: (v, k) => {
			set(v, k);
			after?.();
		},
		def,
		defNs,
		perKind: true,
	};
}

/** The prefs' word for the non-Steam kind is 'nonsteam'; the window's is 'ns'. */
export const toScope = (s: Scope | 'all'): ScopeSel => (s === 'nonsteam' ? 'ns' : s);
export const fromScope = (s: ScopeSel): Scope => (s === 'ns' ? 'nonsteam' : s);

/** "Where does this feature apply": a getScope(feature) pref. */
export function featureScope(feature: ScopeFeature, after?: () => void): Applies {
	return {
		get: () => toScope(getScope(feature)),
		set: (s) => {
			setScope(feature, fromScope(s));
			after?.();
		},
		def: 'all',
	};
}

/** "Where does this feature apply": a pref with its own get/set. */
export function ownScope(get: () => Scope, set: (s: Scope) => void, after?: () => void): Applies {
	return {
		get: () => toScope(get()),
		set: (s) => {
			set(fromScope(s));
			after?.();
		},
		def: 'all',
	};
}
