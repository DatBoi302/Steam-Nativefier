import { useRef, useState } from 'react';
import { BrandLogo } from './brandIcon';
import { coverOf } from './coverFan';
import { choose, gamesWithPictures, getPick, setPick, useExampleGame } from './exampleGame';
import { Img } from './coverFan';
import { useDragStrip } from './dragStrip';
import { cachedRelease } from './emulators';
import { openInBrowser } from './openLink';
import { bannerMostPlayed, PLUGIN_VERSION, getSpotlight, setSpotlight } from './prefs';
import { Seg, Sw, useUi } from './settingsKit';
import { openSetupWindow } from './setupWindow';

/** Settings > About: this plugin (version and links), the artwork this window draws its example game with, and the window's effects. */

const REPO = 'https://github.com/DatBoi302/Steam-Nativefier';
const hero = (id: number, ext: string) => `https://steamloopback.host/customimages/${id}_hero.${ext}`;
const logo = (id: number) => `https://steamloopback.host/customimages/${id}_logo.png`;

export function AboutPage() {
	const ui = useUi();
	const [spot, setSpot] = useState(getSpotlight());
	const [most, setMost] = useState(bannerMostPlayed.get());
	const id = useExampleGame();
	const [, bump] = useState(0);
	const [q, setQ] = useState('');
	const pick = getPick();
	const mode = pick ? 'one' : 'random';
	const all = gamesWithPictures().sort((a, b) => a.name.localeCompare(b.name));
	const query = q.trim().toLowerCase();
	// the game that was picked before stands first, or it could be far off in the row; a pick made now stays where it is
	const [first] = useState(pick);
	const list = all.filter((g) => !query || g.name.toLowerCase().includes(query)).sort((a, b) => Number(b.appid === first) - Number(a.appid === first)).slice(0, 80);
	const name = all.find((g) => g.appid === id)?.name;
	const emu = cachedRelease()?.tag;
	const strip = useRef<HTMLDivElement | null>(null);
	useDragStrip(strip);
	const link = (u: string) => (e: React.MouseEvent) => openInBrowser(e as never, u);
	return (
		<div className="gwo">
			<div className="gw-sf gwo-top">
				<span className="gwo-logo" aria-hidden="true"><BrandLogo /></span>
				<div>
					<h2>Steam Nativefier</h2>
					<p>Makes every game feel like a Steam game.</p>
					<p className="gwo-ver">Version {PLUGIN_VERSION} by DatBoi302{emu ? `, with Steam emulator ${emu.replace(/^release-/, '').replace(/_/g, '-')}` : ''}</p>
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
								<Img src={hero(id, 'png')} fallback={hero(id, 'jpg')} />
								<img className="gwo-lg" src={logo(id)} alt="" draggable={false} />
							</div>
						) : null}
					</div>
					<div className="gwo-bar">
						<Seg opts={[{ v: 'random', l: 'Random' }, { v: 'one', l: 'One Game' }]} value={mode} onChange={(v) => (v === 'random' ? (setPick(0), bump((n) => n + 1)) : id && (setPick(id), bump((n) => n + 1)))} label="Which game" />
						<span className="gwo-note">{mode === 'one' ? `Always ${(name ?? 'this game').replace(/\.+$/, '')}.` : 'A new game each time you open the settings.'}</span>
						<i className="gs-sp" />
						<div className="gs-search gwe-q"><input value={q} placeholder="Search your library" aria-label="Search your library" onChange={(e) => setQ(e.target.value)} /></div>
						<button type="button" className="gs-btn gh" onClick={() => void choose()} disabled={mode === 'one'}>Another Game</button>
					</div>
					<div className="gwo-strip" ref={strip} role="listbox" aria-label="Games with pictures">
						{list.map((g) => (
							<button key={g.appid} type="button" className={g.appid === pick ? 'on' : ''} aria-pressed={g.appid === pick} title={g.name} onClick={() => (setPick(g.appid), bump((n) => n + 1))}>
								<Img src={coverOf(g.appid)} fallback={coverOf(g.appid).replace(/p\.png$/, 'p.jpg')} />
							</button>
						))}
						{!list.length && <span className="gwo-note">No game matches that.</span>}
					</div>
					<div className="gwo-fx">
						<div>
							<b>Show your most played game on the Overview</b>
							<small>Off: the Overview shows the game above.</small>
						</div>
						<Sw on={most} label="Show your most played game on the Overview" onChange={(v) => (bannerMostPlayed.set(v), setMost(v), ui.saved())} />
					</div>
				</div>
			</section>
			<section className="gwe-sec">
				<h3>Effects</h3>
				<div className="gw-sf gwo-fx">
					<div>
						<b>Pointer spotlight</b>
						<small>A soft light that follows the pointer.</small>
					</div>
					<Sw on={spot} label="Pointer spotlight" onChange={(v) => (setSpotlight(v), setSpot(v), ui.saved())} />
				</div>
			</section>
		</div>
	);
}
