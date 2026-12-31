import { createElement, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { breaks } from './diag/breaks';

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

/** `whole`: the climb ended at the root of Steam's tree. While Steam swaps pages our host can hang on a part that was just taken out. */
function collect(from: Element | null): { out: Bridged; whole: boolean } {
	const out: Bridged = [];
	let el: Element | null = from;
	let fiber: any;
	while (el && !fiber) {
		const k = fiberKey(el);
		if (k) fiber = (el as any)[k];
		else el = el.parentElement;
	}
	const seen = new Set<any>();
	let top: any;
	for (let f = fiber; f; f = f.return) {
		top = f;
		const t = f.type;
		if (!t || typeof t !== 'object') continue;
		const isProvider = t.$$typeof === Symbol.for('react.provider') || t.$$typeof === Symbol.for('react.context');
		if (!isProvider) continue;
		const ctx = t._context ?? t;
		if (seen.has(ctx) || !f.memoizedProps || !('value' in f.memoizedProps)) continue;
		seen.add(ctx);
		out.push({ provider: ctx.Provider ?? ctx, value: f.memoizedProps.value });
	}
	return { out, whole: !!top && !!from?.isConnected && !!top.stateNode?.containerInfo };
}

/** `change`: may hand a context's value on in another form, for what is rendered inside only. */
export function ContextBridge({ children, change }: { children: ReactNode; change?: (value: any) => any }) {
	const anchor = useRef<HTMLSpanElement | null>(null);
	const [bridged, setBridged] = useState<Bridged | null>(null);
	useLayoutEffect(() => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		let tries = 0;
		const look = (): void => {
			try {
				const { out, whole } = collect(anchor.current?.parentElement ?? null);
				// a Steam part without its contexts throws and stays away until the next page: better a moment later
				if (whole || breaks.bridgeonce || ++tries > 50) setBridged(out);
				else timer = setTimeout(look, 100);
			} catch (e) {
				console.warn('[GamePageEnhancer] could not read Steam\'s contexts: ' + String(e));
				setBridged([]);
			}
		};
		look();
		return () => clearTimeout(timer);
	}, []);
	if (bridged === null) return <span ref={anchor} style={{ display: 'none' }} />;
	let node: ReactNode = children;
	for (const b of bridged) node = createElement(b.provider, { value: change ? change(b.value) : b.value }, node);
	return <>{node}</>;
}
