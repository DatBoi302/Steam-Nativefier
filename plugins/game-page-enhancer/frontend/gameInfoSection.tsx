import { useEffect, useState } from 'react';
import { RenameRow, SubTitle } from './linksSection';
import { getDisplayName, isShortcutApp } from './matchStore';
import { MatchEditor } from './matchPanel';
import { isPageSettingsOpen, subscribePageSettings } from './pageSettingsStore';
import { PlaytimeRow, VersionRow } from './playtimeUi';
import { Collapse, Section } from './ui';

/**
 * "Game Info": the blocks of the page settings that are about the GAME rather than about this plugin's look -- the Steam match (non-Steam
 * games), the name in the library, the version and the play time -- in the wide left column, right above the Emulator widget, in two columns
 * (the match on the left, the three small ones stacked on the right). It unfolds and folds together with the page settings (hamburger button)
 * and is only built after they were opened once. The right column keeps the artwork, logo, links and widget options, so it is much shorter.
 */
export function GameInfoSection({ appid }: { appid: number }) {
	const [open, setOpen] = useState(isPageSettingsOpen());
	const [ever, setEver] = useState(isPageSettingsOpen());
	useEffect(
		() =>
			subscribePageSettings(() => {
				const o = isPageSettingsOpen();
				if (o) setEver(true);
				setOpen(o);
			}),
		[],
	);
	if (!ever) return null;
	const shortcut = isShortcutApp(appid);
	const name = getDisplayName(appid) ?? '';
	return (
		<Collapse open={open}>
			<Section title="Game Info">
				<div className="gpe-collapse-pad">
					{shortcut ? (
						<div className="gpe-info-grid">
							<div className="gpe-info-col">
								<SubTitle>Game match</SubTitle>
								<MatchEditor appid={appid} displayName={name} />
							</div>
							<div className="gpe-info-col">
								<SubTitle>Name, version and play time</SubTitle>
								<div className="gpe-card gpe-info-stack">
									<div className="gpe-info-field">
										<div className="gpe-info-head">
											<span>Library Name</span>
										</div>
										<RenameRow appid={appid} />
									</div>
									<div className="gpe-info-field">
										<div className="gpe-info-head">
											<span>Game Version</span>
										</div>
										<VersionRow appid={appid} />
									</div>
									<div className="gpe-info-field">
										<PlaytimeRow appid={appid} heading="Play Time" />
									</div>
								</div>
							</div>
						</div>
					) : (
						<div className="gpe-info-one">
							<SubTitle>Library Name</SubTitle>
							<RenameRow appid={appid} />
						</div>
					)}
				</div>
			</Section>
		</Collapse>
	);
}
