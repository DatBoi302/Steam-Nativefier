import { steamWord } from './steamWords';
import { useLayoutEffect, useRef, useState } from 'react';
import { getSectionClasses } from './dom';
import { makeLinkHandlers, type LinkDescriptor } from './openLink';

/**
 * A row of link buttons that reproduces the native Store Page / Community
 * Hub / ... row's markup exactly (copied from a real DOM dump):
 *
 *   div.AppDetailsSection.LinksSection.Panel[role=region]
 *     div.AppDetailsSectionContainer.RightColumnSection.Panel
 *       div.Body.LinksSectionBody
 *         div.Links.Panel
 *           div.LinkInner                      (one per button)
 *             div.Anchor.Panel[role=link]
 *               div.Link > span.Text
 *
 * No `.BasicUI` wrapper: it is NOT on the native row, and Steam's CSS gives
 * `.BasicUI .Anchor` its own grey-box look that hid the user's theme. The one
 * deliberate difference from native: `LinkInner`s are `position:absolute`
 * with JS-measured `left`/`top`; we lay out with flex and neutralize that.
 */
export function LinksRow({ links, hidden }: { links: LinkDescriptor[]; /** keeps the row's height without showing it: links still loading, or a page that has none */ hidden?: boolean }) {
	const c = getSectionClasses();
	// the space between the buttons is the theme's: their own margin, plus the row's gap only where the theme lays the row out itself (Steam places them by hand, there a gap does nothing)
	const row = useRef<HTMLDivElement | null>(null);
	const [byHand, setByHand] = useState(true);
	useLayoutEffect(() => {
		const el = row.current;
		if (!el) return;
		const one = el.firstElementChild as HTMLElement | null;
		if (!one) return;
		one.style.position = '';
		const pos = el.ownerDocument.defaultView?.getComputedStyle(one).position;
		one.style.position = 'static';
		setByHand(pos === 'absolute');
	}, [links, c]);
	// the HOST element carries `AppDetailsSection LinksSection Panel` + role=region (see libraryLinks.tsx), so this renders from the Container down
	return (
		<>
			<div className={`${c.AppDetailsSectionContainer} ${c.RightColumnSection} Panel`}>
				<div className={`${c.Body} ${c.LinksSectionBody}`}>
					<div ref={row} className={`${c.Links} Panel`} style={{ display: 'flex', flexWrap: 'wrap', height: 'auto', alignItems: 'center', columnGap: byHand ? 0 : undefined, visibility: hidden ? 'hidden' : undefined }}>
						{links.map((l) => (
							<div key={l.label} className={c.LinkInner} style={{ position: 'static' }}>
								<div className={`${c.Anchor} Panel`} role="link" tabIndex={0} {...makeLinkHandlers(l, 'native')}>
									<div className={c.Link}>
										<span className={c.Text}>{steamWord(l.label)}</span>
									</div>
								</div>
							</div>
						))}
					</div>
				</div>
			</div>
		</>
	);
}
