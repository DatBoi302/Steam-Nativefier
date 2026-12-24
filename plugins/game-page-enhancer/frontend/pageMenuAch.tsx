import { useEffect, useState } from 'react';
import { AchIcon, isSecret } from './achievementParts';
import { openAchievementsOverlay } from './achievementsOverlay';
import { openNativeAchievements } from './nativeAchievements';
import { asJson } from './bridge';
import { openFolder, pickFolder } from './backupFolder';
import { achGame, clearAchievementCache, getAchievements, getOverride, sourceOf, type AchievementData } from './matchStore';
import { refreshCurrentPage } from './pageWatcher';
import { getGameToastMode, getToastFsMode, setGameToastMode, type GameToastMode } from './prefs';
import { retroLink } from './retro';
import { RetroCard } from './retroCard';
import { XboxCard } from './xboxCard';
import { isXboxGame } from './xboxLive';
import { refreshAchievementsSection } from './libraryLinks';
import { resolveSteamId3 } from './steamUser';
import { copyKey } from './storeOrigin';
import { renamedTo, originalName } from './renamer';
import { useSlider } from './motion';
import { Fold } from './ui';

/** The Achievements tab of the page menu: Progress (bar, See all, Read again), Where unlocks are read (short path, Change folder, Open, Found), Unlock pop-ups. */

type Loc = { path: string; source: string; earned: number };
const short = (p: string) => {
	const parts = p.replace(/\\/g, '/').split('/').filter(Boolean);
	return parts.length > 3 ? '…\\' + parts.slice(-3).join('\\') : parts.join('\\');
};

export function ProgressCard({ appid, name }: { appid: number; name: string }) {
	const [d, setD] = useState<AchievementData | null>(null);
	const from = achGame(appid);
	const real = from ?? 0;
	const game = retroLink(appid)?.id;
	useEffect(() => {
		let on = true;
		setD(null);
		if (from === undefined) setD({ ok: true, found: false });
		else void getAchievements(real, appid, true).then((x) => on && setD(x));
		return () => {
			on = false;
		};
	}, [from, real, game, appid]);
	const e = d?.earned ?? 0;
	const t = d?.total ?? d?.list?.length ?? 0;
	const list = d?.list ?? [];
	// the last unlocks first, then the ones most players have: what comes next
	const strip = [...list.filter((a) => a.earned).sort((a, b) => (b.time ?? 0) - (a.time ?? 0)), ...list.filter((a) => !a.earned && !isSecret(a)).sort((a, b) => (b.percent ?? 0) - (a.percent ?? 0))].slice(0, 10);
	const open = (): void => {
		if (!d) return;
		void openNativeAchievements(appid, d, real).then((ok): void => {
			if (!ok) openAchievementsOverlay({ data: d, resolved: real, shortcutAppid: appid, gameName: renamedTo(appid) ?? originalName(appid) ?? name });
		});
	};
	return (
		<div className="gm-card">
			<h3>Progress</h3>
			{!d ? (
				<p className="gm-mut">Reading…</p>
			) : !list.length && !d.found ? (
				<p className="gm-mut">No achievements known for this game.</p>
			) : (
				<>
					<div className="gm-big">
						<b>{e}</b>
						<span>{d.partial || !t ? 'unlocked' : `of ${t} unlocked`}</span>
					</div>
					{!d.partial && t > 0 && (
						<div className="gm-bar">
							<i style={{ width: `${(100 * e) / t}%` }} />
						</div>
					)}
						{game && d.path && <p className="gm-mut">{d.path}</p>}
					{strip.length > 0 && (
						<div className="gm-achs" aria-hidden="true">
							{strip.map((a) => (
								<span key={a.id} title={a.name}>
									<AchIcon a={a} size={44} />
								</span>
							))}
						</div>
					)}
				</>
			)}
			<div className="gm-btns">
				{list.length > 0 && (
					<button type="button" className="gm-btn2" onClick={open}>
						See all
					</button>
				)}
				<button
					type="button"
					className="gm-lk"
					onClick={() => {
						clearAchievementCache();
						setD(null);
						void (sourceOf(appid)?.refresh(appid, true).then((news) => news && refreshAchievementsSection()) ?? Promise.resolve()).then(() => (from === undefined ? { ok: true, found: false } : getAchievements(real, appid, true))).then(setD);
					}}
				>
					Read unlocks again
				</button>
			</div>
		</div>
	);
}

/** The second card: where the unlocks come from. A console game's site, or the folder on this PC; a game without a Steam page can only be the former. */
export function SourceCard({ appid, name, onChange }: { appid: number; name: string; onChange: () => void }) {
	const [pick, setPick] = useState(false);
	useEffect(() => setPick(false), [appid]);
	const other = !!getOverride(appid);
	if (isXboxGame(appid)) return <XboxCard appid={appid} onChange={onChange} />;
	if (retroLink(appid) || pick || !other) return <RetroCard appid={appid} name={name} onBack={pick ? () => setPick(false) : undefined} onChange={() => (setPick(false), onChange())} />;
	return <PathCard appid={appid} onConsole={() => setPick(true)} />;
}

export function PathCard({ appid, onConsole }: { appid: number; onConsole?: () => void }) {
	const real = getOverride(appid) ?? 0;
	const [info, setInfo] = useState<AchievementData | undefined>();
	const [path, setPath] = useState('');
	const [locs, setLocs] = useState<Loc[]>([]);
	const [edit, setEdit] = useState(false);
	const [text, setText] = useState('');
	const [msg, setMsg] = useState('');
	useEffect(() => {
		let on = true;
		if (!real) return undefined;
		void getAchievements(real, appid).then((d) => on && setInfo(d));
		void backend.get_achievement_config().then(asJson<{ games?: Record<string, string> }>).then((c) => on && setPath(c.games?.[String(real) + copyKey(appid)] ?? '')).catch(() => undefined);
		void resolveSteamId3().then((id3) => backend.list_achievement_locations(real, appid, id3 ?? '')).then(asJson<{ ok: boolean; items?: Loc[] }>).then((r) => on && setLocs(r.items ?? [])).catch(() => undefined);
		return () => {
			on = false;
		};
	}, [real, appid]);
	if (!real) return null;
	const save = (v: string): void => {
		void resolveSteamId3().then((id3) => backend.set_achievement_path(real, v.trim(), appid, id3 ?? '')).then(() => {
			setPath(v.trim());
			setMsg(v.trim() ? 'Saved.' : 'Back to automatic.');
			setEdit(false);
			clearAchievementCache();
			void getAchievements(real, appid).then(setInfo);
			void refreshCurrentPage();
		});
	};
	const current = path.trim() || info?.path || '';
	const found = !!info?.found;
	const change = async (): Promise<void> => {
		const p = await pickFolder('Where this game keeps its unlocks', current);
		if (p) save(p);
		else setEdit(true);
	};
	return (
		<div className="gm-card">
			<h3>
				Where unlocks are read
				{info && <span className={found ? 'gm-ok' : 'gm-no'}>{found ? '✓ Found' : 'Not found yet'}</span>}
			</h3>
			<p className={current ? 'gm-path' : 'gm-mut'} title={current}>
				{current ? short(current) : info ? 'Nothing found yet. Unlock something in the game, or choose the folder.' : 'Looking…'}
			</p>
			{found && info?.source && <p className="gm-mut">{info.earned} unlocked · {info.source}</p>}
			<div className="gm-btns">
				<button type="button" className="gm-btn2" onClick={() => void change()}>
					Change folder
				</button>
				{current && (
					<button type="button" className="gm-btn2" onClick={() => openFolder(current.replace(/[\\/][^\\/]*\.[a-z0-9]+$/i, ''))}>
						Open
					</button>
				)}
				{path && (
					<button type="button" className="gm-lk" onClick={() => save('')}>
						Back to automatic
					</button>
				)}
				{onConsole && (
					<button type="button" className="gm-lk" title="Show its achievements from RetroAchievements" onClick={onConsole}>
						Console game?
					</button>
				)}
			</div>
			{locs.length > 1 && (
				<div className="gm-locs">
					<p className="gm-mut">{locs.length} saves found. Pick the one to use:</p>
					{locs.map((l) => (
						<button key={l.path} type="button" className={`gm-loc${l.path === current ? ' on' : ''}`} title={l.path} onClick={() => save(l.path)}>
							<span>{short(l.path)}</span>
							<i>{l.earned} unlocked</i>
						</button>
					))}
				</div>
			)}
			<Fold>{edit && (
				<div className="gm-ln ed" style={{ marginTop: 8 }}>
					<input className="gm-in" autoFocus value={text} placeholder="Folder or file path" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save(text)} />
					<button type="button" className="gm-btn2 sm pri" onClick={() => save(text)}>
						Save
					</button>
					<button type="button" className="gm-btn2 sm" onClick={() => setEdit(false)}>
						Cancel
					</button>
				</div>
			)}</Fold>
			{msg && <p className="gm-mut">{msg}</p>}
		</div>
	);
}

export function PopupsCard({ appid }: { appid: number }) {
	const [v, setV] = useState<GameToastMode>(getGameToastMode(appid));
	const { box, bar } = useSlider();
	const now = getToastFsMode() === 'wait' ? 'after the game closes' : 'right away';
	const opts: [GameToastMode, string][] = [['default', 'Default'], ['now', 'Right away'], ['close', 'After closing']];
	return (
		<div className="gm-card">
			<h3>Unlock pop-ups</h3>
			<p className="gm-mut">Some games leave fullscreen when a pop-up shows.</p>
			<div className="gm-seg" role="radiogroup" aria-label="Unlock pop-ups for this game" ref={box}>
				<i className="gm-pill" ref={bar} />
				{opts.map(([k, t]) => (
					<button key={k} type="button" role="radio" aria-checked={v === k} className={v === k ? 'on' : ''} onClick={() => (setGameToastMode(appid, k), setV(k))}>
						{t}
					</button>
				))}
			</div>
			<p className="gm-mut">{v === 'default' ? `Default means ${now}, as set in the settings.` : v === 'now' ? 'This game shows them right away.' : 'This game shows them when it closes.'}</p>
		</div>
	);
}
