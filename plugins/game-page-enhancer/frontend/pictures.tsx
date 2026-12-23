import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Img } from './coverFan';
import { useExampleGame } from './exampleGame';
import { usePrefTick } from './prefBus';
import { playbarStats, usePlaybarTick } from './playbarSettings';
import { getPresetCache, presetLabel } from './presetStore';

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
	achAutoLists: 'This changes how unlocks are found, nothing on the page itself.',
	achDirs: 'This changes where unlocks are looked for, nothing on the page itself.',
	keySteam: 'The key is only used to read a game’s stats list; the page looks the same.',
	foldMem: 'Remembering folds shows when you come back to a game, not here.',
	clkStore: 'This changes what a click does, not how the page looks. The small mark on a button shows where it leads.',
	clkLink: 'This changes what a click does, not how the page looks. The small mark on a button shows where it leads.',
	clkNews: 'This changes what a click does, not how the page looks. The small mark on a post shows where it leads.',
};
const DEFAULT_NOTE = 'This setting changes something you cannot see in this picture.';

const reduced = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Where the frames of a setting belong, in window pixels: never past the picture's own edge, where they would be cut off. */
export function litBoxes(w: HTMLElement, id: string): DOMRect[] {
	const all = [...w.querySelectorAll<HTMLElement>(`[data-f~="${CSS.escape(id)}"]`)].filter((e) => e.getClientRects().length);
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
export function LitPane({ children, cap, k }: { children: ReactNode; cap: string; k: string }) {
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
			const row = (t as HTMLElement | null)?.closest?.('.gw-pvl [data-r]') as HTMLElement | null;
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
			<p className="gwv-cap">{miss ? (lit.startsWith('pb-') ? 'This one is switched off, so the play bar leaves it out.' : NOTE[lit] ?? DEFAULT_NOTE) : cap}</p>
		</div>
	);
}

export const heroUrl = (id: number, ext: string) => `https://steamloopback.host/customimages/${id}_hero.${ext}`;
export const logoUrl = (id: number) => `https://steamloopback.host/customimages/${id}_logo.png`;

const Mark = ({ browser }: { browser: boolean }) => (
	<s className="gwv-og" aria-hidden="true">
		{browser ? (
			<svg viewBox="0 0 24 24">
				<circle cx="12" cy="12" r="9" />
				<path d="M3 12h18M12 3c3 2.5 4 5.5 4 9s-1 6.5-4 9c-3-2.5-4-5.5-4-9s1-6.5 4-9z" />
			</svg>
		) : (
			<svg viewBox="0 0 24 24">
				<circle cx="12" cy="12" r="9" />
				<circle cx="15" cy="9.5" r="2.4" />
				<path d="m6 13 4 1.6" />
			</svg>
		)}
	</s>
);

const Card = ({ title, f, k, children, chip, shut, z }: { title: string; f?: string; k: string; children: ReactNode; chip?: boolean; shut?: boolean; z?: boolean }) => (
	<div className={`gwv-card${z ? ' z' : ''}`} data-z="" data-k={k} data-f={f}>
		<b data-f="fold foldAnim foldMem">
			{title}
			{chip && (
				<span className="gwv-new" data-f="newsChip">
					NEW
				</span>
			)}
			<svg viewBox="0 0 24 24" aria-hidden="true">
				<path d="m6 9 6 6 6-6" />
			</svg>
		</b>
		{!shut && <div>{children}</div>}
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
const STAT_LABEL: Record<string, string> = { lastplayed: 'Last played', playtime: 'Play time', achievements: 'Achievements', version: 'Version', size: 'Size on disk', players: 'Players online', cloud: 'Cloud', cloudsync: 'Cloud', dateadded: 'Added' };

/** A crop of the game's own art, used for the shots, posts and community pictures. */
const crop = (id: number | null, i: number, size = 260): CSSProperties => ({
	backgroundImage: id ? `url(${heroUrl(id, 'png')}), url(${heroUrl(id, 'jpg')})` : undefined,
	backgroundSize: `${size}% auto`,
	backgroundPosition: `${[8, 92, 50, 30, 70][i % 5]}% ${[30, 60, 90, 40, 75][i % 5]}%`,
});

/** The sample game page, drawn from the real values of the page settings. `hl` = the part this tab is about (the rest dims a little). */
export function PageBase({ hl = '' }: { hl?: '' | 'bar' | 'links' | 'news' | 'ach' | 'left' | 'emu' }) {
	usePrefTick();
	usePlaybarTick();
	const id = useExampleGame();
	const tall = rv('tall', true);
	const boost = rv('hdrH', 100);
	const grow = rv('logoGrow', false);
	const logoSize = Number(rv('logoSize', 0)) || 0;
	const h = tall ? 125 + Math.max(0, boost) * 0.5 : 125;
	const scale = (logoSize || 1) * (grow && tall ? 1 + Math.max(boost, 0) / 330 : 1);
	const cols = Math.max(1, Number(rv('lkCols', 3)) || 3);
	const links = getPresetCache()
		.filter((p) => p.enabled_by_default)
		.slice(0, cols * 2);
	const news = rv('newsOn', true);
	const max = Number(rv('newsMax', 15)) || 15;
	const mode = rv<string>('newsContent', 'updates');
	const posts = POSTS.filter((p) => (mode === 'updates' ? p[1] === 'u' : mode === 'news' ? p[1] !== 'p' : true)).slice(0, hl === 'news' ? (window.innerHeight < 900 ? 2 : 4) : 1);
	const ach = rv('achOn', true);
	const side = rv<string>('achCol', 'right');
	const wide = hl === 'ach' ? 3 : 1;
	const browser = (k: string) => String(rv(k, '')).toLowerCase().includes('browser');
	const marks = hl === 'links';
	const stats = playbarStats().filter((x) => STAT_VALUE[x.id]);
	const emuApply = rv('emuApply', false);
	const emuAuto = rv('emuAuto', false);
	const Step = ({ t, on, f, a, b }: { t: string; on: boolean; f: string; a: string; b: string }) => (
		<span className={`gwv-estp${on ? ' on' : ''}`} data-f={f}>
			{on && (
				<svg viewBox="0 0 24 24" aria-hidden="true">
					<path d="m5 12.5 4.5 4.5L19 7.5" />
				</svg>
			)}
			<span>{t}</span>
			{on ? <em>{b}</em> : <u>{a}</u>}
		</span>
	);
	const EmuCard =
		hl === 'emu' && rv('emuWidget', true) ? (
			<Card title="Emulator" k="ew" f="emuWidget" z>
				<Step t="Your profile" on={emuApply} f="emuApply" a="Apply" b="Applied" />
				{['Save path', 'Achievement list', 'Stats', 'Old unlocks'].map((x) => (
					<Step key={x} t={x} on={emuAuto} f="emuAuto" a="Set up" b="Done" />
				))}
			</Card>
		) : null;
	const AchCard = ach && hl !== 'emu' ? (
		<Card title="Achievements" k="ach" f="achOn achCol" z={hl === 'ach'}>
			<small className="gwv-sub">9 of 24 unlocked</small>
			<span className="gwv-bar">
				<i />
			</span>
			{[
				['First delivery', '78 % of players'],
				['Night shift', '12 % of players'],
				['No brakes', 'Locked'],
			]
				.slice(0, wide)
				.map(([n, s], i) => (
					<span key={n} className={`gwv-ach${i === 2 ? ' no' : ''}`}>
						<i />
						<span>
							{n}
							<small>{s}</small>
						</span>
					</span>
				))}
		</Card>
	) : null;
	return (
		<LitPane k="page" cap={hl === 'emu' && !rv('emuWidget', true) ? 'The emulator box is off now, so the page has none. Turn on “Show the emulator widget” to see it here.' : 'A sample page with your own settings. Point at a setting to see where it shows.'}>
			<div className="gwv-page">
				<div className={`gwv-hero${hl === 'bar' ? '' : ''}`} data-z="" data-f="tall hdrH" style={{ height: h }}>
					{id ? <Img src={heroUrl(id, 'png')} fallback={heroUrl(id, 'jpg')} /> : null}
					{id ? <img className="gwv-logo" data-f="logoGrow logoSize" src={logoUrl(id)} alt="" draggable={false} style={{ scale: String(scale) }} /> : null}
				</div>
				<div className={`gwv-play${hl === 'bar' ? ' z' : ''}`} data-z="" data-f="playbar">
					<span className="gwv-pl">PLAY</span>
					{stats.map((x) => (
						<div key={x.id} data-k={`pb${x.id}`} data-f={`pb-${x.id}${x.id === 'playtime' ? ' ptTrack ptImp' : ''}`}>
							<small>{STAT_LABEL[x.id] ?? x.label}</small>
							{STAT_VALUE[x.id]}
						</div>
					))}
					{hl === 'left' && (
						<span className="gwv-inf" data-f="nativeInfo">
							<svg viewBox="0 0 24 24" aria-hidden="true">
								<circle cx="12" cy="12" r="9" />
								<path d="M12 11v5M12 8h.01" />
							</svg>
						</span>
					)}
				</div>
				{hl === 'left' && (
					<div className="gwv-tabs z" data-f="tidy">
						{(rv('tidy', false) ? ['Store Page', 'Community Hub', 'Guides', 'Manage ▾'] : ['Guides', 'Store Page', 'DLC', 'Support', 'Community Hub', 'Workshop', 'Discussions']).map((t) => (
							<span key={t}>{t}</span>
						))}
					</div>
				)}
				{!rv('hideNotice', true) && (
					<div className="gwv-ntc" data-z="" data-f="hideNotice">
						<b>This is a non-Steam game</b>
						<span>Steam has no details to show for it.</span>
					</div>
				)}
				<div className="gwv-cols" style={{ gridTemplateColumns: cols >= 4 ? '1fr 56%' : cols === 3 ? '1fr 46%' : undefined }}>
					<div>
						{rv('nativeSummary', true) && (
							<Card title="Your last session" k="post" f="nativeSummary" z={hl === 'left'}>
								<span className="gwv-shs">
									{[0, 1, 2].map((i) => (
										<i key={i} style={crop(id, i)} />
									))}
								</span>
							</Card>
						)}
						{(rv('aboutOpen', false) || rv('nativeInfo', true)) && (
							<Card title="About" k="about" f="aboutOpen nativeInfo" shut={!rv('aboutOpen', false)} z={hl === 'left'}>
								<span className="gwv-ln" style={{ width: '95%' }} />
								<span className="gwv-ln" style={{ width: '70%' }} />
							</Card>
						)}
						{news && (
							<Card title="News & updates" k="news" f="newsOn newsContent newsMax" chip={rv<string>('newsChip', 'viewed') !== 'never'} z={hl === 'news' || hl === 'links'}>
								{posts.map((p, i) => (
									<span key={p[0]} className="gwv-post" data-f="newsContent newsMax clkNews">
										<i style={crop(id, i + 1, 300)} />
										<span>
											<strong>
												{p[0]}
												{marks && <Mark browser={browser('clkNews')} />}
											</strong>
											<small>
												<em className={p[1]}>{POST_KIND[p[1]]}</em>
												{p[2]}
											</small>
										</span>
									</span>
								))}
								{hl === 'news' && (
									<span className="gwv-lm" data-f="newsMax">
										<u>Load more</u>
										<span>
											{Array.from({ length: Math.max(1, Math.min(6, Math.round(max / 5))) }, (_, i) => (
												<i key={i} className={i ? '' : 'on'} />
											))}
										</span>
										up to {max}
									</span>
								)}
							</Card>
						)}
						{side === 'left' && AchCard}
						{rv('community', true) && hl !== 'news' && (
							<Card title="Community content" k="comm" f="community" z={hl === 'left'}>
								<span className="gwv-shs">
									{[3, 4, 2].map((i) => (
										<i key={i} style={crop(id, i)} />
									))}
								</span>
							</Card>
						)}
					</div>
					<div>
						<Card title="Links" k="links" f="lkShow" z={hl === 'links'}>
							<span className="gwv-lk" data-f="lkCols clkLink" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
								{links.map((p) => (
									<span key={p.name}>
										{presetLabel(p.name)}
										{marks && <Mark browser={browser('clkLink')} />}
									</span>
								))}
								{!links.length && <span>No links yet</span>}
							</span>
						</Card>
						{EmuCard}
						{side !== 'left' && AchCard}
					</div>
				</div>
			</div>
		</LitPane>
	);
}

export const PageAside = () => <PageBase />;
export const BarAside = () => <PageBase hl="bar" />;
export const LeftAside = () => <PageBase hl="left" />;
export const LinksAside = () => <PageBase hl="links" />;
export const NewsAside = () => <PageBase hl="news" />;
export const EmuAside = () => <PageBase hl="emu" />;
export const AchAside = () => <PageBase hl="ach" />;
