import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { coverOf, Img } from './coverFan';
import { breaks } from './diag/breaks';
import { FEED_DEFAULT, getFeed, getFoldStyle, getFriendStores } from './prefs';
import { getLibraryDocument } from './dom';
import { mixed, useStar } from './exampleGame';
import { getOverride } from './matchStore';
import { useShots } from './shots';
import { AchPic, useUnlocks } from './exampleUnlocks';
import { useSlide } from './motion';
import { usePrefTick } from './prefBus';
import { LinkIcon } from './linkIcon';
import { headerHeight, headerSizes } from './pageFlags';
import { PageKind, playbarScopeOn, playbarStats, shownIsShortcut, usePlaybarTick } from './playbarSettings';
import { getPresetCache, presetLabel, type Preset } from './presetStore';
import { Sym } from './symbols';
import { DURATION, EASE } from './widgetCollapse';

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
	gogDirect: 'Off: games installed with GOG Galaxy start through it.',
	stOvl: 'Steam’s own switch of each game is set. One you changed in its Properties stays.',
	'stOvl-epic': 'Two overlays in one game crash it, so games the Epic launcher starts never get Steam’s.',
	'stOvl-gog': 'Two overlays in one game crash it, so games GOG Galaxy starts never get Steam’s.',
	'stOvl-xbox': 'Shown over the game; nothing in the game is changed.',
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

/** What only non-Steam pages have from us: with a Steam game in the picture it lights nothing, for those boxes are Steam's own there. */
const NS_ONLY = new Set('nsWidgets newsOn newsContent ownUnlocks statusBox friendsBox friendsFrom achOn achCol community nativeInfo nativeSummary featBox workshopBox dlcBox cardsBox reviewBox emuWidget showNotice ptTrack ptImp'.split(' '));
const notHere = (w: HTMLElement | null, id: string): boolean => !breaks.kindlit && NS_ONLY.has(id) && !shownIsShortcut() && !!w?.closest('[data-pv=page]');

const reduced = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Where the frames of a setting belong, in window pixels: never past the picture's own edge, where they would be cut off. */
export function litBoxes(w: HTMLElement, id: string): DOMRect[] {
	if (notHere(w, id)) return [];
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
export function LitPane({ children, cap, k, foot }: { children: ReactNode; cap?: string; k: string; foot?: ReactNode }) {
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
		while (p.children.length < boxes.length) {
			const i = p.ownerDocument.createElement('i');
			i.className = 'gwv-foc';
			p.appendChild(i);
		}
		// All is measured by now, and a frame moves by animation only. Written as inline styles each frame made Steam restyle its whole window, some of them twice:
		// up to 0.7 s for one row (2026-12-29).
		[...p.children].forEach((c, i) => {
			const f = c as HTMLElement;
			const a = boxes[i];
			const fresh = !('on' in f.dataset);
			if (!a) {
				if (!fresh) delete f.dataset.on;
				return;
			}
			const to = { translate: `${a.left - q.left - w.clientLeft}px ${a.top - q.top - w.clientTop}px`, width: `${a.width}px`, height: `${a.height}px` };
			const key = Object.values(to).join();
			if (f.dataset.on === key) return;
			// without a first keyframe it goes on from where it is seen, also in the middle of a move
			f.animate(to, { duration: fresh || reduced() ? 0 : 220, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'both' });
			f.dataset.on = key;
			if (breaks.slowframe)
				for (const on of [false, true]) {
					f.classList.toggle('on', on);
					f.style.transition = on ? '' : 'none';
					Object.assign(f.style, to);
					void f.offsetWidth;
				}
		});
	};
	const placeNow = useRef(place);
	placeNow.current = place;
	// a page that has just opened still glides in: a frame set meanwhile is set again where things came to rest
	useEffect(() => {
		const timers = [300, 600, 1000].map((ms) => window.setTimeout(() => placeNow.current(), ms));
		return () => timers.forEach((t) => window.clearTimeout(t));
	}, []);
	useLayoutEffect(place); // after every draw: the picture may have just changed under the frame
	useEffect(() => {
		const w = wrap.current;
		if (!w || typeof ResizeObserver === 'undefined') return undefined;
		const ro = new ResizeObserver(() => place());
		ro.observe(w);
		// a piece that grows or folds takes its frame along to where it ends
		const end = (e: Event): void => void (!(e.target as HTMLElement).classList?.contains('gwv-foc') && place());
		w.addEventListener('transitionend', end);
		return () => {
			ro.disconnect();
			w.removeEventListener('transitionend', end);
		};
	}); // eslint-disable-line react-hooks/exhaustive-deps

	void tick;
	/** Why the lit setting shows nowhere: in the line under the picture, or over its lower edge when it has no such line. */
	const note = miss ? (notHere(wrap.current, lit) ? 'Only on the pages of non-Steam games.' : lit.startsWith('pb-') || wrap.current?.querySelector(`.gwv-part.off [data-f~="${CSS.escape(lit)}"]`) ? 'Switched off, so the page leaves it out.' : lit.startsWith('lk:') ? 'Hidden until you switch it on for a game.' : NOTE[lit] ?? DEFAULT_NOTE) : '';
	return (
		<div className="gw-sf gwv" data-pv={k}>
			<div className="gwv-in" ref={wrap}>
				{children}
				<span className="gwv-focs" ref={(e) => void (pool.current = e)} aria-hidden="true" />
				{!cap && note && <span className="gwv-miss">{note}</span>}
			</div>
			{foot}
			{cap && <p className="gwv-cap">{note || cap}</p>}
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

/** One of each kind: a check box adds or takes its own. */
const POSTS: [string, 'updates' | 'news' | 'press', string][] = [
	['Update 1.0.3', 'updates', 'Yesterday'],
	['Winter event', 'news', 'Dec 12'],
	['Review round-up', 'press', 'Dec 10'],
];
const POST_KIND = { updates: 'Patch notes', news: 'Official post', press: 'Press' };
const POST_CLS = { updates: 'u', news: 'o', press: 'p' };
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

const HERO = { most: 260, least: 96, low: 0.32 };
const COL_GAP = 8; // .gwv-cols > div
/**
 * Everything that can be switched on fits on the small page, and the header keeps its height whatever is on: the room it may use is what is left once every
 * piece has its place, also the ones that are off now. The slider's whole way is laid over that room, so each step shows; it is no true scale.
 * The achievements are counted at the right, where they usually stand; at the left with everything on, the columns are drawn smaller instead.
 * In a low window the header has its least, and the columns are drawn a little smaller. Sizes are read off the content, not off the place, so the answer is
 * right while pieces still fold open or shut.
 */
/** The answer for each page, with what it was found for: a page is drawn again far more often than its content changes. */
const fitted = new WeakMap<HTMLElement, { key: string; z: number }>();
const stands = new WeakMap<HTMLElement, string>();
export function fitPage(page: HTMLElement): void {
	// drawn again and nothing in it has another size: it stands as it should
	const now = (): string => [page.clientWidth, page.clientHeight, page.querySelector<HTMLElement>('.gwv-hero')?.dataset.step, page.querySelector<HTMLElement>('.gwv-cols')?.style.transform, ...[...page.querySelectorAll('.gwv-part, .gwv-part > *, .gwv-cols > div > *, :scope > *')].map((e) => `${e.classList.contains('off')}${e.scrollHeight}`), page.querySelector<HTMLElement>('.gwv-hero')?.style.height].join();
	if (!breaks.pagefull && stands.get(page) === now()) return;
	fitNow(page);
	stands.set(page, now());
}
function fitNow(page: HTMLElement): void {
	const hero = page.querySelector<HTMLElement>('.gwv-hero');
	const cols = page.querySelector<HTMLElement>('.gwv-cols');
	if (!hero || !cols) return;
	/** What is off inside a box (a kind of post in Activity) needs its room as well. */
	const inner = (e: Element): number => [...e.querySelectorAll('.gwv-part.off')].reduce((n, x) => n + (x.firstElementChild?.scrollHeight ?? 0), 0);
	const need = (e: Element, all: boolean): number => (all && e.querySelector('.gwv-part.off') ? inner(e) : 0) + (e.classList.contains('gwv-part') ? (!all && e.classList.contains('off') ? 0 : (e.firstElementChild?.scrollHeight ?? 0)) : (e as HTMLElement).offsetHeight);
	const above = (all: boolean): number => [...page.children].filter((e) => e !== hero && e !== cols).reduce((n, e) => n + need(e, all), 0);
	const inCols = (all: boolean): number => 8 + Math.max(...[...cols.children].map((c, i) => [...c.children].filter((e) => !(all && !i && e.querySelector('[data-k=ach]'))).reduce((n, e) => n + (need(e, all) ? need(e, all) + COL_GAP : 0), 0)));
	// a transform and not `zoom`: Steam's browser reports places inside a zoomed box wrongly, and the frames around the lit pieces are put by them
	const draw = (z: number): void => {
		cols.style.width = z < 1 ? `${100 / z}%` : '';
		cols.style.boxSizing = z < 1 ? 'border-box' : '';
		cols.style.transform = z < 1 ? `scale(${z})` : '';
	};
	draw(1);
	const most = Math.min(HERO.most, Math.max(HERO.least, page.clientHeight - above(true) - inCols(true)));
	const high = breaks.pagefull ? 400 : Math.round(most * (HERO.low + (1 - HERO.low) * Number(hero.dataset.step)));
	hero.style.height = `${high}px`;
	const room = page.clientHeight - above(false) - high;
	const full = inCols(false);
	if (breaks.pagefull || full <= room) return;
	const key = [cols.clientWidth, room, ...[...cols.children].flatMap((c) => [...c.children].map((e) => need(e, false)))].join();
	const known = fitted.get(page);
	if (known?.key === key) return draw(known.z);
	// wider before it is drawn smaller, so its pictures grow: the largest of ten sizes that fits, found by halving (each try is a layout)
	let [fits, not] = [10, 0];
	while (fits - not > 1) {
		const i = (fits + not) >> 1;
		draw(1 - 0.03 * i);
		if (inCols(false) * (1 - 0.03 * i) > room) not = i;
		else fits = i;
	}
	draw(1 - 0.03 * fits);
	fitted.set(page, { key, z: 1 - 0.03 * fits });
}
function useFit(ref: { current: HTMLElement | null }): void {
	useLayoutEffect(() => void (ref.current && fitPage(ref.current)));
	useEffect(() => {
		const e = ref.current;
		const RO = (e?.ownerDocument.defaultView as any)?.ResizeObserver;
		if (!e || !RO) return undefined;
		const ro = new RO(() => fitPage(e));
		ro.observe(e);
		return () => ro.disconnect();
	}, [ref]);
}

/** Picking how widgets fold shows it: the largest widget of the picture folds and opens again that way, at the page's own speed. The chosen one plays again when pressed. */
function useFoldShow(page: { current: HTMLElement | null }): void {
	useEffect(() => {
		const doc = page.current?.ownerDocument;
		if (!doc) return undefined;
		let stop: (() => void) | undefined;
		const play = (): void => {
			stop?.();
			const p = page.current;
			if (!p || breaks.foldshow || !forKind('fold', 'all')) return;
			const all = [...p.querySelectorAll<HTMLElement>('.gwv-sec')].filter((e) => !e.closest('.gwv-part.off'));
			const sec = all.sort((a, b) => b.offsetHeight - a.offsetHeight)[0];
			const box = sec?.querySelector<HTMLElement>('.gwv-box');
			if (!box) return;
			const fx = reduced() ? 'instant' : getFoldStyle();
			const pad = getComputedStyle(box);
			const open: Keyframe = { height: `${box.offsetHeight}px`, paddingTop: pad.paddingTop, paddingBottom: pad.paddingBottom, ...(fx === 'fade' ? { opacity: 1 } : {}) };
			const shut: Keyframe = { height: '0px', paddingTop: '0px', paddingBottom: '0px', ...(fx === 'fade' ? { opacity: 0 } : {}) };
			const move = fx === 'instant' ? 0 : DURATION;
			const [t0, rest] = [150, 500];
			const total = t0 + move + rest + move;
			const at = (ms: number): number => ms / total;
			const frames = (a: Keyframe, b: Keyframe): Keyframe[] => [
				{ ...a, offset: 0 },
				{ ...a, offset: at(t0), easing: EASE },
				{ ...b, offset: at(t0 + move) },
				{ ...b, offset: at(t0 + move + rest), easing: EASE },
				{ ...a, offset: 1 },
			];
			const was = box.style.cssText;
			box.style.overflow = 'hidden';
			box.style.boxSizing = 'border-box';
			const arrow = sec.querySelector('b > svg');
			const anims = [box.animate(frames(open, shut), { duration: total }), arrow?.animate(frames({ rotate: '0deg' }, { rotate: '-180deg' }), { duration: total })];
			// the frames around the titles would stay behind while the titles move
			p.dataset.folds = fx;
			const end = (): void => {
				anims.forEach((a) => a?.cancel());
				box.style.cssText = was;
				delete p.dataset.folds;
				stop = undefined;
			};
			stop = end;
			anims[0]!.onfinish = end;
		};
		const on = (e: Event): void => {
			const k = (e as KeyboardEvent).key;
			if (k && !k.startsWith('Arrow')) return;
			if ((e.target as HTMLElement | null)?.closest?.('[data-r=foldAnim] [role=radio]')) doc.defaultView!.setTimeout(play); // the choice is written first
		};
		doc.addEventListener('click', on);
		doc.addEventListener('keydown', on);
		return () => {
			doc.removeEventListener('click', on);
			doc.removeEventListener('keydown', on);
			stop?.();
		};
	}, [page]);
}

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
	useFit(page);
	useFoldShow(page);
	const logoSize = Number(rv('logoSizeOn', false) && forKind('logoWho', 'all') ? rv('logoAmount', 1.5) : 0);
	const cols = Math.max(1, Number(rv('lkCols', 3)) || 3);
	const links = (given ?? getPresetCache()).filter((p) => p.enabled_by_default).slice(0, given ? 60 : cols * 2);
	const own = shownIsShortcut();
	const tall = forKind('tall', 'nonsteam');
	const high = (Number(rv('hdrH', 100)) || 100) / 100;
	const sizes = useMemo(() => headerSizes(getLibraryDocument()), []);
	/** Where the header stands on the slider's way, 0 (50 %) to 1 (200 %). */
	const room = getLibraryDocument().defaultView!.innerHeight;
	const share = (h: number): number => headerHeight(sizes.steam, h, room) / sizes.steam;
	const step = ((tall ? share(high) : own ? sizes.plain / sizes.steam : 1) - share(0.5)) / (share(2) - share(0.5));
	const scale = (logoSize || 1) * (rv('logoGrow', false) && tall ? high : 1);
	// a Steam game has Steam's own sections, whatever is chosen for non-Steam pages
	const widgets = !own || rv('nsWidgets', true);
	const has = (k: string): boolean => widgets && (!own || !!rv(k, true));
	const feed = own ? getFeed() : FEED_DEFAULT;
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
		<LitPane k="page">
			<div className="gwv-page" ref={page}>
				<div className="gwv-hero" data-f="tall hdrH" data-step={Math.min(1, Math.max(0, step)).toFixed(3)}>
					{id ? <Img src={heroUrl(id, 'png')} fallback={heroUrl(id, 'jpg')} /> : null}
					{own && <small className="gwv-tag">NON-STEAM</small>}
					<PageKind />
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
				<div className="gwv-cols">
					<div>
						<Part on={own && (!widgets || !!rv('showNotice', false))}>
							<div className="gwv-ntc" data-f="showNotice">
								<b>This is a non-Steam game</b>
								<span>Steam has no details to show for it.</span>
							</div>
						</Part>
						<Part on={has('newsOn') && (!own || !!rv('featBox', true))}>
							<div className="gwv-feat" data-k="feat" data-f="featBox">
								<b data-f="fold foldAnim foldMem">
									FEATURED
									{forKind('fold', 'all') && (
										<svg viewBox="0 0 24 24" aria-hidden="true">
											<path d="m6 9 6 6 6-6" />
										</svg>
									)}
								</b>
								<span className="gwv-post">
									<Bit shots={shots} n={4} id={id} />
									<span>
										<strong>Winter event</strong>
										<small>
											<em className="o">Official post</em>
											Dec 12
										</small>
									</span>
								</span>
							</div>
						</Part>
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
							<Card title="Activity" k="news" f="newsOn newsContent statusBox nsWidgets" chip={(own || !breaks.kindflash) && forKind('newsNew', 'all')}>
								{(!own || !!rv('statusBox', true)) && <span className="gwv-say" data-f="statusBox">Say something about this game to your friends…</span>}
								<Part on={feed.includes('friends')}>
									<span className="gwv-ach" data-f="newsContent">
										<AchPic u={won} />
										<span>
											A friend achieved
											<small>{won.name}</small>
										</span>
									</span>
								</Part>
								{own && (
									<Part on={!!rv('ownUnlocks', true)}>
										<span className="gwv-ach" data-f="ownUnlocks">
											<AchPic u={won} />
											<span>
												You achieved
												<small>{won.name}</small>
											</span>
										</span>
									</Part>
								)}
								{POSTS.map((post, i) => (
									<Part key={post[0]} on={feed.includes(post[1])}>
									<span className="gwv-post" data-f="newsContent clkNews linkHandling">
										<Bit shots={shots} n={3 + i} id={id} />
										<span>
											<strong>
												{post[0]}
												{browser('clkNews') && <Mark />}
											</strong>
											<small>
												<em className={POST_CLS[post[1]]}>{POST_KIND[post[1]]}</em>
												{post[2]}
											</small>
										</span>
									</span>
									</Part>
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
												{rv('lkIcons', false) ? <LinkIcon link={p} /> : null}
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
								{['Your profile', 'Achievements'].map((t) => (
									<span key={t} className="gwv-estp on">
										<svg viewBox="0 0 24 24" aria-hidden="true">
											<path d="m5 12.5 4.5 4.5L19 7.5" />
										</svg>
										<span>{t}</span>
									</span>
								))}
							</Card>
						</Part>
						<Part on={has('friendsBox')}>
							<Card title="Friends Who Play" k="friends" f="friendsBox friendsFrom nsWidgets">
								<small className="gwv-sub">5 friends have played</small>
								<span className="gwv-frs">
									{[0, 1, 2, 3, 4].map((i) => {
										const from = own ? (['xbox', 'epic', 'gog'] as const)[i - 2] : undefined;
										return (
											<span key={i} className="gwv-mate" data-s={from && getFriendStores().includes(from) ? from : undefined}>
												<Bit shots={shots} n={i} id={id} />
											</span>
										);
									})}
								</span>
							</Card>
						</Part>
						<Part on={ach && side !== 'left'}>{AchCard}</Part>
						<Part on={own && widgets && !!rv('cardsBox', false)}>
							<Card title="Trading Cards" k="cards" f="cardsBox nsWidgets">
								<span className="gwv-frs tall">
									{[4, 5, 6, 7].map((i) => (
										<Bit key={i} shots={shots} n={i} id={id} />
									))}
								</span>
							</Card>
						</Part>
						<Part on={own && widgets && !!rv('dlcBox', true)}>
							<Card title="DLC" k="dlc" f="dlcBox nsWidgets">
								<span className="gwv-frs tall">
									{[1, 3].map((i) => (
										<Bit key={i} shots={shots} n={i} id={id} />
									))}
								</span>
							</Card>
						</Part>
						<Part on={own && widgets && !!rv('workshopBox', true)}>
							<Card title="Workshop" k="workshop" f="workshopBox nsWidgets">
								<span className="gwv-post">
									<Bit shots={shots} n={2} id={id} />
									<span>
										<strong>Better maps</strong>
										<small>Popular item</small>
									</span>
								</span>
							</Card>
						</Part>
						<Part on={own && widgets && !!rv('reviewBox', false)}>
							<Card title="My Review" k="review" f="reviewBox nsWidgets">
								<small className="gwv-sub">You’ve played for 6.5 hours</small>
							</Card>
						</Part>
					</div>
				</div>
			</div>
		</LitPane>
	);
}
