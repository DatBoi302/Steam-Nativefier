import { useEffect, useMemo, useRef, useState } from 'react';
import { AnniversaryCard, anniversaryTitle, anniversaryToday, Confetti, confettiDue, endAnniversary } from './anniversary';
import { breaks } from './diag/breaks';
import { artOf, gamesWithPictures, useArtGame } from './exampleGame';
import { GamePic } from './gamePic';
import { KIND_NAMES, onKindsChanged } from './gameType';
import { loadImportRecords } from './importer';
import { drawnFact, drawnNumbers, hours, ORDER, readLibrary, type Store } from './libraryCards';
import { gameLabel, getOverride, isShortcutApp, onMatchesChanged } from './matchStore';
import { followOverview } from './overviewArt';
import { overviewFolded } from './prefs';
import { useRowArt } from './rowArt';
import { Glyph, KIND_COLOR } from './storeGlyphs';
import { Sym } from './symbols';

/**
 * The banner of the Overview: the whole library, Steam and every other store. What it tells beside the count and the stores is drawn at random each time the
 * window opens (libraryCards.ts). The box at the right folds away, so the picture shows.
 */

const COLOR: Record<Store, string> = { ...KIND_COLOR, steam: '#66c0f4' };
const NAME: Record<Store, string> = { ...KIND_NAMES, steam: 'Steam' };
const num = (n: number): string => n.toLocaleString();

/** A number that says something, with what it counts and one more fact under it. */
export const Stat = ({ n, l, s }: { n: string; l: string; s?: string }) => (
	<div className="gwk-stat">
		<b>{n}</b>
		<span>{l}</span>
		{s && <small>{s}</small>}
	</div>
);

export function LibraryStats() {
	const [round, tick] = useState(0);
	const [folded, setFolded] = useState(overviewFolded.get);
	const [drawn, setDrawn] = useState(0);
	const box = useRef<HTMLDivElement>(null);
	const art = useRowArt(box);
	useEffect(() => {
		let dead = false;
		const again = (): void => void (!dead && tick((n) => n + 1));
		void loadImportRecords().then(again);
		const offs = [onMatchesChanged(again), onKindsChanged(again)];
		const t = setTimeout(again, 1500); // Steam fills in play times a moment after it starts
		return () => {
			dead = true;
			clearTimeout(t);
			offs.forEach((f) => f());
		};
	}, []);
	const l = useMemo(readLibrary, [round]);
	const fact = drawnFact(l);
	const party = useMemo(() => anniversaryToday(l), [l, drawn]);
	useEffect(() => followOverview(l), [l, drawn]);
	const fly = useRef(false);
	if (party && !fly.current && confettiDue(party)) fly.current = true;
	useEffect(() => void (fly.current && setFolded(false)), [!party]); // eslint-disable-line react-hooks/exhaustive-deps
	const title = party ? anniversaryTitle(party) : fact?.title;
	const most = useMemo(() => [...l.apps].sort((a, b) => b.min - a.min)[0], [l]);
	// another game each time the window opens, like the other pages; the most played one when no game has pictures of its own
	const wears = useArtGame();
	const bg = !wears.led && !gamesWithPictures().length ? most?.id ?? 0 : wears.id;
	const fold = (to: boolean): void => {
		overviewFolded.set(to);
		setFolded(to);
	};
	return (
		<div className={`gw-hero gwk-lib ${folded || !title ? 'folded' : ''} ${breaks.foldgrow ? 'loose' : ''}`} style={breaks.homegrow ? { height: 640 } : undefined}>
			{bg > 0 && (
				<div className="gwk-bg" key={bg} aria-hidden="true">
					<GamePic {...artOf(bg)} kind="hero" />
				</div>
			)}
			<div className="gwk-l">
				<h2>
					{num(l.games)} <span>{l.games === 1 ? 'Game' : 'Games'} In Your Library</span>
				</h2>
				<div className={`gwk-stats ${breaks.statwide ? 'loose' : ''}`}>
					{drawnNumbers(l).map((x) => (
						<Stat key={x.id + drawn} n={x.n} l={x.l} s={x.s} />
					))}
				</div>
				<div className="gwk-split" aria-hidden="true">
					{ORDER.filter((k) => l.by[k].n).map((k) => (
						<i key={k} style={{ ['--c' as string]: COLOR[k], flex: `${l.by[k].n} 0 5px` }} />
					))}
				</div>
				<div className="gwk-stores">
					{ORDER.map((k) => (
						<div key={k} className={l.by[k].n ? '' : 'none'} style={{ ['--c' as string]: COLOR[k] }}>
							<Glyph k={k} size={18} />
							<b>{num(l.by[k].n)}</b>
							<span>{NAME[k]}</span>
							<small>{l.by[k].min ? hours(l.by[k].min) : '–'}</small>
						</div>
					))}
				</div>
			</div>
			{party && fly.current && <Confetti colors={[...ORDER.map((k) => COLOR[k]), 'var(--acc)', 'var(--tx)', '#ffd34d', '#ff6fae']} games={l.apps.filter((a) => a.store === 'steam' && a.min).sort((a, b) => b.min - a.min).slice(0, 14).map((a) => a.id)} />}
			{title && (
				<>
					<div className="gwk-top" ref={box} inert={folded} {...art}>
						<div className="gwk-toph">
							<h3 key={title}>{title}</h3>
							<button type="button" className="gwk-ib" aria-label="Show something else" data-tip="Show something else" onClick={() => (party ? endAnniversary() : drawnFact(l, true), setDrawn((n) => n + 1))}>
								<Sym name="dice" size={16} />
							</button>
							<button type="button" className="gwk-ib" aria-label="Fold away" data-tip="Fold away" onClick={() => fold(true)}>
								<Sym name="right" size={16} />
							</button>
						</div>
						{party && <AnniversaryCard a={party} l={l} />}
						{!party && fact && <ol key={fact.id + drawn}>
							{fact.lines.map((g, i) => (
								<li key={i} data-art={g.id || undefined} className={g.w === undefined ? 'flat' : ''} style={{ ['--i' as string]: i, ['--c' as string]: g.store ? COLOR[g.store] : 'var(--acc)', ['--w' as string]: `${Math.max(2, (g.w ?? 0) * 100)}%` }}>
									{g.w === undefined && g.id > 0 && <em><GamePic {...artOf(g.id)} kind="wide" /></em>}
								{g.store && <Glyph k={g.store} size={14} />}
									<span>{isShortcutApp(g.id) ? gameLabel(g.id, getOverride(g.id) ?? 0) : g.name}</span>
									{/* Steam knows no size of games it did not install: the store says something instead of nothing */}
								<b className={g.text ? '' : 'q'}>{g.text || (g.store ? NAME[g.store] : '')}</b>
									<i />
								</li>
							))}
						</ol>}
					</div>
					<button type="button" className="gwk-tab" aria-label={`Show ${title}`} data-tip={title} inert={!folded} onClick={() => fold(false)}>
						<Sym name="left" size={16} />
					</button>
				</>
			)}
		</div>
	);
}
