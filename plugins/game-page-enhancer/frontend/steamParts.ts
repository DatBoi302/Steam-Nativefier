/**
 * Every part of Steam's own code a feature borrows (a component, a store, a service), declared in one place so Run diagnostics can look
 * them ALL up directly, whatever page is open. Steam's December 2026 update moved its interface to another bundler and silently took
 * some of these away; a feature then just stopped showing, with one log line nobody saw. Declare a part at module level:
 *
 *   const queryClient = steamPart('query client', 'Steam achievements section', (e) => typeof e?.getQueryCache === 'function');
 *   ... queryClient()  // the export, or null
 *
 * A miss is looked up again after 5 s at most (Steam loads some code late) and logged once, with the part's name; a hit is kept but
 * tested again every 30 s, so a module Steam recreated (a hot reload) is replaced instead of kept stale.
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

const missLogged: Set<string> = (g.__gpeSteamPartMissLogged ??= new Set());

/** A part found by testing Steam's module exports (Millennium's findModuleExport). */
export function steamPart<T = any>(name: string, feature: string, test: Test): () => T | null {
	let hit: T | null = null;
	let missAt = 0;
	let checkedAt = 0;
	const safe = (e: any): boolean => {
		try {
			return !!test(e);
		} catch {
			return false;
		}
	};
	const find = (): T | null => {
		try {
			return (g.MILLENNIUM_API?.findModuleExport?.(safe) ?? null) as T | null;
		} catch {
			return null;
		}
	};
	const get = (): T | null => {
		const now = Date.now();
		if (hit) {
			// the cheap re-check: the test again on the object we hold (no module scan); only a failed re-check looks the part up again
			if (now - checkedAt < 30_000) return hit;
			checkedAt = now;
			if (safe(hit)) return hit;
			hit = null;
		}
		if (now - missAt < 5000) return null;
		hit = find();
		if (hit) {
			checkedAt = now;
			return hit;
		}
		missAt = now;
		if (!missLogged.has(name)) {
			missLogged.add(name);
			console.warn(`[GamePageEnhancer] Steam part not found: ${name} (${feature})`);
		}
		return null;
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

// ---- Steam's Register* calls ------------------------------------------------------------------------------------------------------------------
// `SteamClient.X.RegisterFor...?.(cb)` does nothing when Steam removed the function: the feature then never gets its live updates and
// nothing said so. Make the call through `registered(...)`: a missing function is warned about once and listed by Run diagnostics
// (`steam.register`). Some functions work but give no handle back (`Apps.RegisterForAppOverviewChanges` today): those cannot be
// unregistered, which Run diagnostics reports as information.

type Reg = 'ok' | 'nohandle' | 'missing';
const regs: Map<string, Reg> = (g.__gpeRegistrations ??= new Map());

/** Calls `owner[method](...args)` and returns what Steam gave back (the handle, or undefined). `owner` is e.g. `SteamClient.Apps`. */
export function registered(name: string, owner: any, method: string, ...args: unknown[]): any {
	const fn = owner?.[method];
	if (typeof fn !== 'function') {
		if (regs.get(name) !== 'missing') console.warn(`[GamePageEnhancer] Steam has no ${method}: "${name}" gets no live updates`);
		regs.set(name, 'missing');
		return undefined;
	}
	const handle = fn.apply(owner, args);
	regs.set(name, handle === undefined || handle === null ? 'nohandle' : 'ok');
	return handle;
}

/** Every registration made since the plugin loaded, for Run diagnostics. */
export function registrationStatus(): { name: string; state: Reg }[] {
	return [...regs.entries()].map(([name, state]) => ({ name, state }));
}
