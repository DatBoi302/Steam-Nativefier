/** Settings -> Library & artwork -> Overlays: how the marks look, for each store and kind of picture, and the list of games that have one. Engine: overlays.ts. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { gamesWithPictures, storeGames } from './exampleGame';
import { draw, lookKey, LOOKS, type Slot, SLOT_KEYS, STORES } from './overlayArt';
import { Chip, choiceName, lookName, openFolder, openOverlayPicker, setGames, Shot, useOverlays } from './overlayPicker';
import { ANY } from './consoleMarks';
import { hasMark, loadOwn, markOf, type Overlays, ownStore, setOverlays, storeFor } from './overlays';
import { Seg, Sw } from './settingsKit';
import { getLook } from './stylizer';

const AUTO = ['gog', 'epic', 'itch', 'xbox', ANY];
const SHORTCUT = 1073741824;
const HEAD: Record<Slot, string> = { cover: 'Covers', wide: 'Wide', hero: 'Headers', icon: 'Icons' };
type Game = { appid: number; name: string; sort?: string };
type Sample = Game & { k: string };

/** Games to show the marks on: the user's own of each store; a store without one borrows another game. */
function readSamples(): Sample[] {
	const any = gamesWithPictures();
	const by = AUTO.map((k) => (k === ANY ? any.filter((g) => lookKey(ownStore(g.appid)) === ANY).slice(0, 4) : storeGames(k, 4)));
	const out: Sample[] = [];
	for (let n = 0; n < 4; n++) AUTO.forEach((k, i) => by[i][n] && out.push({ ...by[i][n], k: k === ANY ? ownStore(by[i][n].appid) : k }));
	AUTO.forEach((k, i) => {
		const g = any[i * 7] ?? any[i];
		if (!by[i].length && g) out.splice(i, 0, { ...g, k });
	});
	for (let i = 3; out.length < 5 && any[i]; i++) if (!out.some((o) => o.appid === any[i].appid)) out.push({ ...any[i], k: AUTO[out.length % 3] });
	return out;
}

const Row = ({ label, tip, children, note }: { label: string; tip?: string; note?: string; children: React.ReactNode }) => (
	<div className="ovt-row" title={tip}>
		<div>
			<b>{label}</b>
			{note && <span>{note}</span>}
		</div>
		{children}
	</div>
);

function Looks({ c, samples }: { c: Overlays; samples: Sample[] }) {
	const of = (k: string): number => samples.find((s) => lookKey(s.k) === k)?.appid ?? samples[0]?.appid ?? 0;
	return (
		<>
			<div className="ovt-looks" role="group" aria-label="Look">
				{LOOKS.map(([l, n]) => (
					<button type="button" key={l} className={c.look === l ? 'on' : ''} aria-pressed={c.look === l} onClick={() => setOverlays({ look: l })}>
						<Shot appid={of('gog')} slot="cover" mark={draw('gog', l, 'cover', c.size, c.side)} />
						{n}
					</button>
				))}
			</div>
			<div className="ovt-card">
				<div className="ovt-row">
					<b>Size</b>
					<Seg label="Size" value={c.size} onChange={(v) => setOverlays({ size: v as Overlays['size'] })} opts={[{ v: 's', l: 'Small' }, { v: 'm', l: 'Medium' }, { v: 'l', l: 'Large' }]} />
					<span className="ovt-sp" />
					<b title="Page headers keep theirs at the left: Steam writes “Non-Steam” at the right">Side</b>
					<Seg label="Side" value={c.side} onChange={(v) => setOverlays({ side: v as Overlays['side'] })} opts={[{ v: 'left', l: 'Left' }, { v: 'right', l: 'Right' }]} />
				</div>
			</div>
			<div className="ovt-card ovt-tbl">
				<div className="h" />
				{SLOT_KEYS.map((s) => (
					<div className="h" key={s}>
						{HEAD[s]}
						<Sw on={c.slots[s]} label={`On ${HEAD[s].toLowerCase()}`} onChange={(v) => setOverlays({ slots: { ...c.slots, [s]: v } })} />
					</div>
				))}
				{AUTO.map((k) => [
					<div className="n" key={k}>
						<Chip k={k} size={26} />
						{STORES[k].name}
					</div>,
					...SLOT_KEYS.map((s) => (
						<button type="button" key={k + s} className={`ovt-cell ${s} ${c.slots[s] ? '' : 'off'}`} disabled={!c.slots[s]} aria-haspopup="dialog" title={`Pick another look: ${STORES[k].name}, ${HEAD[s].toLowerCase()}`} onClick={(e) => openOverlayPicker(e.currentTarget, { store: k, slot: s, sample: of(k) })}>
							<Shot appid={of(k)} slot={s} mark={c.slots[s] ? markOf(k, s, c.pick[`${k}:${s}`] ?? '') : null} />
							<em className={c.pick[`${k}:${s}`] ? 'own' : ''}>{choiceName(c.pick[`${k}:${s}`], choiceName(c.look, ''))}</em>
						</button>
					)),
				])}
			</div>
			<div className="ovt-card">
				<Row label="Mark games by themselves" note="From GOG, Epic, itch.io, and console games. All others: only the ones you pick.">
					<Sw on={c.auto} label="Mark games by themselves" onChange={(auto) => setOverlays({ auto })} />
				</Row>
				<Row label="Not on Stylizer covers">
					<Sw on={c.sty} label="Not on Stylizer covers" onChange={(sty) => setOverlays({ sty })} />
				</Row>
				<Row label="Your own overlays" note="Transparent PNGs in this folder can be picked too.">
					<button type="button" className="gs-btn" onClick={openFolder}>
						Open folder
					</button>
				</Row>
			</div>
		</>
	);
}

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
function Games({ c, sel, pick }: { c: Overlays; sel: number; pick: (id: number) => void }) {
	const games = useMemo(readGames, []);
	const [q, setQ] = useState('');
	const [show, setShow] = useState<Show>('all');
	const [top, setTop] = useState(0);
	const [high, setHigh] = useState(600);
	const box = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const el = box.current!;
		const ro = new (el.ownerDocument.defaultView as any).ResizeObserver(() => setHigh(el.clientHeight));
		ro.observe(el);
		return () => ro.disconnect();
	}, []);
	const groups = useMemo(() => {
		const rule = (g: Game) => c.games[String(g.appid)];
		return { all: games, on: games.filter((g) => hasMark(g.appid, c)), off: games.filter((g) => rule(g)?.s === 'none'), hand: games.filter((g) => rule(g) && rule(g)!.s !== 'none') };
	}, [games, c]);
	// a game that is switched off stays in the list it was switched in, until another list is opened
	const [held, setHeld] = useState<Game[]>(games);
	const go = (s: Show): void => {
		setShow(s);
		setHeld(groups[s]);
		if (box.current) box.current.scrollTop = 0;
	};
	const list = useMemo(() => held.filter((g) => !q || g.name.toLowerCase().includes(q.trim().toLowerCase())), [held, q]);
	const from = Math.max(0, Math.floor(top / ROW) - 4);
	const turn = (g: Game, on: boolean, at: HTMLElement): void => {
		pick(g.appid);
		const l = c.games[String(g.appid)]?.l;
		if (!on) return setGames([g.appid], { s: 'none', l });
		if (c.auto && ownStore(g.appid)) return setGames([g.appid], { l });
		if (g.appid < 0x80000000) return setGames([g.appid], { s: 'steam', l });
		openOverlayPicker(at, { games: [g.appid] }); // which store is the user's to say
	};
	return (
		<div className="ovt-games">
			<div className="ovt-bar">
				<Seg label="Which games" value={show} onChange={(v) => go(v as Show)} opts={([['all', 'All'], ['on', 'Marked'], ['off', 'Left out'], ['hand', 'By hand']] as [Show, string][]).map(([v, l]) => ({ v, l: `${l} ${groups[v].length}` }))} />
				<input className="gs-inp" placeholder="Search" aria-label="Search games" value={q} onChange={(e) => (setQ(e.target.value), box.current && (box.current.scrollTop = 0))} />
			</div>
			<div className="ovt-list" ref={box} onScroll={(e) => setTop(e.currentTarget.scrollTop)}>
				<div style={{ height: list.length * ROW }}>
					{list.slice(from, from + Math.ceil(high / ROW) + 9).map((g, n) => {
						const on = hasMark(g.appid, c);
						const k = storeFor(g.appid, c);
						return (
							<div key={g.appid} data-app={g.appid} className={`ovt-g ${sel === g.appid ? 'on' : ''} ${on ? '' : 'none'}`} style={{ transform: `translateY(${(from + n) * ROW}px)` }} onClick={() => pick(g.appid)}>
								<Shot appid={g.appid} slot="icon" />
								<div>
									<b>{g.name}</b>
									<span>{isFrom(g)}</span>
								</div>
								<button type="button" className="ovt-p" aria-haspopup="dialog" aria-label={`Overlay of ${g.name}`} onClick={(e) => (pick(g.appid), openOverlayPicker(e.currentTarget, { games: [g.appid] }))}>
									{on && k ? <Chip k={k} size={18} /> : null}
									{on ? `${k ? STORES[k].name : 'Your own'}, ${lookName(g.appid).toLowerCase()}` : 'None'}
								</button>
								<span onClick={(e) => e.stopPropagation()}>
									<Sw on={on} label={`Overlay on ${g.name}`} onChange={(v) => turn(g, v, box.current!.querySelector(`[data-app="${g.appid}"] .ovt-p`)!)} />
								</span>
							</div>
						);
					})}
				</div>
				{!list.length && <p className="ovt-empty">{show === 'off' && !q ? 'No game is left out.' : show === 'hand' && !q ? 'You have not picked one yourself yet.' : 'No game fits.'}</p>}
			</div>
		</div>
	);
}

function Preview({ c, samples, game }: { c: Overlays; samples: Sample[]; game: number | null }) {
	if (game) {
		const styled = c.sty && !!getLook(game);
		const g = (globalThis as any).appStore?.GetAppOverviewByAppID?.(game);
		return (
			<div className="ovt-pv one">
				<Shot appid={game} slot="hero" />
				<div className="ovt-two">
					<Shot appid={game} slot="cover" mark={styled ? null : undefined} />
					<div>
						<Shot appid={game} slot="wide" />
						<p className="ovt-ic">
							<Shot appid={game} slot="icon" />
							<b>{g?.display_name}</b>
						</p>
						{styled && hasMark(game, c) && <p className="ovt-note">Its cover is from the Stylizer, so it stays as it is.</p>}
					</div>
				</div>
			</div>
		);
	}
	const m = (s: Sample, slot: Slot) => (c.on && c.slots[slot] && !(slot === 'cover' && c.sty && getLook(s.appid)) ? markOf(s.k, slot, c.pick[`${s.k}:${slot}`] ?? '') : null);
	const five = samples.slice(0, 5);
	return (
		<div className="ovt-pv">
			{five[0] && <Shot appid={five[0].appid} slot="hero" mark={m(five[0], 'hero')} />}
			<div className="ovt-w">
				{five.slice(0, 3).map((s) => (
					<Shot key={s.appid} appid={s.appid} slot="wide" mark={m(s, 'wide')} />
				))}
			</div>
			<div className="ovt-c">
				{five.map((s) => (
					<Shot key={s.appid} appid={s.appid} slot="cover" mark={m(s, 'cover')} />
				))}
			</div>
			<div className="ovt-i">
				{five.slice(0, 4).map((s) => (
					<p className="ovt-ic" key={s.appid}>
						<Shot appid={s.appid} slot="icon" mark={m(s, 'icon')} />
						<b>{s.name}</b>
					</p>
				))}
			</div>
		</div>
	);
}

export function OverlaysTab() {
	const c = useOverlays();
	const [view, setView] = useState<'looks' | 'games'>('looks');
	const [samples] = useState(readSamples);
	const [sel, setSel] = useState(samples[0]?.appid ?? 0);
	useEffect(() => void loadOwn(false), []);
	return (
		<div className="ovt">
			<div className="ovt-l">
				<div className="ovt-card">
					<Row label="Show overlays" note="Your pictures themselves are not changed.">
						<Seg label="What to set" value={view} onChange={(v) => setView(v as 'looks' | 'games')} opts={[{ v: 'looks', l: 'Looks' }, { v: 'games', l: 'Games' }]} />
						<Sw on={c.on} label="Show overlays" onChange={(on) => setOverlays({ on })} />
					</Row>
				</div>
				<div className={`ovt-b ${c.on ? '' : 'off'}`} ref={(e) => void (e && ((e as any).inert = !c.on))}>
					{view === 'looks' ? <Looks c={c} samples={samples} /> : <Games c={c} sel={sel} pick={setSel} />}
				</div>
			</div>
			<Preview c={c} samples={samples} game={view === 'games' && sel ? sel : null} />
		</div>
	);
}
