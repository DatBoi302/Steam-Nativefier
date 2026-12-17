import { Component, createElement, useId, type ComponentType, type ReactNode } from 'react';
import { ContextBridge } from './contextBridge';
import { steamPart } from './steamParts';

/**
 * The "Community Content" widget (screenshots, videos, artwork and guides from the Steam community hub) that real
 * games show at the bottom of their page. For a matched non-Steam game this renders Steam's OWN component for the
 * matched game's AppID, so layout, loading, scrolling in more content and the user's skin come for free.
 *
 * The component lives in a webpack module of Steam's UI bundle; it is found by a stable string it contains and picked
 * by shape (a function taking `appid`), never by a hard-coded id or export name. When Steam changes it the widget is
 * simply not shown.
 */

// Until Steam 2026-12 the component was found through the webpack module holding 'LoadAdditionalContent'. Steam now ships ES modules:
// its small wrapper is not exported (and has the same shape as an exported context-menu wrapper: never pick a component by that shape),
// but the class it wraps is, once Steam has loaded it (the first game page opened). Steam's wrapper only adds `labelId`.
const communityContent = steamPart<ComponentType<any>>('community content', 'Community Content box on matched game pages', (e) => typeof e === 'function' && typeof e.prototype?.AutoLoadAdditionalContent === 'function' && typeof e.prototype?.BindInnerContainer === 'function');
export const getNativeCommunityContent = (): ComponentType<any> | null => communityContent();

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

function Labelled({ Native, appid }: { Native: ComponentType<any>; appid: number }) {
	const labelId = useId();
	return createElement(Native, { appid, labelId });
}

export function CommunityHub({ appid }: { appid: number }) {
	const Native = getNativeCommunityContent();
	if (!Native) return null;
	// Steam's own contexts are handed over (opening a video needs the service transport one, which only exists in Steam's tree)
	return (<Guard><ContextBridge><Labelled Native={Native} appid={appid} /></ContextBridge></Guard>);
}
