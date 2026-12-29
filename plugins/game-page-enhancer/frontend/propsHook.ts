import { breaks } from './diag/breaks';

/**
 * Hands a component class of Steam's other `props` than it was given: `swap` gets them and returns what to add or replace, or null for "as they
 * are". The answer is kept as long as the props stay the same object, so nothing is drawn again for it. Safe to call again after a hot reload:
 * Steam's own descriptor is wrapped then, never our last one.
 */
export function hookProps(C: any, swap: (props: any) => Record<string, unknown> | null): void {
	const proto = C.prototype;
	const base: PropertyDescriptor | undefined = C.__gpeBaseProps !== undefined ? C.__gpeBaseProps || undefined : Object.getOwnPropertyDescriptor(proto, 'props');
	C.__gpeBaseProps = base ?? null;
	Object.defineProperty(proto, 'props', {
		configurable: true,
		get(this: any) {
			const raw = base?.get ? base.get.call(this) : this.__gpeRawProps;
			try {
				const more = raw && swap(raw);
				if (!more) return raw;
				if (this.__gpePatched?.raw !== raw) this.__gpePatched = { raw, out: { ...raw, ...more } };
				return this.__gpePatched.out;
			} catch {
				return raw;
			}
		},
		set(this: any, v: any) {
			if (base?.set) base.set.call(this, v);
			else this.__gpeRawProps = v;
		},
	});
	// React hands the props before as they were given: compared with the swapped ones they always look changed (Community Content then
	// starts over on every drawing and never loads anything)
	const did = C.__gpeBaseDid !== undefined ? C.__gpeBaseDid : proto.componentDidUpdate;
	C.__gpeBaseDid = did ?? null;
	if (typeof did !== 'function') return;
	proto.componentDidUpdate = function (this: any, before: any, ...more: unknown[]) {
		let was = before;
		try {
			const swapped = breaks.propsbefore ? null : before && swap(before);
			if (swapped) was = { ...before, ...swapped };
		} catch {
			/* as given */
		}
		return did.call(this, was, ...more);
	};
}
