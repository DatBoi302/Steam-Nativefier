import { useEffect, useMemo, useState } from 'react';
import { breaks } from './diag/breaks';
import { gamesWithPictures, useExampleGame } from './exampleGame';
import { GamePic } from './gamePic';
import { gameKind, KIND_NAMES, onKindsChanged, type GameKind } from './gameType';
import { loadImportRecords } from './importer';
import { bytesText } from './installPlaces';
import { gameLabel, getOverride, isShortcutApp, onMatchesChanged } from './matchStore';
import { bannerMostPlayed } from './prefs';
import { Seg } from './settingsKit';
import { Glyph, KIND_COLOR } from './storeGlyphs';

/**
 * The banner of the Overview: the whole library in numbers, Steam and every other store. Only reads what Steam already holds in memory.
 */

type Store = 'steam' | GameKind;
const ORDER: Store[] = ['steam', 'standalone', 'gog', 'epic', 'itch', 'xbox'];
const COLOR: Record<Store, string> = { ...KIND_COLOR, steam: '#66c0f4' };
const NAME: Record<Store, string> = { ...KIND_NAMES, steam: 'Steam' };
const GAME = 1;
const SHORTCUT = 1073741824;

type Played = { id: number; name: string; store: Store; min: number };
export type Library = { games: number; min: number; recent: number; installed: number; bytes: number; never: number; perfect: number; ach: number; by: Record<Store, { n: number; min: number }>; ever: Played[]; lately: Played[] };

const G = globalThis as any;
const topOf = (l: Played[]): Played[] => l.filter((x) => x.min > 0).sort((a, b) => b.min - a.min).slice(0, 5);

export function readLibrary(): Library {
	const by = Object.fromEntries(ORDER.map((k) => [k, { n: 0, min: 0 }])) as Library['by'];
	const l: Library = { games: 0, min: 0, recent: 0, installed: 0, bytes: 0, never: 0, perfect: 0, ach: 0, by, ever: [], lately: [] };
	const ever: Played[] = [];
	const lately: Played[] = [];
	try {
		for (const a of G.appStore?.allApps ?? []) {
			if (a.app_type !== GAME && a.app_type !== SHORTCUT) continue;
			const id = a.appid >>> 0;
			const store: Store = a.app_type === GAME ? 'steam' : gameKind(id);
			const min = Number(a.minutes_playtime_forever) || 0;
			const two = Number(a.minutes_playtime_last_two_weeks) || 0;
			l.games++;
			l.min += min;
			l.recent += two;
			if (a.installed) {
				l.installed++;
				if (store === 'steam') l.bytes += Number(a.size_on_disk) || 0; // Steam knows no size of the others
			}
			if (!min && !a.rt_last_time_played) l.never++;
			by[store].n++;
			by[store].min += min;
			const p = { id, name: String(a.display_name), store };
			ever.push({ ...p, min });
			lately.push({ ...p, min: two });
		}
		for (const v of G.appAchievementProgressCache?.m_achievementProgress?.mapCache?.values?.() ?? []) {
			l.ach += Number(v?.unlocked) || 0;
			if (v?.all_unlocked && v.total > 0) l.perfect++;
		}
	} catch {
		/* Steam is still loading: what was counted so far */
	}
	l.ever = topOf(ever);
	l.lately = topOf(lately);
	return l;
}

const num = (n: number): string => n.toLocaleString();
export const hours = (min: number): string => (min >= 600 ? `${num(Math.round(min / 60))} h` : min >= 60 ? `${(min / 60).toFixed(1)} h` : `${min} min`);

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
	const [lately, setLately] = useState(false);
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
	const top = lately && l.lately.length ? l.lately : l.ever;
	const first = top[0];
	// another game each time the window opens, like the other pages; the most played one when About says so or no game has pictures of its own
	const example = useExampleGame();
	const same = bannerMostPlayed.get() || !gamesWithPictures().length;
	const bg = same ? first?.id ?? 0 : example;
	const real = isShortcutApp(bg) ? getOverride(bg) ?? 0 : bg;
	return (
		<div className="gw-hero gwk-lib" style={breaks.homegrow ? { height: 640 } : undefined}>
			{bg > 0 && (
				<div className="gwk-bg" key={bg} aria-hidden="true">
					<GamePic appid={isShortcutApp(bg) ? bg : 0} real={real} kind="hero" />
				</div>
			)}
			<div className="gwk-l">
				<h2>
					{num(l.games)} <span>{l.games === 1 ? 'Game' : 'Games'} In Your Library</span>
				</h2>
				<div className="gwk-stats">
					<Stat n={hours(l.min)} l="Played" s={l.recent ? `${hours(l.recent)} in two weeks` : undefined} />
					<Stat n={num(l.installed)} l="Installed" s={l.bytes ? `Steam’s take ${bytesText(l.bytes)}` : undefined} />
					<Stat n={num(l.never)} l="Never Played" s={l.games ? `${Math.round((l.never / l.games) * 100)} % of all` : undefined} />
					{l.ach > 0 && <Stat n={num(l.ach)} l="Steam Achievements" s={`${num(l.perfect)} perfect ${l.perfect === 1 ? 'game' : 'games'}`} />}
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
			{first && (
				<div className="gwk-top">
					<div className="gwk-toph">
						<h3>Most Played</h3>
						{l.lately.length > 0 && <Seg view label="Most played" value={lately ? 'two' : 'all'} onChange={(v) => setLately(v === 'two')} opts={[{ v: 'all', l: 'All Time' }, { v: 'two', l: 'Two Weeks' }]} />}
					</div>
					<ol>
						{top.map((g, i) => (
							<li key={i} style={{ ['--c' as string]: COLOR[g.store], ['--w' as string]: `${Math.max(2, (g.min / first.min) * 100)}%` }}>
								<Glyph k={g.store} size={14} />
								<span>{isShortcutApp(g.id) ? gameLabel(g.id, getOverride(g.id) ?? 0) : g.name}</span>
								<b>{hours(g.min)}</b>
								<i />
							</li>
						))}
					</ol>
				</div>
			)}
		</div>
	);
}
