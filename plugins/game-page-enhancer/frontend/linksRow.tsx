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
export function LinksRow({ links }: { links: LinkDescriptor[] }) {
	const c = getSectionClasses();
	// the HOST element carries `AppDetailsSection LinksSection Panel` + role=region (see libraryLinks.tsx), so this renders from the Container down
	return (
		<>
			<div className={`${c.AppDetailsSectionContainer} ${c.RightColumnSection} Panel`}>
				<div className={`${c.Body} ${c.LinksSectionBody}`}>
					<div className={`${c.Links} Panel`} style={{ display: 'flex', flexWrap: 'wrap', height: 'auto', alignItems: 'center' }}>
						{links.map((l) => (
							<div key={l.label} className={c.LinkInner} style={{ position: 'static', marginInlineEnd: 0 }}>
								<div className={`${c.Anchor} Panel`} role="link" tabIndex={0} {...makeLinkHandlers(l, 'native')}>
									<div className={c.Link}>
										<span className={c.Text}>{l.label}</span>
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
