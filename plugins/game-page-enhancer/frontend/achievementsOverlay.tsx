import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { AchievementLocator } from './achievementLocator';
import { AchIcon, fmtCount, fmtDate, fmtPercent, getRareColor, isRare, isSecret } from './achievementParts';
import { getLibraryDocument } from './dom';
import { friendAvatar, getFriendAchievements, getFriendsWhoOwn, getMyAvatar, type Friend, type FriendAch } from './friendsCompare';
import { getListIconSrc } from './libraryList';
import type { Achievement, AchievementData } from './matchStore';
import { nat, nc } from './nativeClasses';
import { getCurrentAppid } from './pageWatcher';
import { jellyMove, Select } from './ui';

/**
 * Our copy of Steam's achievements page (what "View My Achievements" opens on
 * a real game). The element tree and every class are copied from Steam's own
 * page (live DOM + its bundle, 2026-10-09), so layout, colours, shadows and the
 * user's skin all come from Steam's CSS:
 *
 *   AchievementsOverlayContainer > AchievementsPageContainer > GamepadPage >
 *   Page (scroll) > [Background (blurred art) , Container > [HeaderContainer, AchievementTabs]] ; CloseButton
 *
 * Tabs: My Achievements (unlocked, then a "Locked Achievements" list, then one
 * "Hidden Achievements" row counting the secret ones) and Global Achievements
 * (rows filled like a bar by the global unlock rate, % on the right, a check
 * for what you own). "Compare to..." (only when friends own the game) shows
 * each achievement with both users' unlock dates / progress.
 * Added on top of native: the jelly tab highlight and a "Save Location" button.
 * Esc, the X, or a click on the dimmed area closes it.
 */

export const OVERLAY_MARKER = 'data-gpe-achoverlay';

let root: Root | undefined;
let host: HTMLElement | undefined;

export function closeAchievementsOverlay() {
	try {
		root?.unmount();
	} catch {
		/* already gone */
	}
	host?.remove();
	root = undefined;
	host = undefined;
}

type Props = { data: AchievementData; resolved: number; shortcutAppid: number; gameName: string };

export function openAchievementsOverlay(props: Props) {
	const doc = getLibraryDocument();
	closeAchievementsOverlay();
	const parent = doc.querySelector('.AppDetailsMain') ?? doc.body;
	host = doc.createElement('div');
	host.setAttribute(OVERLAY_MARKER, String(getCurrentAppid() ?? ''));
	host.className = `${nc('overlay', 'AchievementsOverlayContainer')} ${nat('OverlayAppDetailsTransitionEntered')} gpe-ach gpe-ach-overlay`;
	host.style.cssText = 'position:absolute;inset:0;z-index:40;';
	host.addEventListener('mousedown', (e) => {
		// a click on the dimmed area (outside the page panel and the close button) closes it
		const t = e.target as Element;
		if (!t.closest('.gpe-ach-page') && !t.closest('.CloseButton')) closeAchievementsOverlay();
	});
	parent.appendChild(host);
	root = createRoot(host);
	root.render(<AchievementsPage {...props} />);
}

type Tab = 'mine' | 'global';
const TABS: Array<{ id: Tab; title: string }> = [
	{ id: 'mine', title: 'My Achievements' },
	{ id: 'global', title: 'Global Achievements' },
];

const Prog = ({ pct }: { pct: number }) => (
	<div role="progressbar" aria-valuenow={Math.round(pct)} className={nc('prog', 'ProgressBar')}>
		<div className={nc('prog', 'Percent')} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
	</div>
);

const Check = () => (
	<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="var(--gpe-accent)" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
		<path d="M4 12.5l5 5L20 6.5" />
	</svg>
);

/** Content of one tab; slides in from the side the tab lies on, using Steam's own ContentTransition rules. */
function Pane({ animate, children }: { animate: boolean; children: React.ReactNode }) {
	const [phase, setPhase] = useState<'enter' | 'active' | 'done'>(animate ? 'enter' : 'done');
	useEffect(() => {
		if (!animate) return undefined;
		const view = getLibraryDocument().defaultView;
		let t: ReturnType<typeof setTimeout> | undefined;
		const id = view?.requestAnimationFrame(() =>
			view.requestAnimationFrame(() => {
				setPhase('active');
				// Steam drops the transition classes once it has settled (the active class also changes the panel's padding)
				t = setTimeout(() => setPhase('done'), 460);
			}),
		);
		return () => {
			if (id !== undefined) view?.cancelAnimationFrame(id);
			clearTimeout(t);
		};
	}, [animate]);
	return (
		<div className={`${nc('wrap', 'ContentWrapper')} ${nc('tabs', 'ContentTransition')} ${phase === 'enter' ? nc('tabs', 'Enter') : phase === 'active' ? nc('tabs', 'EnterActive') : ''}`}>
			<div className="Panel">
				<div className={`${nc('tabs', 'TabContentsScroll')} ${nc('scroll', 'ScrollPanel')} ${nc('scroll', 'ScrollY')} Panel`}>
					<div className={`${nc('list', 'AchievementList')} ${nc('page', 'List')} Panel`}>{children}</div>
				</div>
			</div>
		</div>
	);
}

function SearchBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
	return (
		<div className={nc('head', 'SearchField')}>
			<div className="DialogInput_Wrapper _DialogLayout Panel">
				<input className="DialogInput DialogInputPlaceholder DialogTextInputBase Focusable" type="text" placeholder="Search" value={value} onChange={(e) => onChange(e.target.value)} />
			</div>
		</div>
	);
}

type Compare = { friend: Friend; map: Map<string, FriendAch> } | null;

function AchievementsPage({ data, resolved, shortcutAppid, gameName }: Props) {
	const list = data.list ?? [];
	const earned = data.earned ?? 0;
	const total = data.total ?? list.length;
	const partial = !!data.partial;
	const [tab, setTab] = useState<Tab>('mine');
	const [dir, setDir] = useState<'right' | 'left'>('right');
	const [fresh, setFresh] = useState(false);
	const [query, setQuery] = useState('');
	const [locating, setLocating] = useState(false);
	const [friends, setFriends] = useState<Friend[]>([]);
	const [myAvatar, setMyAvatar] = useState<string | undefined>();
	const [compare, setCompare] = useState<Compare>(null);
	const [revealed, setRevealed] = useState<Set<string>>(new Set());
	const doc = getLibraryDocument();
	const heroSrc = useMemo(() => {
		const imgs = Array.from(doc.querySelectorAll<HTMLImageElement>('.AppDetailsMain img.Image')).filter((i) => i.naturalWidth > 800 && i.src && !i.closest('[data-gpe-achoverlay]'));
		return imgs[0]?.src || `https://cdn.cloudflare.steamstatic.com/steam/apps/${resolved}/library_hero.jpg`;
	}, [doc, resolved]);
	const iconSrc = useMemo(() => getListIconSrc(shortcutAppid), [shortcutAppid]);

	// Esc closes
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeAchievementsOverlay();
		doc.addEventListener('keydown', onKey);
		return () => doc.removeEventListener('keydown', onKey);
	}, [doc]);

	useEffect(() => {
		let cancelled = false;
		getFriendsWhoOwn(resolved).then((f) => !cancelled && setFriends(f));
		getMyAvatar().then((a) => !cancelled && setMyAvatar(a));
		return () => {
			cancelled = true;
		};
	}, [resolved]);

	const pickFriend = async (accountId: number) => {
		if (!accountId) return setCompare(null);
		const friend = friends.find((f) => f.accountId === accountId);
		if (!friend) return;
		const map = await getFriendAchievements(resolved, friend.steamId);
		setCompare({ friend, map });
	};

	const switchTab = (next: Tab) => {
		if (next === tab) return;
		setDir(TABS.findIndex((t) => t.id === next) > TABS.findIndex((t) => t.id === tab) ? 'right' : 'left');
		setFresh(true);
		setTab(next);
	};

	// ---- jelly highlight under the tab strip: same look as Steam's selected tab, but it slides + squishes
	const tabsRef = useRef<HTMLDivElement | null>(null);
	const pillRef = useRef<HTMLDivElement | null>(null);
	const probeRef = useRef<HTMLDivElement | null>(null);
	const lastBox = useRef<{ left: number; width: number } | null>(null);
	const [pillStyle, setPillStyle] = useState<React.CSSProperties>({});
	useLayoutEffect(() => {
		const probe = probeRef.current;
		if (!probe) return;
		const cs = probe.ownerDocument.defaultView?.getComputedStyle(probe);
		if (cs) setPillStyle({ background: cs.backgroundColor, borderRadius: cs.borderRadius, boxShadow: cs.boxShadow });
	}, []);
	useLayoutEffect(() => {
		const strip = tabsRef.current;
		const pill = pillRef.current;
		if (!strip || !pill) return;
		const el = strip.querySelector<HTMLElement>(`[data-tab="${tab}"]`);
		if (!el) return;
		const box = { left: el.offsetLeft, width: el.offsetWidth };
		pill.style.top = `${el.offsetTop}px`;
		pill.style.height = `${el.offsetHeight}px`;
		jellyMove(pill, lastBox.current, box);
		lastBox.current = box;
	}, [tab]);

	// ---- data for the lists
	const q = query.trim().toLowerCase();
	const match = (a: Achievement) => !q || a.name.toLowerCase().includes(q) || (a.desc ?? '').toLowerCase().includes(q);
	const unlockedRows = list.filter((a) => a.earned && match(a));
	const lockedRows = list.filter((a) => !a.earned && !isSecret(a) && match(a));
	const secretCount = list.filter(isSecret).length;
	const globalRows = useMemo(() => list.filter(match).sort((x, y) => (y.percent ?? -1) - (x.percent ?? -1)), [list, q]); // eslint-disable-line react-hooks/exhaustive-deps
	const pct = total > 0 ? Math.round((100 * earned) / total) : 0;
	const pctLabel = pct === 0 && earned > 0 ? '(<1%)' : pct === 100 && earned < total ? '(>99%)' : `(${pct}%)`;

	const row = (a: Achievement) => {
		const friendInfo = compare?.map.get(a.id.toLowerCase());
		const rare = isRare(a);
		const achiever = (primary: boolean, unlockTime: number | undefined, prog: { cur: number; max: number } | undefined, src?: string) => (
			<div className={`${nc('list', 'ComparisonAchieverInfo')} ${primary ? 'Primary' : nc('list', 'Secondary')} ${unlockTime ? 'Achieved' : nc('list', 'Unachieved')}`}>
				{!!unlockTime && <div className={nc('list', 'UnlockDate')}>Unlocked {fmtDate(unlockTime, true)}</div>}
				{!unlockTime && prog && prog.max > 0 && (
					<>
						<div className={nc('list', 'ProgressContainer')}>
							<Prog pct={(100 * prog.cur) / prog.max} />
						</div>
						<div className={nc('list', 'ProgressLabel')}>{`${fmtCount(prog.cur)} / ${fmtCount(prog.max)}`}</div>
					</>
				)}
				<div className={nc('list', 'AvatarContainer')}>{src ? <img alt="" src={src} /> : null}</div>
			</div>
		);
		return (
			<div key={a.id} className={`${nc('list', 'AchievementListItemBase')} Panel`} tabIndex={0}>
				<div className={nc('list', 'Container')}>
					<div>
						<AchIcon a={a} bare />
					</div>
					<div className={nc('list', 'Content')}>
						<div className={`${nc('list', 'VerticalContent')} ${nc('list', 'AchievementContent')}`}>
							<div className={nc('list', 'AchievementTitle')}>{a.name}</div>
							<div className={nc('list', 'AchievementDescription')}>{a.desc || ''}</div>
							{a.earned && a.percent !== undefined && (
								<div className={`${nc('list', 'AchievementGlobalPercentage')} ${nc('list', 'InBody')}`} style={rare ? { color: getRareColor(doc) } : undefined}>
									{fmtPercent(a.percent)} of players have this achievement
								</div>
							)}
						</div>
					</div>
					<div className={nc('list', 'Right')}>
						{compare ? (
							<div className={`${nc('list', 'VerticalContent')} ${nc('list', 'ComparisonAchieverColumn')}`}>
								{achiever(true, a.time, a.progress, myAvatar)}
								{achiever(
									false,
									friendInfo?.achieved ? friendInfo.time : undefined,
									friendInfo && friendInfo.max > 0 ? { cur: friendInfo.cur, max: friendInfo.max } : a.progress ? { cur: 0, max: a.progress.max } : undefined,
									compare.friend.avatar ?? friendAvatar(compare.friend.accountId),
								)}
							</div>
						) : (
							<div className={`${nc('list', 'VerticalContent')} ${nc('list', 'AlignEnd')}`}>
								{a.earned && <div className={nc('list', 'UnlockDate')}>{a.time ? `Unlocked ${fmtDate(a.time, true)}` : 'Unlocked'}</div>}
								{a.progress && !a.earned && (
									<div className={`${nc('list', 'VerticalContent')} ${nc('list', 'AlignEnd')}`}>
										<div className={nc('list', 'ProgressCount')}>{`${fmtCount(a.progress.cur)} / ${fmtCount(a.progress.max)}`}</div>
										<div className={nc('list', 'ProgressBar')}>
											<Prog pct={(100 * a.progress.cur) / a.progress.max} />
										</div>
									</div>
								)}
							</div>
						)}
					</div>
				</div>
			</div>
		);
	};

	const globalRow = (a: Achievement) => {
		const secret = !!a.hidden && !revealed.has(a.id);
		const p = a.percent ?? 0;
		return (
			<div key={a.id} className={nc('list', 'GlobalAchievementListItem')} tabIndex={0} onClick={() => secret && setRevealed((s) => new Set(s).add(a.id))}>
				<div className={nc('list', 'UnlockContainer')}>{a.earned && <Check />}</div>
				<div className={`${nc('list', 'Content')} ${secret ? nc('list', 'Hidden') : ''}`}>
					<div className={nc('list', 'ImageContainer')}>
						<AchIcon a={{ ...a, earned: true, hidden: secret }} bare />
					</div>
					<div className={nc('list', 'Right')}>
						<div className={nc('list', 'Info')}>
							<div className={nc('list', 'Title')}>{secret ? 'Hidden achievement' : a.name}</div>
							<div className={nc('list', 'Description')}>{secret ? 'Details for this achievement will be revealed once unlocked' : a.desc || ''}</div>
						</div>
						<div className={nc('list', 'Percent')}>{p.toFixed(1)}%</div>
						{secret && <div className={nc('list', 'SpoilerWarning')}>Click to show spoiler</div>}
					</div>
					<div className={nc('list', 'ProgressFill')} style={{ width: `${p}%` }} />
				</div>
			</div>
		);
	};

	const compareOptions = [{ data: 0, label: compare ? 'Clear Comparison' : 'Compare to...' }, ...friends.map((f) => ({ data: f.accountId, label: f.name }))];

	return (
		<div className={nc('overlay', 'AchievementsPageContainer')}>
			<div className={`${nc('gp', 'GamepadPage')} ${nc('gp', 'Flexed')} ${nc('gp', 'OverflowHidden')} Panel`} style={{ ['--gamepad-page-content-max-width' as string]: '9007199254740991px' }}>
				<div className={`${nc('page', 'Page')} ${nc('scroll', 'ScrollPanel')} ${nc('scroll', 'ScrollY')} Panel gpe-ach-page`} style={{ scrollPaddingTop: 0 }}>
					<div className={nc('page', 'Background')}>
						<div className={nc('page', 'Blur')} />
						<div className={`${nc('gimg', 'Container')} ${nc('gimg', 'GreyBackground')} ${nc('page', 'HeaderImage')}`}>
							<img alt="" className={`${nc('gimg', 'Image')} ${nc('gimg', 'Visibility')} ${nc('gimg', 'Visible')}`} src={heroSrc} />
						</div>
					</div>
					<div className={`${nc('page', 'Container')} Panel`}>
						<div className={`${nc('page', 'HeaderContainer')} Panel`}>
							<div className={nc('head', 'Container')}>
								<div className={nc('head', 'Content')}>
									<div className={nc('head', 'Title')}>
										{iconSrc && (
											<div className={`${nc('gimg', 'Container')} ${nc('gimg', 'GreyBackground')} ${nc('head', 'GameIcon')}`}>
												<img alt="" className={`${nc('gimg', 'Image')} ${nc('gimg', 'Visibility')} ${nc('gimg', 'Visible')}`} src={iconSrc} />
											</div>
										)}
										{gameName}
									</div>
									<div className="Panel" tabIndex={0}>
										<div className={nc('head', 'StatsBlock')}>
											<div className={`${nc('head', 'Stat')} ${nc('head', 'BigStat')}`}>
												<div className={nc('head', 'StatLabelAndValue')}>
													<div className={nc('head', 'ProgressLabel')}>
														<div className={nc('head', 'Label')}>{partial ? `${earned} achievements earned` : `${earned} of ${total} achievements earned`}</div>
														{!partial && <div className={nc('head', 'Label')}>{pctLabel}</div>}
													</div>
													{!partial && (
														<div className={nc('head', 'Progress')}>
															<Prog pct={pct} />
														</div>
													)}
												</div>
											</div>
										</div>
									</div>
								</div>
							</div>
						</div>

						<div className={`${nc('page', 'AchievementTabs')} Panel`}>
							<div className={`${nc('tabs', 'GamepadTabbedPage')} ${nc('tabs', 'CanBeHeaderBackground')} Panel`}>
								<div className={nc('tabs', 'TabHeaderRowWrapper')}>
									<div className={nc('tabs', 'TabRow')}>
										<div className={nc('tabs', 'Glyphs')} />
										<div className={nc('tabs', 'TabRowTabs')} role="tablist" aria-orientation="horizontal">
											<div className={nc('tabs', 'TabsRowScroll')}>
												<div ref={tabsRef} className={`${nc('tabs', 'FixCenterAlignScroll')} ${nc('scroll', 'ScrollPanel')} ${nc('scroll', 'ScrollX')} Panel`} style={{ position: 'relative' }}>
													<div className={nc('tabs', 'TabRowSpacer')} />
													<div ref={pillRef} className="gpe-pill" style={pillStyle} />
													{TABS.map((t) => (
														<div
															key={t.id}
															data-tab={t.id}
															role="tab"
															aria-selected={tab === t.id}
															tabIndex={0}
															className={`${nc('tabs', 'Tab')} ${tab === t.id ? nc('tabs', 'Selected') : ''} gpe-tab Panel`}
															onClick={() => switchTab(t.id)}
															onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && switchTab(t.id)}
														>
															<span className={nc('tabs', 'TabTitle')}>{t.title}</span>
														</div>
													))}
													<div className={nc('tabs', 'TabRowSpacer')} />
													<div ref={probeRef} className={`${nc('tabs', 'Tab')} ${nc('tabs', 'Selected')}`} style={{ position: 'absolute', visibility: 'hidden', pointerEvents: 'none', width: 0, height: 0, padding: 0 }} />
												</div>
											</div>
										</div>
										<div className={nc('tabs', 'Glyphs')} />
									</div>
								</div>
								<div className={`${nc('tabs', 'TabContents')} Panel`}>
									<div className={`${nc('wrap', 'TransitionGroup')} ${dir === 'right' ? nc('tabs', 'Right') : nc('tabs', 'Left')}`}>
										<Pane key={tab} animate={fresh}>
											{tab === 'mine' ? (
												<>
													<div className={`${nc('head', 'AchievementSearchHeader')} ${nc('page', 'MyAchievementsHeader')} Panel`}>
														<div className={nc('head', 'LeftContent')}>
															<button type="button" className="gpe-btn ghost gpe-ach-loc" onClick={() => setLocating((v) => !v)}>
																{locating ? 'Hide Save Location' : 'Save Location'}
															</button>
														</div>
														<SearchBox value={query} onChange={setQuery} />
														{friends.length > 0 && (
															<div className={nc('head', 'RightContent')}>
																<div className={nc('page', 'CompareButtonContainer')}>
																	<Select native align="right" options={compareOptions} value={compare?.friend.accountId ?? 0} display={compare ? `Compared to ${compare.friend.name}` : 'Compare to...'} onChange={pickFriend} label="Compare to" />
																</div>
															</div>
														)}
													</div>
													{locating && (
														<div style={{ margin: '0 0 10px' }}>
															<AchievementLocator resolved={resolved} data={data} />
														</div>
													)}
													{unlockedRows.map(row)}
													{lockedRows.length > 0 && (
														<>
															<div className={nc('list', 'ListTitle')}>Locked Achievements</div>
															{lockedRows.map(row)}
														</>
													)}
													{secretCount > 0 && (
														<>
															<div className={nc('list', 'ListTitle')}>Hidden Achievements</div>
															<div className={`${nc('list', 'AchievementListItemBase')} Panel`} tabIndex={0}>
																<div className={nc('list', 'Container')}>
																	<div>
																		<AchIcon a={{ id: '', name: '', earned: false, hidden: true }} />
																	</div>
																	<div className={nc('list', 'Content')}>
																		<div className={`${nc('list', 'VerticalContent')} ${nc('list', 'HiddenAchievementContent')}`}>
																			<div className={nc('list', 'AchievementTitle')}>{secretCount === 1 ? '1 hidden achievement remaining' : `${secretCount} hidden achievements remaining`}</div>
																			<div className={nc('list', 'AchievementDescription')}>
																				{secretCount === 1 ? 'Details for this achievement will be revealed once unlocked' : 'Details for each achievement will be revealed once unlocked'}
																			</div>
																		</div>
																	</div>
																</div>
															</div>
														</>
													)}
													{unlockedRows.length + lockedRows.length === 0 && secretCount === 0 && <div style={{ opacity: 0.6, padding: 12 }}>No achievements match “{query}”.</div>}
												</>
											) : (
												<>
													<div className={`${nc('head', 'AchievementSearchHeader')} Panel`}>
														<div className={nc('head', 'LeftContent')}>
															<div className={nc('list', 'Avatar')}>{myAvatar && <img alt="" src={myAvatar} />}</div>
														</div>
														<SearchBox value={query} onChange={setQuery} />
														<div className={nc('head', 'RightContent')}>
															<div className={nc('list', 'HeaderText')}>% of all players</div>
														</div>
													</div>
													{globalRows.map(globalRow)}
													{globalRows.length === 0 && <div style={{ opacity: 0.6, padding: 12 }}>No achievements match “{query}”.</div>}
												</>
											)}
										</Pane>
									</div>
								</div>
							</div>
						</div>
					</div>
				</div>
			</div>
			<div className={nc('overlay', 'CloseButton')} role="button" aria-label="Close (Esc)" title="Close (Esc)" onClick={closeAchievementsOverlay}>
				<svg version="1.1" className="SVGIcon_Button SVGIcon_X_Line" x="0px" y="0px" width="256px" height="256px" viewBox="0 0 256 256">
					<line fill="none" stroke="#FFFFFF" strokeWidth="45" strokeMiterlimit="10" x1="212" y1="212" x2="44" y2="44" />
					<line fill="none" stroke="#FFFFFF" strokeWidth="45" strokeMiterlimit="10" x1="44" y1="212" x2="212" y2="44" />
				</svg>
			</div>
		</div>
	);
}

// debugging aid (CDP): `__gpeOpenAch({ data, resolved, shortcutAppid, gameName })` opens the page with arbitrary data, see the millennium-plugin-dev skill
(globalThis as any).__gpeOpenAch = openAchievementsOverlay;
