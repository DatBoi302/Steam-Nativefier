import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { escFor } from './layers';
import { BrowseLayer } from './studioBrowse';
import { PreviewCol } from './studioPreview';
import { SettingsLayer } from './studioSettings';
import { StudioContext, useStudioState, type SgdbOpen } from './studioState';
import { WorkLayer } from './studioWork';
import { closeFlyNow, flyActive } from './studioFly';
import { closeMagnet, magnetOpen } from './studioMagnet';

/**
 * The art studio window: two panes that trade places. In BROWSE the narrow pane is the preview of the picture (or the stack of the selected ones) and the big
 * pane is SteamGridDB; in STYLIZE the preview pane grows into the workspace (the big picture stays where it is, the covers appear beside it) and the
 * browser shrinks into the narrow settings column. See Docs/mockups/art-studio.html for the approved design.
 */

const GAP = 12;
const STYLE_PW = 344; // the preview column while stylizing (capsule): wider than in the browser, so the fan and the lists have room
const NARROW = 470; // the settings column of Stylize (the mock-up's width); it gives way to the workspace in a narrow window
const MIN_WORK = 520;

export function Studio({ open, onClose }: { open: SgdbOpen; onClose: () => void }) {
	const api = useStudioState(open, onClose);
	const { root, mode, slot, pw } = api;
	const [w, setW] = useState(0);
	const [anim, setAnim] = useState(false);
	useLayoutEffect(() => {
		const el = root.current;
		if (!el) return undefined;
		let last = el.clientWidth;
		let t: ReturnType<typeof setTimeout> | undefined;
		let r = 0;
		setW(last);
		// the move between the panes is animated, a resize of the window is not (it jumps, then the animation comes back a moment after the last change)
		r = requestAnimationFrame(() => setAnim(true));
		const ro = new ResizeObserver(() => {
			const now = el.clientWidth;
			if (now === last) return; // the first callback of an observer reports the size it already has
			last = now;
			setAnim(false);
			setW(now);
			clearTimeout(t);
			t = setTimeout(() => setAnim(true), 160);
		});
		ro.observe(el);
		return () => {
			cancelAnimationFrame(r);
			clearTimeout(t);
			ro.disconnect();
		};
	}, [root]);

	// the magnetic card belongs to the window: it goes with it, and when the window changes pane
	useEffect(() => () => (closeMagnet(true), closeFlyNow()), []);
	useEffect(() => (closeMagnet(true), closeFlyNow()), [mode]);
	// the fly-outs are measured against the window: a resize ends them (the mock-up does the same)
	useEffect(() => {
		const win = root.current?.ownerDocument.defaultView ?? window; // the library window's resize, not the plugin realm's
		const on = () => closeFlyNow();
		win.addEventListener('resize', on);
		return () => win.removeEventListener('resize', on);
	}, []);

	// Esc: close a popover, else leave Stylize, else close
	useEffect(() => {
		const doc = root.current?.ownerDocument;
		if (!doc) return undefined;
		const on = (e: KeyboardEvent) => {
			if (e.key !== 'Escape' || !escFor(root.current?.closest<HTMLElement>('[data-gpe-layer]') ?? null, e) || magnetOpen() || flyActive()) return; // the card closes itself on Esc
			e.stopPropagation();
			if (api.savedOpen) api.setSavedOpen(false);
			else if (api.filtersOpen || api.searchOpen) {
				api.setFiltersOpen(false);
				api.setSearchOpen(false);
			} else if (mode === 'style') api.goBrowse();
			else api.close();
		};
		doc.addEventListener('keydown', on, true);
		return () => doc.removeEventListener('keydown', on, true);
	}, [api.filtersOpen, api.searchOpen, api.savedOpen, mode]); // eslint-disable-line react-hooks/exhaustive-deps

	// the long morph belongs to the move between Browse and Stylize; changing the picture type (Capsule / Wide / Hero ...) only resizes the preview column and is quick
	// (the window of time covers the second layout pass that follows when the new type's size settles)
	const seen = useRef({ mode, slot, until: 0 });
	if (seen.current.mode !== mode) seen.current = { mode, slot, until: 0 };
	else if (seen.current.slot !== slot) seen.current = { mode, slot, until: Date.now() + 700 };
	const quick = Date.now() < seen.current.until;
	const style = mode === 'style';
	const spw = slot === 'capsule' ? Math.max(pw, STYLE_PW) : pw;
	const browseW = Math.max(300, w - GAP - pw);
	const nw = Math.max(400, Math.min(NARROW, w - GAP - spw - MIN_WORK));
	const styleLeft = Math.max(spw + 300, w - GAP - nw);
	const vars = {
		['--morph' as any]: quick ? 'calc(300ms * var(--k))' : 'calc(1000ms * var(--k))',
		['--pw' as any]: `${style ? spw : pw}px`,
		['--lw' as any]: `${style ? styleLeft : pw}px`,
		['--rw' as any]: `${style ? nw : browseW}px`,
		['--nw' as any]: `${nw}px`,
		['--bw' as any]: `${browseW}px`,
		['--ow' as any]: `${Math.max(200, styleLeft - spw)}px`,
	} as CSSProperties;
	return (
		<StudioContext.Provider value={api}>
			<div ref={root} className={`gpe-st ${anim ? '' : 'noanim'} ${api.stylizer && !api.installed ? 'noeng' : ''}`} data-mode={mode} data-slot={slot} style={vars}>
				<aside className="gpe-emu-page gst-pane" aria-label="Preview">
					<PreviewCol />
					<div className="gst-layer gst-lo">
						<WorkLayer />
					</div>
				</aside>
				<div className="gpe-emu-page gst-pane" role="dialog" aria-label="SteamGridDB and Stylizer">
					<div className="gst-layer gst-lb">
						<BrowseLayer />
					</div>
					<div className="gst-layer gst-ls">
						<SettingsLayer />
					</div>
				</div>
				<div ref={api.ov} className="gv2 gv2-ov" />
				<div className={`gst-toast ${api.toast ? 'on' : ''}`}>{api.toast}</div>
			</div>
		</StudioContext.Provider>
	);
}
