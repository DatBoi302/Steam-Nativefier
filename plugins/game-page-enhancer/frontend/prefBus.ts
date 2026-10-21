import { useEffect, useState } from 'react';

/**
 * Settings that live in two places (the Settings page and the Setup window) must change in both at once. Every write of a pref (and of the two
 * API keys) announces itself here; a component that shows one of those values calls `usePrefTick()` and re-reads it when the number changes.
 */

const EVENT = 'gpe-pref-changed';

export const notifyPrefChanged = () => {
	try {
		window.dispatchEvent(new Event(EVENT));
	} catch {
		/* no window yet */
	}
};

export function usePrefTick(): number {
	const [n, set] = useState(0);
	useEffect(() => {
		const f = () => set((x) => x + 1);
		window.addEventListener(EVENT, f);
		return () => window.removeEventListener(EVENT, f);
	}, []);
	return n;
}
