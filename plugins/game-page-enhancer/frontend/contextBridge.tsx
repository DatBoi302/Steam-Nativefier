import { createElement, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Our React roots live beside Steam's, so a Steam component rendered in one of them sees none of the React contexts Steam's own page
 * provides (service transport, accounts, routing, ...). A component that needs one throws ("called useX outside of XProvider") the
 * moment something touches it: opening a video in the Community Content widget made the widget vanish that way.
 *
 * The bridge reads the contexts straight off Steam's own fiber tree: it climbs from the host element's nearest Steam-rendered ancestor
 * and re-provides every context value it passes on the way (nearest one wins), around whatever is rendered inside it.
 */

type Bridged = Array<{ provider: any; value: any }>;

const fiberKey = (el: Element) => Object.keys(el).find((k) => k.startsWith('__reactFiber$'));

function collect(from: Element | null): Bridged {
	const out: Bridged = [];
	let el: Element | null = from;
	let fiber: any;
	while (el && !fiber) {
		const k = fiberKey(el);
		if (k) fiber = (el as any)[k];
		else el = el.parentElement;
	}
	const seen = new Set<any>();
	for (let f = fiber; f; f = f.return) {
		const t = f.type;
		if (!t || typeof t !== 'object') continue;
		const isProvider = t.$$typeof === Symbol.for('react.provider') || t.$$typeof === Symbol.for('react.context');
		if (!isProvider) continue;
		const ctx = t._context ?? t;
		if (seen.has(ctx) || !f.memoizedProps || !('value' in f.memoizedProps)) continue;
		seen.add(ctx);
		out.push({ provider: ctx.Provider ?? ctx, value: f.memoizedProps.value });
	}
	return out;
}

/** `change`: may hand a context's value on in another form, for what is rendered inside only. */
export function ContextBridge({ children, change }: { children: ReactNode; change?: (value: any) => any }) {
	const anchor = useRef<HTMLSpanElement | null>(null);
	const [bridged, setBridged] = useState<Bridged | null>(null);
	useLayoutEffect(() => {
		try {
			setBridged(collect(anchor.current?.parentElement ?? null));
		} catch (e) {
			console.warn('[GamePageEnhancer] could not read Steam\'s contexts: ' + String(e));
			setBridged([]);
		}
	}, []);
	if (bridged === null) return <span ref={anchor} style={{ display: 'none' }} />;
	let node: ReactNode = children;
	for (const b of bridged) node = createElement(b.provider, { value: change ? change(b.value) : b.value }, node);
	return <>{node}</>;
}
