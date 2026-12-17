/**
 * Every part of Steam's own code a feature borrows (a component, a store, a service), declared in one place so Run diagnostics can look
 * them ALL up directly, whatever page is open. Steam's December 2026 update moved its interface to another bundler and silently took
 * some of these away; a feature then just stopped showing, with one log line nobody saw. Declare a part at module level:
 *
 *   const queryClient = steamPart('query client', 'Steam achievements section', (e) => typeof e?.getQueryCache === 'function');
 *   ... queryClient()  // the export, or null
 *
 * A miss is looked up again after 5 s at most (Steam loads some code late); a hit is kept.
 */

type Test = (e: any) => boolean;
interface Part {
	name: string;
	feature: string;
	probe: () => unknown;
	/** what the feature does when the part is missing (then a miss is expected, not a breakage) */
	fallback?: string;
}
const g = globalThis as any;
// one list for the whole context: a plugin reload declares the parts again under the same names
const parts: Map<string, Part> = (g.__gpeSteamParts ??= new Map());

/** A part found by testing Steam's module exports (Millennium's findModuleExport). */
export function steamPart<T = any>(name: string, feature: string, test: Test): () => T | null {
	let hit: T | null = null;
	let missAt = 0;
	const find = (): T | null => {
		try {
			return (g.MILLENNIUM_API?.findModuleExport?.((e: any) => {
				try {
					return test(e);
				} catch {
					return false;
				}
			}) ?? null) as T | null;
		} catch {
			return null;
		}
	};
	const get = (): T | null => {
		if (hit) return hit;
		if (Date.now() - missAt < 5000) return null;
		hit = find();
		if (!hit) missAt = Date.now();
		return hit;
	};
	parts.set(name, { name, feature, probe: find });
	return get;
}

/** A part found some other way (a module source search, several exports together): `probe` returns it or null. */
export function registerSteamPart(name: string, feature: string, probe: () => unknown, fallback?: string): void {
	parts.set(name, { name, feature, probe, fallback });
}

/** Looks every declared part up now (for Run diagnostics). */
export function probeSteamParts(): { name: string; feature: string; ok: boolean; fallback?: string; error?: string }[] {
	return [...parts.values()].map((p) => {
		try {
			return { name: p.name, feature: p.feature, ok: !!p.probe(), fallback: p.fallback };
		} catch (e) {
			return { name: p.name, feature: p.feature, ok: false, fallback: p.fallback, error: String(e).slice(0, 160) };
		}
	});
}
