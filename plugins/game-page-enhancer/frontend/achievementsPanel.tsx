import { steamWord } from './steamWords';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { breaks } from './diag/breaks';
import { achievementHoverProps } from './achievementHover';
import { openAchievementsOverlay } from './achievementsOverlay';
import { openNativeAchievements, refreshNativeAchievements } from './nativeAchievements';
import { AchIcon, isSecret } from './achievementParts';
import { getNativeHeaderClass, getSectionClasses, sectionClass } from './dom';
import { sourceLine, type Achievement, type AchievementData } from './matchStore';
import { nat } from './nativeClasses';
import { InjectControls } from './achievementInject';
import { getMissingShortcuts } from './libraryList';
import { Muted } from './ui';

/**
 * The Achievements section, built in Steam's own markup (right column of a
 * real game): "You've unlocked 19/132 (14%)", a progress bar, the latest
 * unlock featured (icon + name + description), a strip of more unlocked
 * icons with a "+N" chip, a "Locked Achievements" strip, and a "View My
 * Achievements" button that opens our copy of Steam's achievements page.
 * Hovering an icon shows Steam's hover card (achievementHover.tsx). All native
 * classes (nativeClasses.ts), so it follows the user's skin. Data: emulator
 * save files + Steam's schema (backend/achievements.lua); rendered only when
 * a save exists. Read-only.
 */

const STRIP = 7; // icons per strip before the "+N" chip, like Steam's right column

/** `hidden` = still-locked secret achievements: never shown as icons, they only add to the "+N" count (like Steam). */
function Strip({ items, achieved, onMore, hidden = 0 }: { items: Achievement[]; achieved: boolean; onMore: () => void; hidden?: number }) {
	const box = useRef<HTMLDivElement | null>(null);
	const [room, setRoom] = useState(STRIP + 1); // cells that fit in one line, the "+N" chip counted: a theme with a narrow column or wide padding has fewer
	useLayoutEffect(() => {
		const e = box.current;
		if (!e || breaks.achfit) return undefined;
		const fit = () => {
			const s = e.ownerDocument.defaultView!.getComputedStyle(e);
			const cell = e.querySelector<HTMLElement>('.gpe-achcell')?.parentElement?.offsetWidth ?? 0;
			const wide = e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
			if (cell && wide > 0) setRoom(Math.max(2, Math.min(STRIP + 1, Math.floor((wide + 1) / cell))));
		};
		fit();
		const ro = new ResizeObserver(fit);
		ro.observe(e);
		return () => ro.disconnect();
	}, []);
	if (items.length + hidden === 0) return null;
	const all = items.length + hidden;
	const shown = items.slice(0, Math.min(STRIP, all > Math.min(STRIP, room) ? room - 1 : room));
	const rest = items.length - shown.length + hidden;
	return (
		<div className={nat('Additional')} ref={box}>
			<div className={nat('InnerContainer', 'ItemWrapper')}>
				{shown.map((a) => (
					<div key={a.id} className={nat('ItemWrapper')}>
						<div role="link" className={`${nat('AdditionalItem')} ${nat(achieved ? 'Achieved' : 'NotAchieved')} gpe-achcell Panel`} onClick={onMore} {...achievementHoverProps(a)}>
							<div className={`${nat('AchievementHoverContainer')} Panel`}>
								<AchIcon a={a} />
							</div>
						</div>
					</div>
				))}
				{rest > 0 && (
					<div className={nat('ItemWrapper')}>
						<div className={`${nat('AdditionalItem')} ${nat('RemainderContainer')} Panel`} role="button" onClick={onMore}>
							<div className={nat('Remainder')}>
								<div className={nat('RemainderText')}>+{rest}</div>
							</div>
						</div>
					</div>
				)}
			</div>
		</div>
	);
}

export function AchievementsPanel({ data, resolved, shortcutAppid, gameName, rightColumn, noEmu, onDone }: { data: AchievementData; resolved: number; shortcutAppid: number; gameName: string; rightColumn: boolean; noEmu?: boolean; onDone?: () => void }) {
	const c = getSectionClasses();
	const headerClass = getNativeHeaderClass() ?? `${c.Reset} ${c.SectionHeader} ${c.PadLeft}`;
	const list = data.list ?? [];
	const earned = data.earned ?? 0;
	const total = data.total ?? list.length;
	const partial = !!data.partial;
	const pct = total > 0 ? Math.round((100 * earned) / total) : 0;
	const unlocked = list.filter((a) => a.earned); // newest first (backend order)
	const locked = list.filter((a) => !a.earned && !isSecret(a));
	const hiddenLeft = list.filter(isSecret).length;
	// Steam's own rule (AppDetails achievements section): exactly 2 unlocked -> both featured with their description, otherwise 1
	const featured = unlocked.slice(0, unlocked.length === 2 ? 2 : 1);
	const allDone = !partial && total > 0 && earned >= total;
	/** the game's exe is gone (uninstalled): nothing can be added to it, and the note says why the list is what it is */
	const gone = getMissingShortcuts().has(shortcutAppid);
	// Steam's own page with our data first (follows every Steam redesign by itself); our copy when that can't work
	const open = (): void =>
		void openNativeAchievements(shortcutAppid, data, resolved).then((ok): void => {
			if (!ok) openAchievementsOverlay({ data, resolved, shortcutAppid, gameName });
		});
	useEffect((): void => refreshNativeAchievements(shortcutAppid, data, resolved), [shortcutAppid, data, resolved]);

	return (
		<div className={`${c.AppDetailsSection} gpe-ach Panel`} role="region">
			<h2 className={headerClass}>
				<div className={c.Label}>
					<div className={c.LabelText}>Achievements</div>
				</div>
			</h2>
			<div className={`${c.AppDetailsSectionContainer} ${c.AppDetailsSectionHasLabel} ${rightColumn ? c.RightColumnSection : ''} Panel`}>
				<div className={`${sectionClass('Highlight')} ${nat('HighlightDiv')}`} role="button" style={{ cursor: 'pointer' }} onClick={open}>
					<div className={nat('UnlockedLabel')}>
						<span> {allDone ? `You've unlocked all achievements! ${earned}/${total}` : partial ? `You've unlocked ${earned}` : steamWord("You've unlocked %1$s/%2$s", earned, total)}</span>
						{!partial && !allDone && <span className={nat('UnlockedLabelPercent')}> ({pct}%)</span>}
					</div>
					{!partial && (
						<div className={nat('AchievementProgressContainer')}>
							<div className={nat('AchievementProgress')} style={{ width: `${pct}%` }} />
						</div>
					)}
					<div className={nat('GlobalStatLabel')} />
				</div>
				<div className={c.Body}>
					{featured.map((f) => (
						<div key={f.id} role="link" className={`${nat('RightAchievementSection')} ${nat('Achieved')} ${nat('Featured')} Panel`} onClick={open}>
							<div className={`${nat('AchievementHoverContainer')} Panel`} {...achievementHoverProps(f)}>
								<AchIcon a={f} />
							</div>
							<div className={nat('TextSection')}>
								<div className={nat('Name', 'TextSection')}>{f.name}</div>
								<div className={nat('Desc', 'TextSection')}>{isSecret(f) ? 'Hidden achievement' : f.desc || ''}</div>
							</div>
						</div>
					))}
					<Strip items={unlocked.slice(featured.length)} achieved onMore={open} />
					{locked.length + hiddenLeft > 0 && (
						<div className={`${nat('UnachievedSection')} ${nat('ShowDivider')}`}>
							<div className={nat('Label', 'UnachievedSection')}>{steamWord('Locked Achievements')}</div>
							<Strip items={locked} achieved={false} onMore={open} hidden={hiddenLeft} />
						</div>
					)}
					<Muted style={{ marginTop: 8 }}>
						{data.pending && gone ? (
							<span>Not installed, and no unlocks were saved from when it was: every achievement shows as locked.</span>
						) : data.source === 'saved copy' && gone ? (
							<span title={data.path}>Not installed: your unlocks from the last time they were read.</span>
						) : data.pending && noEmu ? (
							<span>No unlocks found on this PC. This copy of the game doesn’t save achievements, so they stay locked.</span>
						) : data.pending ? (
							<span>No unlocks yet: your first one shows up here (and as a toast) while you play.</span>
						) : data.source === 'saved copy' ? (
							<span title={data.path}>No save found. Showing the copy from your last read.</span>
						) : (
							<span title={data.path}>{sourceLine(data.source)}</span>
						)}
						{partial && ' Steam’s full list couldn’t be loaded, so only unlocked achievements are shown.'}
					</Muted>
					{data.pending && !gone && !noEmu && (
						<div style={{ margin: '8px 0 10px' }}>
							<InjectControls appid={shortcutAppid} resolved={resolved} onDone={onDone} />
						</div>
					)}
					<button type="button" className={`${c.Button} ${nat('BottomRight')}`} role="button" style={{ padding: '0 22px', minWidth: 170 }} onClick={open}>
						{steamWord('View My Achievements')}
					</button>
				</div>
			</div>
		</div>
	);
}
