import { Component, createElement, type ComponentType, type ReactNode } from 'react';
import { ContextBridge } from './contextBridge';

/**
 * The "Community Content" widget (screenshots, videos, artwork and guides from the Steam community hub) that real
 * games show at the bottom of their page. For a matched non-Steam game this renders Steam's OWN component for the
 * matched game's AppID, so layout, loading, scrolling in more content and the user's skin come for free.
 *
 * The component lives in a webpack module of Steam's UI bundle; it is found by a stable string it contains and picked
 * by shape (a function taking `appid`), never by a hard-coded id or export name. When Steam changes it the widget is
 * simply not shown.
 */

type Props = { appid: number };
let cached: ComponentType<Props> | null | undefined;

export function getNativeCommunityContent(): ComponentType<Props> | null {
	if (cached !== undefined) return cached;
	cached = null;
	try {
		const chunks = (globalThis as any).webpackChunksteamui;
		let req: any;
		chunks.push([[Symbol('gpe-community')], {}, (r: any) => (req = r)]);
		for (const id of Object.keys(req.m)) {
			const src = String(req.m[id]);
			if (!src.includes('AppDetails_SectionTitle_Community') || !src.includes('LoadAdditionalContent')) continue;
			const exports = req(id);
			for (const fn of Object.values(exports ?? {})) {
				if (typeof fn === 'function' && /useId\(\)/.test(String(fn)) && /labelId/.test(String(fn))) {
					cached = fn as ComponentType<Props>;
					return cached;
				}
			}
		}
	} catch (e) {
		console.warn('[GamePageEnhancer] could not find Steam\'s community content component: ' + String(e));
	}
	return cached;
}

/** A failing native component must never take the page down with it. */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
	state = { failed: false };
	static getDerivedStateFromError() {
		return { failed: true };
	}
	componentDidCatch(e: unknown) {
		console.warn('[GamePageEnhancer] community content failed to render: ' + String(e));
		(globalThis as any).__gpeCommunityError = String((e as any)?.stack ?? e).slice(0, 1500);
	}
	render() {
		return this.state.failed ? null : this.props.children;
	}
}

export function CommunityHub({ appid }: { appid: number }) {
	const Native = getNativeCommunityContent();
	if (!Native) return null;
	// Steam's own contexts are handed over (opening a video needs the service transport one, which only exists in Steam's tree)
	return (<Guard><ContextBridge>{createElement(Native, { appid })}</ContextBridge></Guard>);
}
