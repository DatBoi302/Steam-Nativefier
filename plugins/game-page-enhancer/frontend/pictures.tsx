import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { coverOf, Img } from './coverFan';
import { breaks } from './diag/breaks';
import { getLibraryDocument } from './dom';
import { mixed, useStar } from './exampleGame';
import { getOverride } from './matchStore';
import { useShots } from './shots';
import { AchPic, useUnlocks } from './exampleUnlocks';
import { useSlide } from './motion';
import { usePrefTick } from './prefBus';
import { headerSizes } from './pageFlags';
import { PageKind, playbarScopeOn, playbarStats, shownIsShortcut, usePlaybarTick } from './playbarSettings';
import { getPresetCache, presetLabel, type Preset } from './presetStore';
import { Sym } from './symbols';

/**
 * Round 3: the live pictures beside the settings. A picture reads the owner's real values (through the row's own bind), redraws when a
 * setting changes, and takes its art from the shared example game. Pointing at or focusing a setting lights its place in the picture with
 * ONE frame that glides there; a setting with no visible effect says so in the caption. Every listener, observer and timer is removed
 * when the picture goes away.
 */

type Reader = (id: string, kind?: 'steam' | 'ns') => unknown;
let reader: Reader = () => undefined;
/** The schema hands over the function that reads a row's current value (set once, avoids an import loop). */
export const setRowReader = (f: Reader): void => void (reader = f);
export const rv = <T,>(id: string, def: T, kind: 'steam' | 'ns' = 'ns'): T => {
	const v = reader(id, kind);
	return (v === undefined ? def : v) as T;
};

const NOTE: Record<string, string> = {
	updLook: 'Checked for the games you installed from Add Games.',
	updAuto: 'Off: you press Update yourself.',
	updList: 'Games with a newer version, and the ones that are not checked.',
	importCol: 'A collection in Steam for each store: GOG, Epic Games, and so on.',
	gogDirect: 'Off: games that GOG Galaxy knows start through it.',
	xbLayer: 'Shown over the game; nothing in the game is changed.',
	achAutoLists: 'This changes how unlocks are found, nothing on the page itself.',
	achDirs: 'This changes where unlocks are looked for, nothing on the page itself.',
	keySteam: 'The key is only used to read a game’s stats list; the page looks the same.',
	keySgdb: 'The key only lets the plugin ask SteamGridDB more often.',
	icons: 'This keeps the small icon in Steam’s list once a game’s files are gone.',
	foldMem: 'Remembering folds shows when you come back to a game, not here.',
	clkStore: 'This changes what a click does, not how the page looks. A small globe marks what opens in your browser.',
	clkLink: 'This changes what a click does, not how the page looks. A small globe marks what opens in your browser.',
	clkNews: 'This changes what a click does, not how the page looks. A small globe marks what opens in your browser.',
};
const DEFAULT_NOTE = 'This setting changes something you cannot see in this picture.';

const reduced = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Where the frames of a setting belong, in window pixels: never past the picture's own edge, where they would be cut off. */
export function litBoxes(w: HTMLElement, id: string): DOMRect[] {
	const all = [...w.querySelectorAll<HTMLElement>(`[data-f~="${CSS.escape(id)}"]`)].filter((e) => e.getClientRects().length && !e.closest('.gwv-part.off'));
	const els = all.filter((e) => !all.some((o) => o !== e && o.contains(e))); // a part of something framed needs no frame of its own
	const groups = new Map<Element | null, DOMRect[]>();
	for (const e of els) groups.set(e.parentElement, [...(groups.get(e.parentElement) ?? []), e.getBoundingClientRect()]);
	const q = w.getBoundingClientRect();
	const g = 4;
	return [...groups.values()].map((rs) => {
		const l = Math.max(q.left + 2, Math.min(...rs.map((a) => a.left)) - g);
		const t = Math.max(q.top + 2, Math.min(...rs.map((a) => a.top)) - g);
		const r = Math.min(q.right - 2, Math.max(...rs.map((a) => a.right)) + g);
		const b = Math.min(q.bottom - 2, Math.max(...rs.map((a) => a.bottom)) + g);
		return new DOMRect(l, t, Math.max(0, r - l), Math.max(0, b - t));
	});
}

/** The frames around the lit places, plus the caption. `children` is the picture; elements carry data-f="rowId otherRowId". */
export function LitPane({ children, cap, k, foot }: { children: ReactNode; cap: string; k: string; foot?: ReactNode }) {
	const wrap = useRef<HTMLDivElement | null>(null);
	const pool = useRef<HTMLElement | null>(null);
	const [lit, setLit] = useState('');
	const [miss, setMiss] = useState(false);
	const tick = usePrefTick();
	const leave = useRef(0);

	useEffect(() => {
		const doc = wrap.current?.ownerDocument;
		if (!doc) return undefined;
		const idOf = (t: EventTarget | null): string => {
			const row = (t as HTMLElement | null)?.closest?.('.gw-pvl [data-r], .gw-cl [data-r]') as HTMLElement | null;
			return row?.dataset.r ?? '';
		};
		const on = (e: Event): void => {
			const id = idOf(e.target);
			window.clearTimeout(leave.current);
			if (id) setLit(id);
			else leave.current = window.setTimeout(() => setLit(''), 160); // crossing the gap between two rows is not leaving
		};
		const off = (e: Event): void => {
			if (!idOf(e.target)) return;
			window.clearTimeout(leave.current);
			leave.current = window.setTimeout(() => setLit(''), 160);
		};
		doc.addEventListener('mouseover', on);
		doc.addEventListener('focusin', on);
		doc.addEventListener('mouseout', off);
		doc.addEventListener('focusout', off);
		return () => {
			window.clearTimeout(leave.current);
			doc.removeEventListener('mouseover', on);
			doc.removeEventListener('focusin', on);
			doc.removeEventListener('mouseout', off);
			doc.removeEventListener('focusout', off);
		};
	}, []);

	/** One frame around each thing the lit setting changes; pieces that sit together in one box (a list of posts) share a frame. */
	const place = (): void => {
		const w = wrap.current;
		const p = pool.current;
		if (!w || !p) return;
		const boxes = lit ? litBoxes(w, lit) : [];
		const some = boxes.length > 0;
		setMiss((m) => (m === (!!lit && !some) ? m : !!lit && !some));
		const q = w.getBoundingClientRect();
		while (p.children.length < boxes.length) p.appendChild(p.ownerDocument.createElement('i')).className = 'gwv-foc';
		[...p.children].forEach((c, i) => {
			const f = c as HTMLElement;
			const a = boxes[i];
			if (!a) return f.classList.remove('on');
			const fresh = !f.classList.contains('on');
			if (fresh || reduced()) f.style.transition = 'none';
			f.style.translate = `${a.left - q.left - w.clientLeft}px ${a.top - q.top - w.clientTop}px`;
			f.style.width = `${a.width}px`;
			f.style.height = `${a.height}px`;
			if (fresh || reduced()) {
				void f.offsetWidth;
				f.style.transition = '';
			}
			f.classList.add('on');
		});
	};
	useLayoutEffect(place); // after every draw: the picture may have just changed under the frame
	useEffect(() => {
		const w = wrap.current;
		if (!w || typeof ResizeObserver === 'undefined') return undefined;
		const ro = new ResizeObserver(() => place());
		ro.observe(w);
		return () => ro.disconnect();
	}); // eslint-disable-line react-hooks/exhaustive-deps

	void tick;
	return (
		<div className="gw-sf gwv" data-pv={k}>
			<div className="gwv-in" ref={wrap}>
				{children}
				<span className="gwv-focs" ref={(e) => void (pool.current = e)} aria-hidden="true" />
			</div>
			{foot}
			<p className="gwv-cap">{miss ? (lit.startsWith('pb-') || wrap.current?.querySelector(`.gwv-part.off [data-f~="${CSS.escape(lit)}"]`) ? 'Switched off, so the page leaves it out.' : lit.startsWith('lk:') ? 'Hidden until you switch it on for a game.' : NOTE[lit] ?? DEFAULT_NOTE) : cap}</p>
		</div>
	);
}

export const heroUrl = (id: number, ext: string) => `https://steamloopback.host/customimages/${id}_hero.${ext}`;
export const logoUrl = (id: number) => `https://steamloopback.host/customimages/${id}_logo.png`;

const Mark = () => (
	<s className="gwv-og" aria-hidden="true">
		<svg viewBox="0 0 24 24">
			<circle cx="12" cy="12" r="9" />
			<path d="M3 12h18M12 3c3 2.5 4 5.5 4 9s-1 6.5-4 9c-3-2.5-4-5.5-4-9s1-6.5 4-9z" />
		</svg>
	</s>
);

/** A piece of the page that a setting puts there or takes away: it folds open and shut, so nothing under it jumps. */
const Part = ({ on, children }: { on: boolean; children: ReactNode }) => (
	<div className={`gwv-part${on ? '' : ' off'}`} aria-hidden={!on}>
		<div>{children}</div>
	</div>
);

/** A section of the page: Steam's title line above Steam's box. The arrow is there when these pages fold. */
const Card = ({ title, f, k, children, chip, shut }: { title: string; f?: string; k: string; children: ReactNode; chip?: boolean; shut?: boolean }) => (
	<div className="gwv-sec" data-z="" data-k={k} data-f={f}>
		<b data-f="fold foldAnim foldMem">
			{title}
			{chip && (
				<span className="gwv-new" data-f="newsNew newsChip">
					NEW
				</span>
			)}
			{forKind('fold', 'all') && (
				<svg viewBox="0 0 24 24" aria-hidden="true">
					<path d="m6 9 6 6 6-6" />
				</svg>
			)}
		</b>
		<Part on={!shut}>
			<div className="gwv-box">{children}</div>
		</Part>
	</div>
);

const POSTS: [string, 'u' | 'o' | 'p', string][] = [
	['Update 1.0.3', 'u', 'Yesterday'],
	['Winter event', 'o', 'Dec 12'],
	['Review round-up', 'p', 'Dec 10'],
	['Update 1.0.2', 'u', 'Dec 4'],
	['From the developers', 'o', 'Nov 28'],
	['Update 1.0.1', 'u', 'Nov 20'],
	['Now on sale', 'p', 'Nov 14'],
	['Update 1.0', 'u', 'Nov 2'],
];
const POST_KIND = { u: 'Patch notes', o: 'Official post', p: 'Press' };
const STAT_VALUE: Record<string, string> = { lastplayed: 'Today', playtime: '6.5 h', achievements: '9/24', version: '1.0.3', size: '465 MB', players: '910', cloud: 'Up to date', cloudsync: 'Up to date', dateadded: 'Dec 11' };
const STAT_LABEL: Record<string, string> = { lastplayed: 'Last played', playtime: 'Play time', achievements: 'Achievements', version: 'Version', size: 'Size on disk', players: 'Players', cloud: 'Cloud', cloudsync: 'Cloud', dateadded: 'Added' };

/** A crop of the game's own art, used for the shots, posts and community pictures. */
const crop = (id: number | null, i: number, size = 260): CSSProperties => ({
	backgroundImage: id ? `url(${heroUrl(id, 'png')}), url(${heroUrl(id, 'jpg')})` : undefined,
	backgroundSize: `${size}% auto`,
	backgroundPosition: `${[8, 92, 50, 30, 70][i % 5]}% ${[30, 60, 90, 40, 75][i % 5]}%`,
});

/** One of its small pictures: a screenshot of the game, else a part of its own artwork; empty while Steam is asked, so nothing is swapped. */
function Bit({ shots, n, id }: { shots: string[] | null; n: number; id: number }) {
	const [gone, setGone] = useState('');
	const u = shots?.[n];
	const real = !!u && gone !== u;
	return <i style={shots && !real ? crop(id, n, [260, 420, 180, 330, 520, 230, 300, 460][n]) : undefined}>{real && <Img key={u} src={u} onMissing={() => setGone(u)} />}</i>;
}

/** Does an Off / Steam / Non-Steam / All choice cover the page that is drawn? */
const forKind = (id: string, def: string): boolean => ['all', shownIsShortcut() ? 'nonsteam' : 'steam'].includes(String(rv(id, def)));
/** What Steam's own bar has when ours is switched off. */
/** One box with two ids, one for each kind of game: it stays where it is when the other kind is shown. */
export const SAME: Record<string, string> = breaks.kindflash ? {} : { cloudsync: 'cloud' };
const STEAM_STATS = ['cloud', 'lastplayed', 'playtime', 'achievements'];
const TABS = ['Store Page', 'Community Hub', 'Guides', 'DLC', 'Support', 'Workshop', 'Discussions'];

/** THE game page picture: one sample page with everything the page settings can change on it. */
/** `links`: the Links tab shows all of them, in the order they have in the hand. */
export function PageAside({ links: given }: { links?: Preset[] } = {}) {
	usePrefTick();
	usePlaybarTick();
	const id = useStar();
	const [won] = useUnlocks(id);
	const all = useShots(getOverride(id) ?? 0);
	const shots = useMemo(() => all && mixed(all, (u) => u), [all]);
	const page = useRef<HTMLDivElement | null>(null);
	useSlide(page);
	const logoSize = Number(rv('logoSizeOn', false) && forKind('logoWho', 'all') ? rv('logoAmount', 1.5) : 0);
	const cols = Math.max(1, Number(rv('lkCols', 3)) || 3);
	const links = (given ?? getPresetCache()).filter((p) => p.enabled_by_default).slice(0, given ? 60 : cols * 2);
	const own = shownIsShortcut();
	const tall = forKind('tall', 'nonsteam');
	const high = (Number(rv('hdrH', 100)) || 100) / 100;
	const sizes = useMemo(() => headerSizes(getLibraryDocument()), []);
	const scale = (logoSize || 1) * (rv('logoGrow', false) && tall ? high : 1);
	// a Steam game has Steam's own sections, whatever is chosen for non-Steam pages
	const widgets = !own || rv('nsWidgets', true);
	const has = (k: string): boolean => widgets && (!own || !!rv(k, true));
	const mode = rv<string>('newsContent', 'updates');
	const posts = POSTS.filter((p) => (own && mode === 'updates' ? p[1] === 'u' : own && mode === 'news' ? p[1] === 'o' : true)).slice(0, 2);
	const bar = playbarScopeOn();
	const stats = playbarStats().filter((x) => STAT_VALUE[x.id] && (bar || STEAM_STATS.includes(x.id)));
	const tidy = bar && forKind('tidy', 'off');
	const handled = forKind('linkHandling', 'all');
	const browser = (k: string) => handled && String(rv(k, '')).toLowerCase().includes('browser');
	const ach = has('achOn');
	const side = own ? rv<string>('achCol', 'right') : 'right';
	const about = widgets && forKind('aboutOpen', 'off');
	const ofLinks = forKind('lkShow', 'all');
	const AchCard = (
		<Card title="Achievements" k="ach" f="achOn achCol nsWidgets">
			<small className="gwv-sub">9 of 24 unlocked</small>
			<span className="gwv-bar">
				<i />
			</span>
			<span className="gwv-ach">
				<AchPic u={won} />
				<span>
					{won.name}
					<small>{won.pct} % of players</small>
				</span>
			</span>
		</Card>
	);
	return (
		<LitPane k="page" foot={<PageKind />} cap="A sample page with your own settings. Point at a setting to see where it shows.">
			<div className="gwv-page" ref={page}>
				<div className="gwv-hero" data-f="tall hdrH" style={{ height: 160 * (tall ? high : own ? sizes.plain / sizes.steam : 1) }}>
					{id ? <Img src={heroUrl(id, 'png')} fallback={heroUrl(id, 'jpg')} /> : null}
					{own && <small className="gwv-tag">NON-STEAM</small>}
					{id ? <img className="gwv-logo" data-f="logoGrow logoSizeOn logoAmount logoWho logoOurs" src={logoUrl(id)} alt="" draggable={false} style={{ scale: String(scale) }} /> : null}
				</div>
				<div className="gwv-play" data-f="playbarOn pbItems">
					<span className="gwv-pl">PLAY</span>
					{stats.map((x) => (
						<div key={SAME[x.id] ?? x.id} data-s={`pb${SAME[x.id] ?? x.id}`} data-f={`pb-${x.id}${x.id === 'playtime' ? ' ptTrack ptImp' : ''}`}>
							<small>{STAT_LABEL[x.id] ?? x.label}</small>
							{STAT_VALUE[x.id]}
						</div>
					))}
					<span className="gwv-ics" aria-hidden="true">
						{forKind('fold', 'all') && (
							<i data-f="fold">
								<Sym name="fold" size={10} />
							</i>
						)}
						<i data-f="aboutOpen" className={about ? 'on' : ''}>
							<Sym name="info" size={10} />
						</i>
						<i>
							<Sym name="heart" size={10} />
						</i>
						<i>
							<Sym name="cog" size={10} />
						</i>
					</span>
				</div>
				<Part on={about}>
					<div className="gwv-about" data-k="about" data-f="aboutOpen nativeInfo nsWidgets">
						<i>{id ? <Img src={coverOf(id)} fallback={coverOf(id).replace(/p\.png$/, 'p.jpg')} /> : null}</i>
						<span>
							{[96, 88, 62].map((w) => (
								<u key={w} style={{ width: `${w}%` }} />
							))}
						</span>
						<span>
							{[70, 84, 52].map((w) => (
								<u key={w} style={{ width: `${w}%` }} />
							))}
						</span>
						<span className="r">
							{['Single-Player', 'Achievements', 'Cloud Saves', 'Controller'].map((t) => (
								<small key={t}>{t}</small>
							))}
						</span>
					</div>
				</Part>
				<div className="gwv-tabs" data-f="tidy clkStore linkHandling">
					{(tidy ? [...TABS.slice(0, 3), 'Manage ▾'] : TABS).map((t) => (
						<span key={t} data-s={`tab${t}`}>
							{t}
							{!t.startsWith('Manage') && browser('clkStore') && <Mark />}
						</span>
					))}
				</div>
				<Part on={own && (!widgets || !!rv('showNotice', false))}>
					<div className="gwv-ntc" data-f="showNotice">
						<b>This is a non-Steam game</b>
						<span>Steam has no details to show for it.</span>
					</div>
				</Part>
				<div className="gwv-cols">
					<div>
						<Part on={has('nativeSummary')}>
							<Card title="Post-Game Summary" k="post" f="nativeSummary nsWidgets">
								<span className="gwv-shs">
									{[0, 1, 2].map((i) => (
										<Bit key={i} shots={shots} n={i} id={id} />
									))}
								</span>
							</Card>
						</Part>
						<Part on={has('newsOn')}>
							<Card title={own ? 'News' : 'Activity'} k="news" f="newsOn newsContent newsMax nsWidgets" chip={(own || !breaks.kindflash) && forKind('newsNew', 'all')}>
								{posts.map((post, i) => (
									<span key={post[0]} className="gwv-post" data-f="newsContent clkNews linkHandling">
										<Bit shots={shots} n={3 + i} id={id} />
										<span>
											<strong>
												{post[0]}
												{browser('clkNews') && <Mark />}
											</strong>
											<small>
												<em className={post[1]}>{POST_KIND[post[1]]}</em>
												{post[2]}
											</small>
										</span>
									</span>
								))}
							</Card>
						</Part>
						<Part on={ach && side === 'left'}>{AchCard}</Part>
						<Part on={has('community')}>
							<Card title="Community Content" k="comm" f="community nsWidgets">
								<span className="gwv-shs">
									{[5, 6, 7].map((i) => (
										<Bit key={i} shots={shots} n={i} id={id} />
									))}
								</span>
							</Card>
						</Part>
					</div>
					<div>
						<Part on={ofLinks}>
							<Card title="Links" k="links" f="lkShow addLinks">
								<span className={`gwv-lk c${cols}`} data-f="lkCols clkLink linkHandling" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
									{links.map((p) => (
										<span key={p.name} data-s={`lk${p.name}`} data-f={`lk:${encodeURIComponent(p.name)}`}>
											<span>
												{presetLabel(p.name).replace(/([a-z]{2})(?=[A-Z][a-zA-Z])/g, '$1\u200b')}
												{browser('clkLink') && <Mark />}
											</span>
										</span>
									))}
									{!links.length && <span>No links yet</span>}
								</span>
							</Card>
						</Part>
						<Part on={own && widgets && !!rv('emuWidget', false)}>
							<Card title="Steam emulator" k="ew" f="emuWidget nsWidgets">
								{['Your profile', 'Achievement list'].map((t) => (
									<span key={t} className="gwv-estp on">
										<svg viewBox="0 0 24 24" aria-hidden="true">
											<path d="m5 12.5 4.5 4.5L19 7.5" />
										</svg>
										<span>{t}</span>
									</span>
								))}
							</Card>
						</Part>
						<Part on={ach && side !== 'left'}>{AchCard}</Part>
					</div>
				</div>
			</div>
		</LitPane>
	);
}
