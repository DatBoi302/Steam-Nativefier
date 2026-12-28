import { useEffect, useMemo, useState } from 'react';
import { type Drive, type DiskGame, type Part, PARTS, useDrives } from './drives';
import { breaks } from './diag/breaks';
import { GamePic } from './gamePic';
import { KIND_NAMES } from './gameType';
import { onImportChange } from './importer';
import { autoDownloadFolder } from './itchInstall';
import { bytesText } from './installPlaces';
import { getOverride, isShortcutApp } from './matchStore';
import { LitPane } from './pictures';
import { getDownloadFolder, getImportFolders, getInstallLocations } from './prefs';
import { usePrefTick } from './prefBus';
import { SubHead } from './settingsGroup';
import { careState, onCare } from './storeUpdates';
import { Glyph, KIND_COLOR } from './storeGlyphs';
import { Sym } from './symbols';
import { UpdatesList } from './updatesList';

/** Settings > Installs & Updates: the picture beside the settings (what is on each drive) and the page behind "Game updates". */

const COLOR: Record<Part, string> = { ...KIND_COLOR, steam: '#66c0f4', other: 'color-mix(in srgb, currentColor 26%, transparent)' };
const NAME: Record<Part, string> = { ...KIND_NAMES, steam: 'Steam', other: 'Other Files' };

type Slice = { part: Part; from: number; share: number };
/** Where each part of the ring starts and how much of it it takes, in percent. A part that is there is never too thin to see. */
export function slices(d: Drive): Slice[] {
	const parts = PARTS.filter((p) => d.by[p].bytes > 0);
	const used = parts.map((p) => Math.max(0.8, (d.by[p].bytes / d.total) * 100));
	const fit = Math.min(1, 100 / Math.max(1, used.reduce((a, b) => a + b, 0)));
	let from = 0;
	return parts.map((part, i) => {
		const s = { part, from, share: used[i] * fit };
		from += s.share;
		return s;
	});
}

function Ring({ d, lit, onLit, thick = 12 }: { d: Drive; lit?: Part | ''; onLit?: (p: Part | '') => void; thick?: number }) {
	const all = slices(d);
	return (
		<svg viewBox="0 0 100 100" aria-hidden="true">
			<circle className="free" cx="50" cy="50" r="42" strokeWidth={thick} />
			{PARTS.map((p) => {
				// every part is always there, so a change slides instead of jumping
				const s = all.find((x) => x.part === p) ?? { from: 100, share: 0 };
				const gap = s.share > 1.6 ? 0.6 : 0;
				return <circle key={p} className={lit && lit !== p ? 'dim' : ''} cx="50" cy="50" r="42" pathLength={100} strokeWidth={thick} style={{ stroke: COLOR[p], strokeDasharray: `${Math.max(0, s.share - gap)} 200`, strokeDashoffset: -s.from, opacity: s.share ? undefined : 0 }} onMouseEnter={onLit && (() => onLit(p))} onMouseLeave={onLit && (() => onLit(''))} />;
			})}
		</svg>
	);
}

const count = (n: number): string => `${n.toLocaleString()} ${n === 1 ? 'game' : 'games'}`;

function Big({ games }: { games: DiskGame[] }) {
	const most = games[0]?.bytes || 1;
	return (
		<ol>
			{games.map((g) => (
				<li key={g.id} style={{ ['--c' as string]: COLOR[g.part], ['--w' as string]: `${Math.max(2, (g.bytes / most) * 100)}%` }}>
					<Glyph k={g.part} size={14} />
					<span>{g.name}</span>
					<b>{bytesText(g.bytes)}</b>
					<i />
				</li>
			))}
		</ol>
	);
}

/** The three largest games of a drive, the largest at the edge. */
const DriveArt = ({ games }: { games: DiskGame[] }) => (
	<span className="gwx-art" aria-hidden="true">
		{!breaks.drivebare &&
			games
				.slice(0, 3)
				.reverse()
				.map((g) => (
					<span key={g.id}>
						<GamePic appid={isShortcutApp(g.id) ? g.id : 0} real={isShortcutApp(g.id) ? getOverride(g.id) ?? 0 : g.id} kind="cover" />
					</span>
				))}
	</span>
);

/** The folder new games go to now. */
export function useTarget(): string {
	usePrefTick();
	const [auto, setAuto] = useState('');
	useEffect(() => void autoDownloadFolder().then(setAuto), []);
	return getDownloadFolder() || auto || getInstallLocations()[0] || '';
}

export function InstallsAside() {
	const target = useTarget();
	const also = useMemo(() => [target, ...getInstallLocations(), ...getImportFolders()].filter(Boolean), [target, getInstallLocations().join(), getImportFolders().join()]); // eslint-disable-line react-hooks/exhaustive-deps
	const drives = useDrives(also);
	const [, tick] = useState(0);
	useEffect(() => onImportChange(() => tick((n) => n + 1)), []);
	const goes = target[0]?.toUpperCase();
	const [picked, setPicked] = useState('');
	useEffect(() => setPicked(''), [goes]); // another folder for new games: its drive comes to the front
	const [lit, setLit] = useState<Part | ''>('');
	const d = drives?.find((x) => x.letter === picked) ?? drives?.find((x) => x.letter === goes) ?? drives?.[0];
	const waiting = drives?.reduce((n, x) => n + x.waiting, 0) ?? 0;
	const shown = d && lit ? { n: bytesText(d.by[lit].bytes), l: NAME[lit] } : d && { n: bytesText(d.free), l: 'Free' };
	return (
		<LitPane k="installs" cap={!drives ? 'Reading your drives…' : waiting ? `Measuring game folders, ${waiting} to go.` : 'Games are measured by the size of their folder.'}>
			<div className="gwx">
				<div className="gwx-drives" role="group" aria-label="Drive">
					{(drives ?? []).slice(0, 5).map((x) => (
						<button type="button" key={x.letter} className={x === d ? 'on' : ''} aria-pressed={x === d} aria-label={`Drive ${x.letter}, ${bytesText(x.free)} free`} onClick={() => setPicked(x.letter)}>
							<DriveArt games={x.top} />
							<span className="ring">
								<Ring d={x} thick={14} />
								<b>{x.letter}:</b>
							</span>
							<span className="w">
								<b>{x.label || `Drive ${x.letter}`}</b>
								<small>{bytesText(x.free)} free</small>
								<small className={`new ${x.letter === goes ? '' : 'no'}`} data-f="instPlaces">
									<Sym name="down" size={12} /> Default
								</small>
							</span>
						</button>
					))}
				</div>
				{d && shown && (
					<div className="gwx-one">
						<div className="gwx-ring">
							<Ring d={d} lit={lit} onLit={setLit} />
							<p>
								<b>{shown.n}</b>
								<span>{shown.l}</span>
							</p>
						</div>
						<ul>
							{PARTS.map((p) => (
								<li key={p} className={`${d.by[p].n || d.by[p].bytes ? '' : 'none'} ${lit === p ? 'on' : ''}`} style={{ ['--c' as string]: COLOR[p] }} onMouseEnter={() => setLit(p)} onMouseLeave={() => setLit('')}>
									<i />
									<b>{NAME[p]}</b>
									<span>{p === 'other' ? '' : count(d.by[p].n)}</span>
									<em>{d.by[p].bytes ? bytesText(d.by[p].bytes) : '–'}</em>
								</li>
							))}
							<li className="sum">
								<i />
								<b>Free</b>
								<span>of {bytesText(d.total)}</span>
								<em>{bytesText(d.free)}</em>
							</li>
						</ul>
					</div>
				)}
				{d && (
					<div className="gwx-big gwk-list">
						<h3>Largest Games On {d.letter}:</h3>
						<Big games={d.top} />
					</div>
				)}
			</div>
		</LitPane>
	);
}

export function UpdatesPage() {
	return (
		<>
			<SubHead title="Game Updates" back="Installs & Updates" />
			<UpdatesList />
		</>
	);
}

/** At the right of the line "Game updates". */
export function UpdatesNow() {
	const [, tick] = useState(0);
	useEffect(() => onCare(() => tick((n) => n + 1)), []);
	const c = careState();
	const n = c.list?.length ?? 0;
	return (
		<span className="gwo-into">
			{n ? <b className="gwx-n">{n} available</b> : c.looking ? 'Looking…' : c.at ? 'Up to date' : 'Not checked yet'}
			<Sym name="right" size={14} />
		</span>
	);
}
