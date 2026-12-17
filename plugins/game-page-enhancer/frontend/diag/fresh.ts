/**
 * "Fresh user" scope for Run diagnostics. While `fn` runs (it must be synchronous: nothing else can interleave), every `gpe*` key reads as unset and
 * writes go to a throwaway map. Nothing real is read, written or deleted; the number of writes that were swallowed is returned.
 */
export function withFreshStore<T>(fn: () => T): { value: T; writes: number } {
	const proto = (globalThis as any).Storage?.prototype;
	if (!proto) return { value: fn(), writes: 0 };
	const { getItem, setItem, removeItem } = proto;
	const mem = new Map<string, string | null>();
	const mine = (k: unknown): boolean => /^gpe/i.test(String(k));
	proto.getItem = function (this: Storage, k: string): string | null {
		return mine(k) ? (mem.get(k) ?? null) : getItem.call(this, k);
	};
	proto.setItem = function (this: Storage, k: string, v: string): void {
		if (mine(k)) mem.set(k, String(v));
		else setItem.call(this, k, v);
	};
	proto.removeItem = function (this: Storage, k: string): void {
		if (mine(k)) mem.set(k, null);
		else removeItem.call(this, k);
	};
	try {
		return { value: fn(), writes: mem.size };
	} finally {
		proto.getItem = getItem;
		proto.setItem = setItem;
		proto.removeItem = removeItem;
	}
}
