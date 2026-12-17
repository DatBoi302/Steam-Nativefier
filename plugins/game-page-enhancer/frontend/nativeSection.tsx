import { Component, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { registerSteamPart } from './steamParts';
import { createPortal } from 'react-dom';
import { steamSel } from './steamSelectors';

/**
 * Our game-page sections (Links, Page Settings, Emulator, News, Game Info, ...) drawn by STEAM'S OWN section component, not a copy of its markup.
 *
 * Steam's app page builds every titled section (Achievements, Screenshots, Notes ...) with one component (2026-12: module "45026", exports
 * `nZ` = section, `l_` = body, `Zt` = highlight). The section takes `{ label, rightColumnSection, availableOffline, headerClass, primaryAction,
 * highlight, children }` and draws `div.AppDetailsSection > h2.SectionHeader + div.AppDetailsSectionContainer > (FocusRing) > ...children`;
 * the body draws `div.Body` with the gamepad spacing context. Using them means a Steam redesign or a theme applies to our sections by itself.
 *
 * Found by SHAPE, never by module id / export name: a module exporting a function whose source names `BodyGutter` (the body), a function
 * naming `Highlight`, and one react.memo / forwardRef object (the section; it is `memo(mobx observer(fn))`, so its own source is not readable).
 *
 * Self-healing: every native section checks itself right after it mounts (our marker inside a `.AppDetailsSectionContainer` with an `h2`
 * beside it, inside an `.AppDetailsSection`). If the component can't be found, throws, or renders nothing (it returns null when a feature is
 * parental-blocked, or offline without `availableOffline`), every Section switches to the copied markup in ui.tsx and stays there until
 * restart (or `__gpeNativeSection.reset()`).
 *
 * Debug: `__gpeNativeSection.status() / log() / force('on' | 'off' | 'auto') / reset()`.
 */

export type NativeSectionParts = { Section: any; Body: any; Highlight?: any };

type Mode = 'auto' | 'on' | 'off';
let mode: Mode = 'auto';
let parts: NativeSectionParts | null | undefined; // undefined = not searched yet
let broken = '';
let mounted = 0;
let verified = 0;
const listeners = new Set<() => void>();
const log: string[] = [];
const note = (s: string) => {
	log.push(new Date().toISOString().slice(11, 19) + ' ' + s);
	if (log.length > 50) log.shift();
};
const notify = () => listeners.forEach((f) => f());

const src = (f: unknown): string => {
	try {
		return typeof f === 'function' ? Function.prototype.toString.call(f) : '';
	} catch {
		return '';
	}
};

function partsOf(m: any): NativeSectionParts | null {
	if (!m || typeof m !== 'object') return null;
	let Body: any;
	let Highlight: any;
	const comps: any[] = [];
	for (const v of Object.values<any>(m)) {
		if (typeof v === 'function') {
			const s = src(v);
			if (s.includes('BodyGutter')) Body = v;
			else if (s.includes('Highlight')) Highlight = v;
		} else if (v && typeof v === 'object' && typeof v.$$typeof === 'symbol') comps.push(v);
	}
	return Body && comps.length === 1 ? { Section: comps[0], Body, Highlight } : null;
}

registerSteamPart('right-column section', 'achievements and links boxes drawn as Steam sections', () => search(), 'not exported since Steam 2026-12: the boxes use a copy of its markup');
function search(): NativeSectionParts | null {
	let req: any;
	try {
		(globalThis as any).webpackChunksteamui?.push([[Symbol('gpe-sec')], {}, (r: any) => (req = r)]);
	} catch (e) {
		note('webpack hook threw: ' + String(e));
	}
	if (!req) {
		// Vite / ESM Steam runtime: scan MILLENNIUM_API exports in case the section component is exported
		const api = (globalThis as any).MILLENNIUM_API;
		const mods: any[] = api?.findAllModules?.(() => true) ?? [];
		for (const mod of mods) {
			const p = partsOf(mod);
			if (p) {
				note('found in MILLENNIUM_API modules');
				return p;
			}
		}
		note('section component not exported');
		return null;
	}
	// 1. modules already loaded, when the runtime exposes its cache (Steam's 2026-12 runtime does not: step 2 then, 4-40 ms once)
	for (const mod of Object.values<any>(req.c ?? {})) {
		const p = partsOf(mod?.exports);
		if (p) {
			note('found in loaded modules');
			return p;
		}
	}
	// 2. not loaded yet: find the factory by the names its source uses, load only that one
	for (const id of Object.keys(req.m ?? {})) {
		const s = src(req.m[id]);
		if (!s.includes('BodyGutter') || !s.includes('rightColumnSection') || !s.includes('AppDetailsSectionContainer')) continue;
		try {
			const p = partsOf(req(id));
			if (p) {
				note('found by factory source');
				return p;
			}
		} catch (e) {
			note('load threw: ' + String(e));
		}
	}
	note('not found');
	return null;
}

/** Steam's section parts, or null when the copied markup should be used (not found, broken, or forced off). */
export function nativeSectionParts(): NativeSectionParts | null {
	if (mode === 'off' || (broken && mode !== 'on')) return null;
	if (parts === undefined) {
		try {
			const t0 = performance.now();
			parts = search();
			note(`search ${Math.round(performance.now() - t0)} ms`);
		} catch (e) {
			note('search threw: ' + String(e));
			parts = null;
		}
	}
	return parts;
}

export function markSectionBroken(reason: string) {
	if (broken) return;
	broken = reason;
	note('fallback: ' + reason);
	notify();
}

/** Re-renders the caller when the native / fallback choice changes (forced, broken, reset). */
export function useNativeSectionParts(): NativeSectionParts | null {
	const [, bump] = useState(0);
	useEffect(() => {
		const f = () => bump((n) => n + 1);
		listeners.add(f);
		return () => {
			listeners.delete(f);
		};
	}, []);
	return nativeSectionParts();
}

/** Catches a throw inside Steam's component: latch the fallback and draw the copy instead. */
export class NativeSectionBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
	state = { failed: false };
	static getDerivedStateFromError() {
		return { failed: true };
	}
	componentDidCatch(e: unknown) {
		markSectionBroken('threw: ' + String((e as any)?.message ?? e).slice(0, 160));
	}
	render() {
		return this.state.failed ? this.props.fallback : this.props.children;
	}
}

/**
 * One section drawn by Steam's component. `label` must already carry `.LabelText` when it is not a plain string (Steam wraps only strings).
 * `headerRight` has no slot in Steam's header: it is portalled into the header after mount (same place the copy puts it).
 */
export function NativeSection({
	parts: p,
	label,
	rightColumn,
	headerRight,
	children,
}: {
	parts: NativeSectionParts;
	label: ReactNode;
	rightColumn?: boolean;
	headerRight?: ReactNode;
	children: ReactNode;
}) {
	const probe = useRef<HTMLSpanElement | null>(null);
	const counted = useRef(false);
	const [head, setHead] = useState<HTMLElement | null>(null);
	useLayoutEffect(() => {
		mounted++;
		return () => {
			mounted--;
		};
	}, []);
	// after EVERY commit (cheap): Steam's component may also stop drawing later, not only on the first render
	useLayoutEffect(() => {
		const el = probe.current;
		const container = el?.closest(steamSel('section', 'AppDetailsSectionContainer'));
		const section = container?.parentElement?.closest(steamSel('section', 'AppDetailsSection'));
		const h2 = section ? (Array.from(section.children).find((k) => k.tagName === 'H2') as HTMLElement | undefined) : undefined;
		if (!el) markSectionBroken('rendered nothing');
		else if (!container || !section || !h2) markSectionBroken('unexpected markup');
		else {
			if (!counted.current) verified++;
			counted.current = true;
			if (headerRight && h2 !== head) setHead(h2);
		}
	});
	return (
		<p.Section label={label} rightColumnSection={!!rightColumn} availableOffline headerClass={headerRight ? 'gpe-sec-head-right' : undefined}>
			<p.Body className="gpe-sec-body">
				{children}
				<span hidden ref={probe} data-gpe-sec-probe="" />
			</p.Body>
			{head && headerRight ? createPortal(headerRight, head) : null}
		</p.Section>
	);
}

(globalThis as any).__gpeNativeSection = {
	status: () => ({ mode, found: parts === undefined ? 'not searched' : !!parts, broken: broken || null, active: !!nativeSectionParts(), mounted, verified }),
	log: () => log.slice(),
	/** 'off' = always the copy, 'on' = Steam's even after a failure, 'auto' = Steam's until a check fails */
	force: (m: Mode) => {
		mode = m;
		note('force ' + m);
		notify();
		return m;
	},
	/** exercise the self-check: swap in a section that renders nothing / throws; open sections must fall back to the copy. Undo with reset() */
	test: (kind: 'null' | 'throw') => {
		const Body = nativeSectionParts()?.Body ?? ((p: { children: ReactNode }) => p.children);
		parts = {
			Body,
			Section:
				kind === 'null'
					? (): null => null
					: (): never => {
							throw new Error('gpe test throw');
						},
		};
		broken = '';
		mode = 'auto';
		note('test ' + kind);
		notify();
	},
	/** forget a failure and search again (open sections switch at once) */
	reset: () => {
		broken = '';
		parts = undefined;
		verified = 0;
		note('reset');
		notify();
	},
};
