import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { builtinLabel } from './builtinSounds';
import { Img, coverOf } from './coverFan';
import { lastKept, squareLook, squareOf, squareTip } from './diag/last';
import { CHECKS, lastRun } from './diag/runner';
import { isRunActive } from './diag/sandbox';
import { gamesWithPictures, storeGames, useExampleGame } from './exampleGame';
import { lastImportScan } from './importer';
import { getOverride } from './matchStore';
import { playChoice } from './notifySound';
import { heroUrl, logoUrl, LitPane, rv } from './pictures';
import { peaksOf } from './pictures3';
import { usePrefTick } from './prefBus';
import { useUi } from './settingsKit';
import { Glyph, KIND_COLOR } from './storeGlyphs';
import type { GameKind } from './gameType';

/**
 * Round 3b: the pictures beside the settings, ported from the concept (vis.js + style.css) and drawn from real values.
 * Art and names come from the games of the owner's own library that have pictures; wording that is no data (a history of
 * pages, an achievement name) is the concept's neutral example.
 */

const cover = (id: number) => <Img src={coverOf(id)} fallback={coverOf(id).replace(/p\.png$/, 'p.jpg')} />;
const lib = (n: number, skip = 0): { appid: number; name: string }[] => {
	const all = gamesWithPictures();
	if (!all.length) return [];
	return Array.from({ length: n }, (_, i) => all[(i + skip) % all.length]);
};
const hero = (id: number | null): CSSProperties => ({ backgroundImage: id ? `url(${heroUrl(id, 'png')}), url(${heroUrl(id, 'jpg')})` : undefined });
const Ic = ({ d, c = '' }: { d: string; c?: string }) => (
	<svg className={`gwv-i ${c}`} viewBox="0 0 24 24" aria-hidden="true">
		<path d={d} />
	</svg>
);
const CHECK = 'm5 12.500 4.500 4.500L19 7.500';
const SPK = 'M4 9v6h4l5 4V5L8 9zM16.500 9a4 4 0 0 1 0 6M19 6.500a8 8 0 0 1 0 11';

/** Little store marks: the plugin's own store glyphs. */
const STORE: Record<string, string> = { epic: 'Epic Games', gog: 'GOG', itch: 'itch.io', steam: 'Steam' };
const Logo = ({ k }: { k: string }) => (
	<span className="gwv-lg" style={{ color: k === 'steam' ? '#9fb6cc' : KIND_COLOR[k as GameKind] }} aria-hidden="true">
		<Glyph k={k} size={14} />
	</span>
);

const Chips = ({ f, steam, non }: { f: string; steam: boolean; non: boolean }) => (
	<div className="gwv-whp" data-f={f}>
		<span className={steam ? 'on' : ''}>
			<Logo k="steam" />
			Steam games
		</span>
		<span className={non ? 'on' : ''}>
			<Logo k="standalone" />
			Non-Steam games
		</span>
	</div>
);
/** Which games a scope row applies to ('steam' | 'ns' | 'all' in whatever spelling the row uses). */
const scopeOf = (id: string): { steam: boolean; non: boolean } => {
	const w = String(rv(id, 'all')).toLowerCase();
	if (w === 'all' || w === '') return { steam: true, non: true };
	return { steam: w === 'steam', non: /^(ns|non|standalone)/.test(w) };
};

// ---- Steam's menus ---------------------------------------------------------------------------------------------------------

const Li = ({ children, f, on = true }: { children: ReactNode; f?: string; on?: boolean }) =>
	on ? (
		<li className={f ? 'n' : ''} data-f={f}>
			{children}
		</li>
	) : null;

export function MenusAside() {
	usePrefTick();
	const games = lib(22);
	const [spin, setSpin] = useState(14);
	const roll = () => setSpin((o) => {
		let n = o;
		while (Math.abs(n - o) < 4) n = 3 + Math.floor(Math.random() * 16);
		return n;
	});
	return (
		<LitPane k="menus" cap="Steam’s menus. The marked entries come from this plugin.">
			<div className="gwv-menus">
				<div>
					<h4>Steam</h4>
					<ul>
						<Li f="mNativefier" on={rv('mNativefier', true)}>Steam Nativefier</Li>
						<Li>Settings</Li>
						<Li f="mDl" on={rv('mDl', true)}>Pause downloads</Li>
						<Li f="mRestart" on={rv('mRestart', true)}>Restart Steam</Li>
						<Li f="mRestart" on={rv('mRestart', true)}>Reload UI</Li>
						<Li f="devRestart" on={rv('mRestart', true) && rv('devRestart', true)}>Restart in Dev Mode</Li>
						<Li>Exit</Li>
					</ul>
				</div>
				<div>
					<h4>Store</h4>
					<ul>
						<Li>Discovery Queue</Li>
						<Li>Wishlist</Li>
						<Li f="mStore" on={rv('mStore', true)}>Plugins & Themes</Li>
						<Li f="mStore" on={rv('mStore', true)}>Free Games</Li>
						<Li f="mShops" on={rv('mShops', true)}>Epic Games</Li>
						<Li f="mShops" on={rv('mShops', true)}>GOG</Li>
						<Li f="mShops" on={rv('mShops', true)}>itch.io</Li>
					</ul>
				</div>
				<div>
					<h4>Library</h4>
					<ul>
						<Li>Home</Li>
						<Li>Collections</Li>
						<li className={rv('mRandom', true) ? 'n spin' : ''} data-f="mRandom mFrom" onClick={rv('mRandom', true) ? roll : undefined} style={rv('mRandom', true) ? undefined : { display: 'none' }}>
							Random game
						</li>
						<Li>Downloads</Li>
					</ul>
				</div>
				<div>
					<h4>On a game</h4>
					<ul>
						<Li>Play</Li>
						<Li>Manage</Li>
						<Li f="saveMenu" on={rv('saveMenu', true)}>Open save location</Li>
						<Li>Properties…</Li>
					</ul>
				</div>
			</div>
			{rv('mRandom', true) && games.length > 0 && (
				<button type="button" className="gwv-reel" data-f="mRandom mFrom" onClick={roll} aria-label="Pick a random game">
					<span style={{ translate: `calc(${-spin} * 70px)` }}>
						{games.map((g, i) => (
							<span key={i} className={i === spin ? 'on' : ''}>
								{cover(g.appid)}
							</span>
						))}
					</span>
					<em>
						<Ic d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5" />
						Try it
					</em>
				</button>
			)}
		</LitPane>
	);
}

// ---- the store browser's address bar ---------------------------------------------------------------------------------------

const HIST: [string, string, string, boolean][] = [
	['steam', 'Mini Motorways', 'store.steampowered.com', false],
	['gog', 'Shadow Warrior 2', 'gog.com', false],
	['itch', 'Apartment №202', 'itch.io', true],
	['epic', 'Free games', 'store.epicgames.com', true],
	['itch', 'Top rated games', 'itch.io', true],
];
const Mouse = ({ right, text }: { right: boolean; text: string }) => (
	<div className="gwv-mou" data-f="bClick bhClick">
		<svg viewBox="0 0 34 46" aria-hidden="true">
			<rect x="3" y="3" width="28" height="40" rx="14" />
			<path className="f" d={right ? 'M18 4a13 13 0 0 1 12 13v3H18z' : 'M16 4A13 13 0 0 0 4 17v3h12z'} />
			<path d="M17 3v17M3.500 20h27" />
		</svg>
		<span>
			<small>{right ? 'Right' : 'Left'} click</small>
			<b>{text}</b>
		</span>
	</div>
);

export function AddrAside() {
	usePrefTick();
	const id = useExampleGame();
	const on = rv('bhOn', true);
	const keep = rv('bhKeep', true);
	const copyLeft = String(rv('bhClick', 'copy')).toLowerCase().includes('copy');
	const [open, setOpen] = useState(true);
	const [copied, setCopied] = useState(false);
	const t = useRef(0);
	useEffect(() => () => window.clearTimeout(t.current), []);
	const click = (right: boolean) => {
		if (!on) return;
		if (copyLeft !== right) {
			setCopied(true);
			window.clearTimeout(t.current);
			t.current = window.setTimeout(() => setCopied(false), 1400);
		} else setOpen((o) => !o);
	};
	const rows = HIST.filter((h) => keep || !h[3]);
	const row = (h: (typeof HIST)[number]) => (
		<div className="gwv-hr" key={h[1]}>
			<Logo k={h[0]} />
			<b>{h[1]}</b>
			<small>{h[2]}</small>
		</div>
	);
	return (
		<LitPane k="addr" cap="Try it: click the address with either mouse button.">
			<div className="gwv-brw">
				<div className="gwv-adr">
					<span>‹</span>
					<span>›</span>
					<button type="button" onClick={() => click(false)} onContextMenu={(e) => { e.preventDefault(); click(true); }}>
						<Logo k="steam" />
						store.steampowered.com/app/1127500
					</button>
				</div>
				<div className="gwv-pgx" style={hero(id)} />
				{copied && (
					<div className="gwv-cpd">
						<Ic d={CHECK} />
						Link copied
					</div>
				)}
				{on && open && (
					<div className="gwv-hst" data-f="bhOn">
						{rows.filter((h) => !h[3]).map(row)}
						{keep && (
							<>
								<p data-f="bhKeep">Before Steam restarted</p>
								<div data-f="bhKeep">{rows.filter((h) => h[3]).map(row)}</div>
							</>
						)}
					</div>
				)}
			</div>
			{on && (
				<div className="gwv-mous">
					<Mouse right={false} text={copyLeft ? 'Copy link' : 'Show history'} />
					<Mouse right={true} text={copyLeft ? 'Show history' : 'Copy link'} />
				</div>
			)}
		</LitPane>
	);
}

// ---- launch options --------------------------------------------------------------------------------------------------------

export function LaunchAside() {
	usePrefTick();
	const id = useExampleGame();
	const t = String(rv('loOpts', '')).trim().split(/\s+/).filter(Boolean);
	const windowed = t.includes('-windowed') || t.includes('--windowed') || (t[t.indexOf('-screen-fullscreen') + 1] === '0' && t.includes('-screen-fullscreen'));
	const border = t.includes('-popupwindow') || t.includes('-noborder');
	const m = t.includes('-monitor') ? Number(t[t.indexOf('-monitor') + 1]) || 1 : 1;
	const ask = rv('loAccept', true);
	const w = scopeOf('loWhich');
	const mode = border ? 'b' : windowed ? 'w' : 'f';
	const name = gamesWithPictures().find((x) => x.appid === id)?.name ?? 'The game';
	return (
		<LitPane k="launch" cap="What every game gets when it starts.">
			<div className="gwv-dsk" data-f="loChips loOpts">
				{[1, 2, 3].map((i) => (
					<div key={i} className={`gwv-mon${i === m ? ' on' : ''}`}>
						<div>
							{i === m ? (
								<div className={`gwv-gw ${mode}`} style={hero(id)}>
									{mode === 'w' && <s />}
									{id ? <img src={logoUrl(id)} alt="" draggable={false} /> : null}
								</div>
							) : (
								<span>{i}</span>
							)}
						</div>
					</div>
				))}
			</div>
			<div className="gwv-cmd" data-f="loOpts loChips">
				<span>Game.exe</span>
				{t.map((x, i) => (
					<b key={i}>{x.replace(/[<&]/g, '')}</b>
				))}
				{!t.length && <i>nothing added</i>}
			</div>
			<Chips f="loWhich" steam={w.steam} non={w.non} />
			<div className={`gwv-ask${ask ? ' auto' : ''}`} data-f="loAccept">
				<div className="gwv-dlg">
					<b>Allow game launch?</b>
					<p>{name} starts with custom arguments.</p>
					<div>
						<u className={ask ? 'hit' : ''}>
							Continue
							{ask && (
								<svg className="gwv-curs" viewBox="0 0 24 24" aria-hidden="true">
									<path d="M5 2l14 11-6.200.8 3.600 7-3 1.500-3.500-7L5 19.500z" />
								</svg>
							)}
						</u>
						<u>Cancel</u>
					</div>
				</div>
				<p>{ask ? <><Ic d={CHECK} />Pressed for you</> : 'Waits for you, every launch'}</p>
			</div>
		</LitPane>
	);
}

// ---- pop-ups: in the game, and after it ------------------------------------------------------------------------------------

const Toast = ({ t, n, kind = '', f, art }: { t: string; n: string; kind?: string; f?: string; art?: ReactNode }) => (
	<div className={`gwv-toast ${kind}`} data-f={f}>
		{art ?? <i className={kind} />}
		<div>
			<small>{t}</small>
			<b>{n}</b>
		</div>
	</div>
);

export function ToastAside() {
	usePrefTick();
	const id = useExampleGame();
	const ach = rv('toast', true);
	const now = !/wait/i.test(String(rv('fs', 'now')));
	const steamFs = rv('steamFs', false);
	const games = lib(12, 5);
	const unlock = ach ? <Toast t="Achievement unlocked" n="Night shift" f="toast fs" /> : null;
	return (
		<LitPane k="full" cap={ach && !now ? 'You hear it at once and see it later.' : 'Pop-ups come while you play.'}>
			<div className="gwv-scs">
				<figure>
					<div className="gwv-mon on big">
						<div style={hero(id)}>
							<div className="gwv-tsk">
								{steamFs && <Toast t="A friend is playing" n="Mini Motorways" kind="fr" f="steamFs" art={games[0] ? cover(games[0].appid) : undefined} />}
								{now && unlock}
							</div>
							{ach && (
								<span className="gwv-spk" data-f="toast">
									<Ic d={SPK} />
								</span>
							)}
						</div>
					</div>
					<figcaption>While you play</figcaption>
				</figure>
				<figure>
					<div className="gwv-mon on big">
						<div className="gwv-lbr">
							{games.map((g, i) => (
								<span key={i}>{cover(g.appid)}</span>
							))}
							<div className="gwv-tsk">{!now && unlock}</div>
						</div>
					</div>
					<figcaption>After you close the game</figcaption>
				</figure>
			</div>
		</LitPane>
	);
}

/** Pop-ups and sounds share a page: the picture follows the settings under the pointer. Both keep their place, so nothing moves. */
export function NotifAside() {
	const el = useRef<HTMLDivElement>(null);
	const [pop, setPop] = useState(false);
	useEffect(() => {
		const box = el.current?.closest('.gw-pv');
		const over = (e: Event): void => {
			const c = (e.target as Element).closest?.('[data-c]')?.getAttribute('data-c');
			if (c) setPop(c === 'tAch');
		};
		box?.addEventListener('pointerover', over);
		return () => box?.removeEventListener('pointerover', over);
	}, []);
	return (
		<div className="gwv-two" ref={el}>
			<div className={pop ? 'off' : ''} data-two="sound">
				<SoundAside />
			</div>
			<div className={pop ? '' : 'off'} data-two="pop">
				<ToastAside />
			</div>
		</div>
	);
}

// ---- sounds: the plugin's own sounds, drawn and played -----------------------------------------------------------------------

const nameOf = (path: string): string => (path === 'native' || path === 'steam' ? 'Steam’s own' : path === 'none' ? 'Silent' : builtinLabel(path) ?? (path.split(/[\\/]/).pop() ?? path).replace(/\.[a-z0-9]+$/i, ''));

function WaveBars({ path, vol }: { path: string; vol: number }) {
	const [p, setP] = useState<number[] | null>(null);
	useEffect(() => {
		let dead = false;
		setP(null);
		if (path && path !== 'native' && path !== 'steam' && path !== 'none') void peaksOf(path).then((v) => !dead && setP(v));
		return () => void (dead = true);
	}, [path]);
	const mute = !p;
	const bars = p ?? Array.from({ length: 36 }, () => 0.06);
	return (
		<svg className={`gwv-wv${mute ? ' mute' : ''}`} viewBox={`0 0 ${bars.length * 4} 32`} preserveAspectRatio="none" aria-hidden="true" style={{ scale: `1 ${0.15 + (vol / 100) * 0.85}` }}>
			{bars.map((v, i) => {
				const h = Math.max(0.07, Math.pow(v, 0.7));
				return <rect key={i} x={i * 4} y={16 - h * 15} width="2.4" height={h * 30} rx="1.2" />;
			})}
		</svg>
	);
}

export function SoundAside() {
	usePrefTick();
	const id = useExampleGame();
	const games = lib(3, 2);
	const epicG = storeGames('epic', 1)[0];
	const vol = Number(rv('vol', 70)) || 0;
	const sel = useUi().scope('sAch', 'ns');
	const kind = sel === 'steam' ? 'steam' : 'ns';
	const w = { steam: sel === 'steam' || sel === 'all', non: sel === 'ns' || sel === 'all' };
	const rk = (id: string, d: string) => String(rv(id, d, kind));
	const unlock = rk('snd', 'native');
	const same = (v: string, base: string) => (v === 'same' ? base : v);
	const rare = same(rk('sndRare', 'same'), unlock);
	const ultra = same(rk('sndUltra', 'same'), rare);
	const free = same(rk('freeSnd', 'native'), unlock);
	const other = same(rk('otherSnd', 'native'), unlock);
	const [playing, setPlaying] = useState('');
	const stop = useRef(0);
	useEffect(() => () => window.clearTimeout(stop.current), []);
	const list: [string, string, string, string, string, string, string][] = [
		['unlock', 'Achievement unlocked', 'Night shift', '', '12 % of players', unlock, 'snd'],
		['rare', 'Rare achievement', 'Hundred boxes', 'ra', '6 % of players', rare, 'sndRare'],
		['ultra', 'Ultra rare achievement', 'No brakes', 'ul', '0.8 % of players', ultra, 'sndUltra'],
		['free', epicG ? 'Free on Epic Games' : 'A free game', epicG?.name ?? 'A free game', 'fre', '', free, 'freeSnd'],
		['other', 'Download complete', games[1]?.name ?? 'A download', 'ot', '', other, 'otherSnd'],
	];
	const play = (k: string, path: string) => {
		void playChoice(path);
		setPlaying(k);
		window.clearTimeout(stop.current);
		stop.current = window.setTimeout(() => setPlaying(''), 1600);
	};
	return (
		<LitPane k="sound" cap="Click one to hear it. A sound that is Steam’s own has no picture.">
			<div className="gwv-sdp" style={hero(id)}>
				<Chips f="snd" steam={w.steam} non={w.non} />
				{list.map(([k, t, n, c, p, path, f]) => (
					<button type="button" key={k} className={`gwv-toast st ${c}${playing === k ? ' playing' : ''}`} data-f={f} onClick={() => play(k, path)}>
						<i className={c}>
							{c === 'fre' ? (epicG ? cover(epicG.appid) : null) : c === 'ot' && games[1] ? cover(games[1].appid) : null}
						</i>
						<span>
							<small>
								{t}
								{p ? ', ' + p : ''}
							</small>
							<b>{n}</b>
						</span>
						<em>{nameOf(path)}</em>
						<WaveBars path={path} vol={vol} />
					</button>
				))}
			</div>
		</LitPane>
	);
}

// ---- when games are added --------------------------------------------------------------------------------------------------

export function AddedAside() {
	usePrefTick();
	const id = useExampleGame();
	const coll = rv('importCol', true);
	const tell = rv('importNotify', true);
	const auto = rv('importAuto', false);
	const shelves = (['epic', 'gog', 'itch'] as const).map((k) => [k, storeGames(k, k === 'itch' ? 4 : 5)] as const).filter(([, l]) => l.length > 0).slice(0, 2);
	const all = shelves.flatMap(([, l]) => l);
	// the toast names a real Epic game of the library that is not installed here; without one it stays neutral
	const owed = (lastImportScan()?.games ?? []).find((x) => x.store === 'epic' && !x.imported && x.title);
	const first = shelves[0]?.[0] ?? 'epic';
	const one = (x: { appid: number }, i: number) => <span key={i}>{cover(x.appid)}</span>;
	const fresh = (
		<span className="nw2" key="new" data-f="importAuto">
			<span style={hero(id)} />
			<em>NEW</em>
		</span>
	);
	if (!shelves.length)
		return (
			<LitPane k="added" cap="Your library when a store has something new. No game of a store is in it yet.">
				<div className="gwv-adp" />
			</LitPane>
		);
	return (
		<LitPane k="added" cap="Your library when a store has something new.">
			<div className="gwv-adp">
				<div className={`gwv-shv${coll ? '' : ' one'}`} data-f="importCol">
					{coll ? (
						shelves.map(([k, list]) => (
							<section key={k}>
								<h4>
									<Logo k={k} />
									{STORE[k]}
									<small>{list.length + (k === first && auto ? 1 : 0)}</small>
								</h4>
								<div>
									{k === first && auto && fresh}
									{list.map(one)}
								</div>
							</section>
						))
					) : (
						<section>
							<h4>
								Uncategorised<small>{all.length + (auto ? 1 : 0)}</small>
							</h4>
							<div>
								{auto && fresh}
								{all.map(one)}
							</div>
						</section>
					)}
				</div>
				{tell && (
					<div className="gwv-tst" data-f="importNotify importAuto">
						<span className="gwv-th" style={owed?.cover ? { backgroundImage: `url(${owed.cover})` } : undefined} />
						<div>
							<small>
								{owed && <Logo k="epic" />}
								{owed ? 'New on Epic Games' : 'New in your library'}
							</small>
							<b>{owed?.title ?? 'A new game'}</b>
						</div>
						{auto ? (
							<span className="gwv-ok">
								<Ic d={CHECK} />
								Added
							</span>
						) : (
							<u>Add</u>
						)}
					</div>
				)}
			</div>
		</LitPane>
	);
}

/** What the plugin really knows about a game: the release year of the Steam game it is matched to. Nothing known = no line. */
const facts = (appid: number): [string, string][] => {
	try {
		const real = getOverride(appid) ?? 0;
		const ov = real ? (globalThis as any).appStore?.GetAppOverviewByAppID?.(real) : null;
		const t = Number(ov?.rt_original_release_date ?? 0);
		return t > 0 ? [['Released', String(new Date(t * 1000).getFullYear())]] : [];
	} catch {
		return [];
	}
};

// ---- Steam's library list --------------------------------------------------------------------------------------------------

export function ListAside() {
	usePrefTick();
	const miss = rv('missing', true);
	const icons = rv('icons', true);
	const sortNew = rv('sortNew', true);
	const look = rv('storeLookup', true);
	const tags = rv('tags', true);
	const all = lib(8);
	const rows = all.map((g, i) => ({ g, ren: i === 3 ? 'start.exe' : '', gone: i === 4 }));
	rows.sort((a, b) => (sortNew ? a.g.name : a.ren || a.g.name).localeCompare(sortNew ? b.g.name : b.ren || b.g.name));
	const pick = tags ? all.slice(0, 6) : [];
	const sel = all[2];
	return (
		<LitPane k="list" cap="A piece of your Steam library.">
			<div className="gwv-lbx">
				<ul>
					{rows.map(({ g, ren, gone }) => (
						<li key={g.appid} className={gone && miss ? 'un' : ''} data-f={`${ren ? 'sortNew ' : ''}${gone ? 'missing icons' : ''}`}>
							{gone && !icons ? <i className="gwv-noic" /> : cover(g.appid)}
							<span>{g.name}</span>
							{ren && !sortNew && <em>sorted as “{ren}”</em>}
							{gone && <em>{miss ? 'not installed' : 'files are gone'}</em>}
						</li>
					))}
				</ul>
				<div>
					<div className="gwv-flt" data-f="tags">
						<span>
							<Ic d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.300-4.300" />
							Feature: Single-player
						</span>
						<small>{tags ? `${pick.length} of your games` : 'None of your games'}</small>
					</div>
					<div className="gwv-lgr" data-f="tags">
						{pick.map((g, i) => (
							<span key={i}>{cover(g.appid)}</span>
						))}
						{!pick.length && <p>Steam can not filter games it knows nothing about.</p>}
					</div>
					{sel && (
						<div className="gwv-ldt" data-f="storeLookup">
							{cover(sel.appid)}
							<div>
								<b>{sel.name}</b>
								{(look ? facts(sel.appid) : [['Developer', ''], ['Released', '']]).map(([a, b]) => (
									<p key={a}>
										<small>{a}</small>
										{b ? <span>{b}</span> : <i className="gwv-ml" />}
									</p>
								))}
							</div>
						</div>
					)}
				</div>
			</div>
		</LitPane>
	);
}

// ---- diagnostics: one square per check -------------------------------------------------------------------------------------

export function DiagAside() {
	const [, bump] = useState(0);
	useEffect(() => {
		const t = window.setInterval(() => bump((n) => n + 1), 500);
		return () => window.clearInterval(t);
	}, []);
	const out = lastRun.out;
	const [kept] = useState(lastKept);
	const live = out.length > 0;
	const list = live ? out.map(squareOf) : kept?.list ?? [];
	const running = live && isRunActive();
	const tot = running || !list.length ? Math.max(CHECKS.filter((c) => !c.dev).length, list.length) : list.length;
	const look = list.filter((q) => q.s === 'W' || q.s === 'F');
	const pass = list.filter((q) => q.s === 'P').length;
	const cap = running
		? 'Trying every feature once.'
		: live
			? 'The newest run in this session. Point at a square to see what it is.'
			: kept
				? `Your last run, ${new Date(kept.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. Point at a square to see what it is.`
				: 'Nothing checked yet on this PC. Press Run diagnostics.';
	return (
		<LitPane k="diag" cap={cap}>
			<div className="gwv-dgp">
				<div className="gwv-dgh">
					<b>{list.length ? pass : tot}</b>
					<span>{running ? 'passed so far' : list.length ? 'checks pass' : 'checks, none run yet'}</span>
					<span className="sp" />
					{look.length > 0 && !running && (
						<span className={`wa${look.some((q) => q.s === 'F') ? ' f' : ''}`} title={look.slice(0, 6).map(squareTip).filter(Boolean).join('\n\n') || undefined}>
							<Ic d="M12 3 2 20h20zM12 10v5M12 17.500h.01" />
							{look.length} to look at
						</span>
					)}
				</div>
				<div className="gwv-dgg" data-f="diagRun">
					{Array.from({ length: tot }, (_, i) => (
						<i key={i} className={list[i] ? squareLook(list[i]) : ''} title={list[i] ? squareTip(list[i]) : undefined} />
					))}
				</div>
			</div>
		</LitPane>
	);
}
