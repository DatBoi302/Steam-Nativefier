import { useEffect, useRef, useState } from 'react';
import { BrandLogo } from './brandIcon';
import { coverOf } from './coverFan';
import { choose, gamesWithPictures, getPick, setPick, useExampleGame } from './exampleGame';
import { Img } from './coverFan';
import { cachedRelease } from './emulators';
import { openInBrowser } from './openLink';
import { PLUGIN_VERSION, getSpotlight, setSpotlight } from './prefs';
import { Seg, Sw, useUi } from './settingsKit';
import { openSetupWindow } from './setupWindow';

/** Settings > About: this plugin (version and links), the artwork this window draws its example game with, and the window's effects. */

const REPO = 'https://github.com/DatBoi302/Steam-Nativefier';
const hero = (id: number, ext: string) => `https://steamloopback.host/customimages/${id}_hero.${ext}`;
const logo = (id: number) => `https://steamloopback.host/customimages/${id}_logo.png`;

export function AboutPage() {
	const ui = useUi();
	const [spot, setSpot] = useState(getSpotlight());
	const id = useExampleGame();
	const [, bump] = useState(0);
	const [q, setQ] = useState('');
	const pick = getPick();
	const mode = pick ? 'one' : 'random';
	const all = gamesWithPictures().sort((a, b) => a.name.localeCompare(b.name));
	const query = q.trim().toLowerCase();
	const list = all.filter((g) => !query || g.name.toLowerCase().includes(query)).slice(0, 80);
	const name = all.find((g) => g.appid === id)?.name;
	const emu = cachedRelease()?.tag;
	const strip = useRef<HTMLDivElement | null>(null);
	// the strip scrolls sideways with the wheel, arrow keys and a drag; it has no scroll bar
	useEffect(() => {
		const el = strip.current;
		if (!el) return undefined;
		const wheel = (e: WheelEvent) => {
			if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
				el.scrollLeft += e.deltaY;
				e.preventDefault();
			}
		};
		let down = 0;
		let from = 0;
		let moved = false;
		const md = (e: MouseEvent) => ((down = e.clientX), (from = el.scrollLeft), (moved = false));
		const mm = (e: MouseEvent) => {
			if (!down || !(e.buttons & 1)) return;
			if (Math.abs(e.clientX - down) > 4) moved = true;
			el.scrollLeft = from - (e.clientX - down);
		};
		const mu = () => (down = 0);
		const click = (e: MouseEvent) => {
			if (moved) (e.stopPropagation(), e.preventDefault(), (moved = false));
		};
		const key = (e: KeyboardEvent) => {
			if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
				el.scrollLeft += (e.key === 'ArrowRight' ? 1 : -1) * 160;
				e.preventDefault();
			}
		};
		el.addEventListener('wheel', wheel, { passive: false });
		el.addEventListener('mousedown', md);
		el.addEventListener('keydown', key);
		el.addEventListener('click', click, true);
		window.addEventListener('mousemove', mm);
		window.addEventListener('mouseup', mu);
		return () => {
			el.removeEventListener('wheel', wheel);
			el.removeEventListener('mousedown', md);
			el.removeEventListener('keydown', key);
			el.removeEventListener('click', click, true);
			window.removeEventListener('mousemove', mm);
			window.removeEventListener('mouseup', mu);
		};
	}, []);
	const link = (u: string) => (e: React.MouseEvent) => openInBrowser(e as never, u);
	return (
		<div className="gwo">
			<div className="gw-sf gwo-top">
				<span className="gwo-logo" aria-hidden="true"><BrandLogo /></span>
				<div>
					<h2>Steam Nativefier</h2>
					<p>Version {PLUGIN_VERSION}, by DatBoi302{emu ? ` · emulator ${emu}` : ''}. Makes every game feel like a Steam game.</p>
					<div className="gwo-b">
						<button type="button" className="gs-btn" onClick={link(REPO)}>GitHub</button>
						<button type="button" className="gs-btn" onClick={link(REPO + '/releases')}>Release notes</button>
						<button type="button" className="gs-btn" onClick={link(REPO + '/issues')}>Report a bug</button>
						<button type="button" className="gs-btn gh" onClick={() => openSetupWindow()}>Run the first setup again</button>
					</div>
				</div>
			</div>
			<section className="gwe-sec">
				<h3>Artwork in this window</h3>
				<div className="gw-sf gwo-art">
					<div className="gwo-hero">
						{id ? <Img src={hero(id, 'png')} fallback={hero(id, 'jpg')} /> : null}
						{id ? <img className="gwo-lg" src={logo(id)} alt="" draggable={false} /> : null}
					</div>
					<div className="gwo-bar">
						<Seg opts={[{ v: 'random', l: 'Random' }, { v: 'one', l: 'One game' }]} value={mode} onChange={(v) => (v === 'random' ? (setPick(0), bump((n) => n + 1)) : id && (setPick(id), bump((n) => n + 1)))} label="Which game" />
						<span className="gwo-note">{mode === 'one' ? `Always ${(name ?? 'this game').replace(/\.+$/, '')}.` : 'A different game each time this window opens, the same on every page.'}</span>
						<i className="gs-sp" />
						<div className="gs-search gwe-q"><input value={q} placeholder="Search your library" onChange={(e) => setQ(e.target.value)} /></div>
						<button type="button" className="gs-btn gh" onClick={() => void choose(0)} disabled={mode === 'one'}>Another game</button>
					</div>
					<div className="gwo-strip" ref={strip} role="listbox" aria-label="Games with pictures">
						{list.map((g) => (
							<button key={g.appid} type="button" className={g.appid === pick ? 'on' : ''} aria-pressed={g.appid === pick} title={g.name} onClick={() => (setPick(g.appid), bump((n) => n + 1))}>
								<Img src={coverOf(g.appid)} fallback={coverOf(g.appid).replace(/p\.png$/, 'p.jpg')} />
							</button>
						))}
						{!list.length && <span className="gwo-note">No game matches that.</span>}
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
