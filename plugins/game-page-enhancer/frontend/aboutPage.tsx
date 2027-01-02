import { useEffect, useMemo, useRef, useState } from 'react';
import { BrandLive } from './brandIcon';
import { nameHas } from './plainText';
import { coverOf } from './coverFan';
import { artOf, choose, gamesWithPictures, libraryGames, getPick, setPick, useArtGame } from './exampleGame';
import { Img } from './coverFan';
import { GamePic } from './gamePic';
import { followOverview } from './overviewArt';
import { useDragStrip } from './dragStrip';
import { openInBrowser } from './openLink';
import { facts, readLibrary } from './libraryCards';
import { showMove } from './glide';
import { LINE_1, LINE_2 } from './inMemory';
import { openKeep } from './internal/keep/show';
import { getBackdrop, getMovePace, getPageMove, influenceArt, overviewCard, PLUGIN_VERSION, getSpotlight, setBackdrop, setMovePace, setPageMove, setSpotlight, type MovePace, type PageMove } from './prefs';
import { IcBtn, Seg, Sel, Sw, useUi } from './settingsKit';
import { openSetupWindow } from './setupWindow';

/** Settings > About: this plugin (version and links), the artwork this window draws its example game with, and the window's effects. */

const REPO = 'https://github.com/DatBoi302/Steam-Nativefier';
/** The user's own logo, then the official one. */
const logos = (id: number): string[] => {
	const { appid, real } = artOf(id);
	return [appid && `https://steamloopback.host/customimages/${appid}_logo.png`, real && `https://shared.steamstatic.com/store_item_assets/steam/apps/${real}/logo.png`].filter((x): x is string => !!x);
};

/** The user's own cover, else Steam's. */
function Cover({ id }: { id: number }) {
	const { appid, real } = artOf(id);
	if (appid && !real) return <Img src={coverOf(id)} fallback={coverOf(id).replace(/p\.png$/, 'p.jpg')} />;
	const store = (globalThis as any).appStore;
	const o = store?.GetAppOverviewByAppID?.(real);
	const steam = o && store.GetVerticalCapsuleURLForApp?.(o);
	return <GamePic appid={appid} real={real} kind="cover" last={steam ? [steam] : undefined} />;
}

/** One of the two lines at the bottom (inMemory.ts): the word in [brackets] opens the figure. */
const memory = (line: string) =>
	line.split(/(\[[^\]]+\])/).map((part, i) =>
		part.startsWith('[') && part.endsWith(']') ? (
			<button key={i} type="button" onClick={(e) => void openKeep(e.currentTarget)}>
				{part.slice(1, -1)}
			</button>
		) : (
			part
		),
	);

export const MOVES = [{ v: 'deal', l: 'Deal' }, { v: 'slide', l: 'Slide' }, { v: 'cube', l: 'Cube' }];
export const PACES = [{ v: 'slow', l: 'Slow' }, { v: 'normal', l: 'Normal' }, { v: 'fast', l: 'Fast' }];

export function AboutPage() {
	const ui = useUi();
	const [spot, setSpot] = useState(getSpotlight());
	const [move, setMove] = useState(getPageMove());
	const [pace, setPace] = useState(getMovePace());
	const [wash, setWash] = useState(getBackdrop());
	const [follow, setFollow] = useState(influenceArt.get());
	const [card, setCard] = useState(overviewCard.get());
	const cards = useMemo(() => [{ v: '', l: 'Random' }, ...facts(readLibrary(), 0.5).map((f) => ({ v: f.id, l: f.title }))], []);
	const { id, led } = useArtGame();
	const [, bump] = useState(0);
	const [q, setQ] = useState('');
	const pick = getPick();
	const mode = pick ? 'one' : 'random';
	const query = q.trim();
	// the game that was picked before stands first, or it could be far off in the row; a pick made now stays where it is
	const [first] = useState(pick);
	const list = useMemo(() => {
		const every = query || first ? libraryGames() : [];
		const row = query ? every.filter((g) => nameHas(g.name, query)) : gamesWithPictures();
		const mine = !query && first && !row.some((g) => g.appid === first) ? every.find((g) => g.appid === first) : undefined;
		return [...(mine ? [mine] : []), ...row].sort((a, b) => Number(b.appid === first) - Number(a.appid === first) || a.name.localeCompare(b.name));
	}, [query, first]);
	// all of them, but a row of hundreds of covers is built as far as it was scrolled
	const [far, setFar] = useState(60);
	useEffect(() => setFar(60), [query]);
	const strip = useRef<HTMLDivElement | null>(null);
	useDragStrip(strip);
	const link = (u: string) => (e: React.MouseEvent) => openInBrowser(e as never, u);
	return (
		<div className="gwo">
			<div className="gw-sf gwo-top">
				<BrandLive place="about" />
				<div>
					<h2>Steam Nativefier</h2>
					<p>Every game, one library.</p>
					<p className="gwo-ver">Version {PLUGIN_VERSION} by DatBoi302</p>
					<div className="gwo-b">
						<button type="button" className="gs-btn" onClick={link(REPO)}>GitHub</button>
						<button type="button" className="gs-btn" onClick={link(REPO + '/releases')}>Release Notes</button>
						<button type="button" className="gs-btn" onClick={link(REPO + '/issues')}>Report A Bug</button>
						<button type="button" className="gs-btn gh" onClick={() => openSetupWindow()}>Open The Setup Window</button>
					</div>
				</div>
			</div>
			<section className="gwe-sec">
				<h3>Settings Menu Artwork</h3>
				<div className="gw-sf gwo-art">
					<div className="gwo-hero">
						{id ? (
							<div className="gwo-now" key={id}>
								<GamePic {...artOf(id)} kind="hero" />
								{logos(id).length > 0 && <Img className="gwo-lg" src={logos(id)[0]} fallback={logos(id)[1]} />}
							</div>
						) : null}
					</div>
					<div className="gwo-bar">
						<IcBtn icon="dice" label="Shuffle the artwork" disabled={mode === 'one' && !led} onClick={() => (led ? followOverview(undefined, true) : void choose())} />
						<span className={`gwo-by ${led ? 'led' : ''}`} inert={led}>
							<Seg opts={[{ v: 'random', l: 'Random' }, { v: 'one', l: 'Custom' }]} value={mode} onChange={(v) => (v === 'random' ? (setPick(0), bump((n) => n + 1)) : id && (setPick(id), bump((n) => n + 1)))} label="Which game" />
						</span>
						<label className="gwo-set" data-tip="What the box on the Overview shows">
							<span>Overview Widget</span>
							<Sel label="Overview Widget" opts={cards} value={cards.some((c) => c.v === card) ? card : ''} onChange={(v) => (overviewCard.set(String(v)), setCard(String(v)), followOverview(), ui.saved())} />
						</label>
						<label className="gwo-set" data-tip="The artwork follows the game in the Overview Widget, also over a custom one">
							<span>Influence Artwork</span>
							<Sw on={follow} label="Influence Artwork" onChange={(v) => (influenceArt.set(v), setFollow(v), followOverview(), ui.saved())} />
						</label>
						<label className="gwo-set" data-tip="The artwork, blurred, behind the sidebar and the top bar">
							<span>Blurred Artwork</span>
							<Sw on={wash} label="Blurred Artwork" onChange={(v) => (setBackdrop(v), setWash(v), ui.saved())} />
						</label>
						<i className="gs-sp" />
						<div className={`gs-search gwe-q ${led ? 'led' : ''}`} inert={led}><input value={q} placeholder="Search your library" aria-label="Search your library" onChange={(e) => setQ(e.target.value)} /></div>
					</div>
					<div className={`gwo-strip ${led ? 'led' : ''}`} inert={led} ref={strip} onScroll={(e) => e.currentTarget.scrollLeft + e.currentTarget.clientWidth * 3 > e.currentTarget.scrollWidth && far < list.length && setFar(far + 60)} role="listbox" aria-label="Games with pictures">
						{list.slice(0, far).map((g) => (
							<button key={g.appid} type="button" className={g.appid === pick ? 'on' : ''} aria-pressed={g.appid === pick} title={g.name} onClick={() => (setPick(g.appid), bump((n) => n + 1))}>
								<Cover id={g.appid} />
							</button>
						))}
						{!list.length && <span className="gwo-note">No game matches that.</span>}
					</div>
				</div>
			</section>
			<section className="gwe-sec">
				<h3>Effects</h3>
				<div className="gw-sf">
					<div className="gwo-fx">
						<div>
							<b>Page moves</b>
							<small>How one page of this window turns into the next.</small>
						</div>
						<Seg opts={MOVES} value={move} label="Page moves" onChange={(v) => (setPageMove(v as PageMove), setMove(v as PageMove), ui.saved(), showMove())} />
						<Seg opts={PACES} value={pace} label="Speed of page moves" onChange={(v) => (setMovePace(v as MovePace), setPace(v as MovePace), ui.saved(), showMove())} />
					</div>
					<div className="gwo-fx">
						<div>
							<b>Pointer spotlight</b>
							<small>A soft light that follows the pointer.</small>
						</div>
						<Sw on={spot} label="Pointer spotlight" onChange={(v) => (setSpotlight(v), setSpot(v), ui.saved())} />
					</div>
				</div>
			</section>
			<div className="gwo-mem">{[LINE_1, LINE_2].map((l, i) => l.trim() && <p key={i}>{memory(l)}</p>)}</div>
		</div>
	);
}
