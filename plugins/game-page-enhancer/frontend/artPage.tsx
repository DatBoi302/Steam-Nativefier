/**
 * Settings -> Artwork: the Overlays group, the two pages behind it (Style Per Store, Games) and the one picture that shows it all.
 * Engine: overlays.ts (marks) and autoArt.ts (getting artwork). The other rows of the page are plain ones in settingsSchema.tsx.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { resolveStoreUrls } from './artwork';
import { ANY } from './consoleMarks';
import { coverOf, Img } from './coverFan';
import { gamesWithPictures, storeGames, useExampleGame } from './exampleGame';
import { getOverride } from './matchStore';
import { draw, lookKey, LOOKS, type Slot, SLOT_KEYS, STORES } from './overlayArt';
import { Chip, choiceName, lookName, openFolder, openOverlayPicker, setGames, Shot, useOverlays } from './overlayPicker';
import { hasMark, loadOwn, markOf, overlays, type Overlays, ownStore, setOverlays, storeFor } from './overlays';
import { LitPane, logoUrl, rv } from './pictures';
import { usePrefTick } from './prefBus';
import { type Line, openSub, SubHead, useOpen, useSub } from './settingsGroup';
import { InfoDot, ResetBtn, Seg, Sw, useNav, useUi } from './settingsKit';
import { resetRow, rowChanged, type Bind, type Row } from './settingsModel';
import { getLook, looksApps, looksCount } from './stylizer';
import { Sym } from './symbols';

const AUTO = ['gog', 'epic', 'itch', 'xbox', ANY];
const SHORTCUT = 1073741824;
const HEAD: Record<Slot, string> = { cover: 'Covers', wide: 'Wide', hero: 'Headers', icon: 'Icons' };
type Game = { appid: number; name: string; sort?: string };
type Sample = Game & { k: string };

/** One game for each store: the user's own; a store without one borrows another game. */
function readSamples(): Sample[] {
	const any = gamesWithPictures();
	return AUTO.flatMap((k, i) => {
		const own = k === ANY ? any.find((g) => lookKey(ownStore(g.appid)) === ANY) : storeGames(k, 1)[0];
		const g = own ?? any[i * 7] ?? any[i];
		return g ? [{ ...g, k: own && k === ANY ? ownStore(g.appid) : k }] : [];
	});
}

// ---- the settings ------------------------------------------------------------------------------------------------------------

const on = (): boolean => overlays().on;
const of = <T,>(get: (c: Overlays) => T, set: (v: T) => Partial<Overlays>, def: T): Bind<T> => ({ get: () => get(overlays()), set: (v) => setOverlays(set(v)), def });

export const ovlOn: Row = { id: 'ovlOn', t: 'sw', label: 'Show overlays', keywords: 'store mark badge banner logo', bind: of((c) => c.on, (v) => ({ on: v }), false) };
type SegRow = Extract<Row, { t: 'seg' }>;
const look: SegRow = { id: 'ovlLook', t: 'seg', label: 'Overlay style', keywords: 'corner ribbon bar tag banner', opts: LOOKS.map(([v, l]) => ({ v, l })), bind: of<any>((c) => c.look, (v) => ({ look: v }), 'corner') };
const size: SegRow = { id: 'ovlSize', t: 'seg', label: 'Overlay size', keywords: 'small medium large', opts: [{ v: 's', l: 'S' }, { v: 'm', l: 'M' }, { v: 'l', l: 'L' }], bind: of<any>((c) => c.size, (v) => ({ size: v }), 'm') };
const side: SegRow = { id: 'ovlSide', t: 'seg', label: 'Overlay side', keywords: 'left right', opts: [{ v: 'left', l: 'Left' }, { v: 'right', l: 'Right' }], bind: of<any>((c) => c.side, (v) => ({ side: v }), 'left') };
const slot = (s: Slot): Row & { t: 'sw' } => ({ id: `ovl-${s}`, t: 'sw', label: HEAD[s], keywords: 'overlay', enabled: on, bind: of((c) => c.slots[s], (v) => ({ slots: { ...overlays().slots, [s]: v } }), true) });

/** Four pictures instead of four words. */
function Looks() {
	const c = useOverlays();
	const ui = useUi();
	const { flash } = useNav();
	const [id] = useState(() => readSamples()[0]?.appid ?? 0);
	return (
		<div className={`gwo-looks ${flash === look.id ? 'gs-flash' : ''}`} data-r={look.id} role="group" aria-label="Style">
			{LOOKS.map(([l, n]) => (
				<button type="button" key={l} className={c.look === l ? 'on' : ''} aria-pressed={c.look === l} onClick={() => (setOverlays({ look: l }), ui.saved())}>
					<Shot appid={id} slot="wide" mark={draw('gog', l, 'wide', c.size, c.side)} />
					{n}
				</button>
			))}
		</div>
	);
}

/** Two short choices share one line. */
function SizeSide() {
	useOverlays();
	const ui = useUi();
	const { flash } = useNav();
	return (
		<div className="gwo-two">
			{([[size, 'Size'], [side, 'Side', 'Page headers stay left.']] as [SegRow, string, string?][]).map(([r, name, tip]) => (
				<div key={r.id} data-r={r.id} className={flash === r.id ? 'gs-flash' : ''}>
					<span className="t">{name}</span>
					<InfoDot tip={tip} />
					<i className="gs-sp" />
					<ResetBtn on={rowChanged(r)} onClick={() => (resetRow(r), ui.saved())} />
					<Seg label={name} opts={r.opts} value={r.bind.get('ns')} onChange={(v) => (r.bind.set(v, 'ns'), ui.saved())} />
				</div>
			))}
		</div>
	);
}

/** What a line that leads to a page of its own says at the right. */
const Into = ({ children }: { children: ReactNode }) => (
	<span className="gwo-into">
		{children}
		<Sym name="right" size={14} />
	</span>
);
const PicksNow = () => {
	const n = Object.keys(useOverlays().pick).length;
	return <Into>{n ? `${n} changed` : 'Same for all'}</Into>;
};
const MarkedNow = () => {
	const c = useOverlays();
	const n = useMemo(() => readGames().filter((g) => hasMark(g.appid, c)).length, [c]);
	return <Into>{n} marked</Into>;
};

export const overlayLines: Line[] = [
	{ r: look, draw: Looks, off: () => !on() },
	{ r: size, also: [side], draw: SizeSide, off: () => !on() },
	{ r: { id: 'ovlSlots', t: 'info', label: 'Show overlays on' }, draw: () => null, chips: SLOT_KEYS.map(slot) },
	{ r: { id: 'ovlAuto', t: 'sw', label: 'Mark store games automatically', keywords: 'gog epic itch xbox console overlay', enabled: on, bind: of((c) => c.auto, (v) => ({ auto: v }), true) } },
	// stored the other way round: "not on Stylizer covers"
	{ r: { id: 'ovlSty', t: 'sw', label: 'Show on Stylizer covers', keywords: 'vhs overlay', enabled: on, bind: of((c) => !c.sty, (v) => ({ sty: !v }), false) }, show: () => looksCount() > 0 },
	{ r: { id: 'ovlStores', t: 'custom', label: 'Style per store', keywords: 'overlay own look gog epic itch xbox console', enabled: on, render: PicksNow }, into: 'stores' },
	{ r: { id: 'ovlGames', t: 'custom', label: 'Games', keywords: 'overlay which games exclude include hidden', enabled: on, render: MarkedNow }, into: 'games' },
	{ r: { id: 'ovlOwn', t: 'btns', label: 'Custom overlays', keywords: 'png folder own', enabled: on, acts: [{ label: 'Open Folder', icon: 'folder', run: openFolder }] } },
];
/** For Run diagnostics: every overlay setting that has a value. */
export const overlayRows = (): Row[] => [ovlOn, ...overlayLines.flatMap((l) => [l.r, ...(l.also ?? []), ...(l.chips ?? [])])].filter((r) => 'bind' in r);

// ---- Style Per Store ---------------------------------------------------------------------------------------------------------

export function StorePage() {
	const c = useOverlays();
	const [samples] = useState(readSamples);
	const id = (k: string): number => samples.find((s) => lookKey(s.k) === k)?.appid ?? 0;
	return (
		<>
			<SubHead title="Style Per Store" back="Artwork" />
			<div className="gw-sf ovt-tbl">
				<div className="h" />
				{SLOT_KEYS.map((s) => (
					<div className={`h ${c.slots[s] ? '' : 'off'}`} key={s}>
						{HEAD[s]}
					</div>
				))}
				{AUTO.map((k) => [
					<div className="n" key={k}>
						<Chip k={k} size={26} />
						{STORES[k].name}
					</div>,
					...SLOT_KEYS.map((s) => (
						<button type="button" key={k + s} className={`ovt-cell ${s} ${c.slots[s] ? '' : 'off'}`} disabled={!c.slots[s]} aria-haspopup="dialog" aria-label={`${STORES[k].name}, ${HEAD[s]}`} onClick={(e) => openOverlayPicker(e.currentTarget, { store: k, slot: s, sample: id(k) })}>
							<Shot appid={id(k)} slot={s} mark={c.slots[s] ? markOf(k, s, c.pick[`${k}:${s}`] ?? '') : null} />
							<em className={c.pick[`${k}:${s}`] ? 'own' : ''}>{choiceName(c.pick[`${k}:${s}`], choiceName(c.look, ''))}</em>
						</button>
					)),
				])}
			</div>
		</>
	);
}

// ---- Games -------------------------------------------------------------------------------------------------------------------

const ROW = 48;
type Show = 'all' | 'on' | 'off' | 'hand';
const SORT = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
function readGames(): Game[] {
	const out: Game[] = [];
	for (const a of (globalThis as any).appStore?.allApps ?? []) if ([1, 8, SHORTCUT].includes(a.app_type)) out.push({ appid: a.appid >>> 0, name: String(a.display_name ?? a.appid), sort: String(a.sort_as || a.display_name || '') });
	return out.sort((a, b) => SORT.compare(a.sort!, b.sort!));
}
/** What a game is, whatever its mark says. */
const isFrom = (g: Game): string => (g.appid < 0x80000000 ? 'Steam' : ownStore(g.appid) ? STORES[ownStore(g.appid)].name : 'Standalone');

/** Every game of the library: has it a mark, which one, on or off. Only the rows in view are drawn. */
export function GamesPage() {
	const c = useOverlays();
	const { game: sel } = useSub();
	const pick = (id: number): void => openSub('games', id);
	const games = useMemo(readGames, []);
	const groups = useMemo(() => {
		const rule = (g: Game) => c.games[String(g.appid)];
		return { all: games, on: games.filter((g) => hasMark(g.appid, c)), off: games.filter((g) => rule(g)?.s === 'none'), hand: games.filter((g) => rule(g) && rule(g)!.s !== 'none') };
	}, [games, c]);
	const [q, setQ] = useState('');
	const [show, setShow] = useState<Show>(groups.on.length ? 'on' : 'all');
	const [top, setTop] = useState(0);
	const [high, setHigh] = useState(600);
	const box = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const el = box.current!;
		const ro = new (el.ownerDocument.defaultView as any).ResizeObserver(() => setHigh(el.clientHeight));
		ro.observe(el);
		return () => ro.disconnect();
	}, []);
	// a game that is switched off stays in the list it was switched in, until another list is opened
	const [held, setHeld] = useState<Game[]>(groups[show]);
	const go = (s: Show): void => {
		setShow(s);
		setHeld(groups[s]);
		if (box.current) box.current.scrollTop = 0;
	};
	const list = useMemo(() => held.filter((g) => !q || g.name.toLowerCase().includes(q.trim().toLowerCase())), [held, q]);
	const from = Math.max(0, Math.floor(top / ROW) - 4);
	const turn = (g: Game, to: boolean, at: HTMLElement): void => {
		pick(g.appid);
		const l = c.games[String(g.appid)]?.l;
		if (!to) return setGames([g.appid], { s: 'none', l });
		if (c.auto && ownStore(g.appid)) return setGames([g.appid], { l });
		if (g.appid < 0x80000000) return setGames([g.appid], { s: 'steam', l });
		openOverlayPicker(at, { games: [g.appid] }); // which store is the user's to say
	};
	return (
		<>
			<SubHead title="Games" back="Artwork" />
			<div className="ovt-bar">
				<Seg view label="Which games" value={show} onChange={(v) => go(v as Show)} opts={([['on', 'Marked'], ['off', 'Hidden'], ['hand', 'Custom'], ['all', 'All']] as [Show, string][]).map(([v, l]) => ({ v, l: `${l} ${groups[v].length}` }))} />
				<input className="gs-inp" placeholder="Search" aria-label="Search games" value={q} onChange={(e) => (setQ(e.target.value), box.current && (box.current.scrollTop = 0))} />
			</div>
			<div className="ovt-list gw-sf" ref={box} onScroll={(e) => setTop(e.currentTarget.scrollTop)}>
				<div style={{ height: list.length * ROW }}>
					{list.slice(from, from + Math.ceil(high / ROW) + 9).map((g, n) => {
						const marked = hasMark(g.appid, c);
						const k = storeFor(g.appid, c);
						return (
							<div key={g.appid} data-app={g.appid} className={`ovt-g ${sel === g.appid ? 'on' : ''} ${marked ? '' : 'none'}`} style={{ transform: `translateY(${(from + n) * ROW}px)` }} onClick={() => pick(g.appid)}>
								<Shot appid={g.appid} slot="icon" />
								<div>
									<b>{g.name}</b>
									<span>{isFrom(g)}</span>
								</div>
								<button type="button" className="ovt-p" aria-haspopup="dialog" aria-label={`Overlay of ${g.name}`} onClick={(e) => (pick(g.appid), openOverlayPicker(e.currentTarget, { games: [g.appid] }))}>
									{marked && k ? <Chip k={k} size={18} /> : null}
									{marked ? `${k ? STORES[k].name : 'Custom'}, ${lookName(g.appid).toLowerCase()}` : 'None'}
								</button>
								<span onClick={(e) => e.stopPropagation()}>
									<Sw on={marked} label={`Overlay on ${g.name}`} onChange={(v) => turn(g, v, box.current!.querySelector(`[data-app="${g.appid}"] .ovt-p`)!)} />
								</span>
							</div>
						);
					})}
				</div>
				{!list.length && <p className="ovt-empty">{q ? 'No game with that name.' : show === 'off' ? 'No game is hidden.' : show === 'hand' ? 'You have not picked one yet.' : 'No game is marked.'}</p>}
			</div>
		</>
	);
}

// ---- the picture -------------------------------------------------------------------------------------------------------------

const Src = ({ sgdb, f, none }: { sgdb: boolean; f: string; none?: boolean }) => (
	<em className={`gwv-src ${sgdb ? 'gdb' : ''}`} data-f={f}>
		{none ? 'None' : sgdb ? 'SteamGridDB' : 'Steam'}
	</em>
);
const cover = (id: number) => <Img src={coverOf(id)} fallback={coverOf(id).replace(/p\.png$/, 'p.jpg')} />;

/** One game's artwork with its source and overlay. The row under it is the stores' covers, what may be replaced, or the game picked in the list. */
export function ArtAside() {
	usePrefTick();
	const c = useOverlays();
	const { sub, game } = useSub();
	const open = useOpen();
	const example = useExampleGame() ?? 0;
	const id = (sub === 'games' && game) || example;
	const [samples] = useState(readSamples);
	const gdb = String(rv('artSgdb', 'steam')) === 'sgdb';
	const fill = rv('artFill', true);
	const [steam, setSteam] = useState('');
	useEffect(() => void loadOwn(false), []);
	useEffect(() => {
		let live = true;
		const real = gamesWithPictures().map((g) => getOverride(g.appid) ?? 0).find((x) => x > 0);
		if (real) void resolveStoreUrls(real).then((u) => live && setSteam(u.capsule?.[u.capsule.length - 1] ?? ''));
		return () => {
			live = false;
		};
	}, []);
	const own = useMemo(() => gamesWithPictures().slice(3).find((g) => !looksApps().includes(g.appid))?.appid ?? 0, []);
	const sty = useMemo(() => looksApps().find((a) => gamesWithPictures().some((g) => g.appid === a)) ?? 0, []);
	const mark = (k: string, s: Slot) => (c.on && c.slots[s] ? markOf(k, s, c.pick[`${lookKey(k)}:${s}`] ?? '') : null);
	// in the games list a picture wears what the game really has; elsewhere the example shows its store, or GOG
	const real = sub === 'games';
	const top = (s: Slot) => (real ? undefined : mark(ownStore(id) || 'gog', s));
	const styled = c.sty && !!getLook(id);
	const low = real ? 'game' : !sub && open === 'artRep' ? 'rep' : 'stores';
	const kinds: [string, string, ReactNode, boolean][] = [
		['artRepOff', 'Official', steam ? <Img src={steam} /> : null, rv('artRepOff', false)],
		['artRepCus', 'Custom', own ? cover(own) : null, rv('artRepCus', false)],
		['artRepSty', 'Stylized', sty ? cover(sty) : null, rv('artRepSty', false)],
	];
	const name = (globalThis as any).appStore?.GetAppOverviewByAppID?.(id)?.display_name ?? '';
	const auto = rv('artMatch', false);
	return (
		<LitPane k="art" cap={real ? 'What this game wears now.' : auto ? 'A game gets its artwork as soon as it is matched.' : 'A game gets its artwork when you press Get Artwork.'}>
			<div className="gwo">
				<div className="gwo-h" data-f="ovl-hero artMatch keepArt slimArt">
					{id ? <Shot appid={id} slot="hero" mark={top('hero')} /> : null}
					{id ? <img className="logo" src={logoUrl(id)} alt="" draggable={false} key={id} /> : null}
					{!real && <Src sgdb={gdb} f="artSgdb" />}
				</div>
				<div className="gwo-m">
					<div data-f="ovl-wide">
						{id ? <Shot appid={id} slot="wide" mark={top('wide')} /> : null}
						{!real && <Src sgdb={gdb} f="artSgdb" />}
					</div>
					<div className={`gwo-l ${fill || real ? '' : 'none'}`} data-f="artFill">
						{id ? <Img src={logoUrl(id)} /> : null}
						{!real && <Src sgdb={!gdb} f="artFillSrc" none={!fill} />}
					</div>
				</div>
				<div className="gwo-b">
					<div className={`gwo-r gwv-part ${low === 'stores' ? '' : 'off'}`} data-f="ovlOn ovlLook ovlSize ovlSide ovlAuto ovlStores">
						{samples.map((s) => (
							<div key={s.k}>
								<span data-f="ovl-cover">
									<Shot appid={s.appid} slot="cover" mark={c.sty && getLook(s.appid) ? null : mark(s.k, 'cover')} />
								</span>
								<p>
									<Shot appid={s.appid} slot="icon" mark={mark(s.k, 'icon')} />
									{STORES[lookKey(s.k)].name}
								</p>
							</div>
						))}
					</div>
					<div className={`gwo-r rep gwv-part ${low === 'rep' ? '' : 'off'}`}>
						{kinds.map(([f, n, pic, goes]) => (
							<div key={f} className={goes ? 'goes' : ''} data-f={f}>
								<span className="pic">
									{pic}
									<i>{example ? cover(example) : null}</i>
								</span>
								<p>
									{n}
									<small>{goes ? 'Replaced' : 'Kept'}</small>
								</p>
							</div>
						))}
					</div>
					<div className={`gwo-r one gwv-part ${low === 'game' ? '' : 'off'}`}>
						{real && id ? (
							<>
								<div>
									<Shot appid={id} slot="cover" mark={styled ? null : undefined} />
								</div>
								<div className="say">
									<p>
										<Shot appid={id} slot="icon" />
										<b>{name}</b>
									</p>
									{styled && hasMark(id, c) && <small>Its cover is from the Stylizer, so it has no overlay.</small>}
								</div>
							</>
						) : null}
					</div>
				</div>
			</div>
		</LitPane>
	);
}
