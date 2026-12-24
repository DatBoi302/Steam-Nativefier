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
	// some themes drop the native spacing between the buttons (Material): when the chips of a line sit closer than 10 px a gap is added
	const row = useRef<HTMLDivElement | null>(null);
	const [gap, setGap] = useState(0);
	useLayoutEffect(() => {
		const el = row.current;
		if (!el) return;
		const cls = String(c.Link ?? '').split(' ')[0];
		if (!cls) return;
		const chips = Array.from(el.querySelectorAll(`.${CSS.escape(cls)}`)) as HTMLElement[];
		let tight = false;
		for (let i = 1; i < chips.length; i++) {
			const a = chips[i - 1].getBoundingClientRect();
			const b = chips[i].getBoundingClientRect();
			if (Math.abs(a.top - b.top) < 4 && b.left - a.right < 10 && b.left - a.right > -50) tight = true;
		}
		if (tight && gap === 0) setGap(12);
	}, [links, c, gap]);
	// the HOST element carries `AppDetailsSection LinksSection Panel` + role=region (see libraryLinks.tsx), so this renders from the Container down
	return (
		<>
			<div className={`${c.AppDetailsSectionContainer} ${c.RightColumnSection} Panel`}>
				<div className={`${c.Body} ${c.LinksSectionBody}`}>
					<div ref={row} className={`${c.Links} Panel`} style={{ display: 'flex', flexWrap: 'wrap', height: 'auto', alignItems: 'center', columnGap: gap, visibility: hidden ? 'hidden' : undefined }}>
						{links.map((l) => (
							<div key={l.label} className={c.LinkInner} style={{ position: 'static', marginInlineEnd: 0 }}>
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
