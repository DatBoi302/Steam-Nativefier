import { useEffect, useState } from 'react';
import { asJson } from './bridge';
import { openFolder, pickFolder } from './backupFolder';
import { achGame, clearAchievementCache, getAchievements, getOverride, sourceOf, type AchievementData } from './matchStore';
import { refreshCurrentPage } from './pageWatcher';
import { getGameToastMode, getToastFsMode, setGameToastMode, type GameToastMode } from './prefs';
import { retroLink } from './retro';
import { Closing, RetroCard } from './retroCard';
import { XboxCard } from './xboxCard';
import { isXboxGame } from './xboxLive';
import { refreshAchievementsSection } from './libraryLinks';
import { resolveSteamId3 } from './steamUser';
import { copyKey } from './storeOrigin';
import { useSlider } from './motion';
import { Sym } from './symbols';
import { Fold, InfoDot } from './ui';

/** Achievements on the page menu's Game tab: where a game's unlocks come from (its account, a folder, a console game's site), and when the pop-ups show. The list itself is on the page. */

type Loc = { path: string; source: string; earned: number };
const short = (p: string) => {
	const parts = p.replace(/\\/g, '/').split('/').filter(Boolean);
	return parts.length > 3 ? '…\\' + parts.slice(-3).join('\\') : parts.join('\\');
};

/** Reads the unlocks again, now. */
export function ReadAgain({ appid }: { appid: number }) {
	const [busy, setBusy] = useState(false);
	const again = async (): Promise<void> => {
		setBusy(true);
		clearAchievementCache();
		const from = achGame(appid);
		try {
			await sourceOf(appid)?.refresh(appid, true);
			if (from !== undefined) await getAchievements(from, appid, true);
			refreshAchievementsSection();
		} finally {
			setBusy(false);
		}
	};
	return (
		<button type="button" className={`gm-btn2 gm-ico gm-next gm-end${busy ? ' gm-busy' : ''}`} title="Read again" aria-label="Read the unlocks again" disabled={busy} onClick={() => void again().catch(() => undefined)}>
			<Sym name="refresh" size={14} />
		</button>
	);
}

/** Where the unlocks come from. A console game's site, an account, or the folder on this PC; a game without a Steam page can only be a console game. */
export function SourceCard({ appid, name, onChange }: { appid: number; name: string; onChange: () => void }) {
	const [pick, setPick] = useState(false);
	useEffect(() => setPick(false), [appid]);
	const other = !!getOverride(appid);
	if (isXboxGame(appid)) return <XboxCard appid={appid} onChange={onChange} />;
	if (retroLink(appid) || pick) return <RetroCard appid={appid} name={name} onBack={pick ? () => setPick(false) : undefined} onChange={() => (setPick(false), onChange())} />;
	if (other) return <PathCard appid={appid} onConsole={() => setPick(true)} />;
	return (
		<div className="gm-card">
			<h3>
				Achievements
				<InfoDot text="They come with the Steam page. A console game gets them from RetroAchievements" />
				<button type="button" className="gm-btn2 gm-end" onClick={() => setPick(true)}>
					Console Game?
				</button>
			</h3>
			<p className="gm-mut">Link the Steam page first</p>
			<Closing appid={appid} />
		</div>
	);
}

export function PathCard({ appid, onConsole }: { appid: number; onConsole?: () => void }) {
	const real = getOverride(appid) ?? 0;
	const [info, setInfo] = useState<AchievementData | undefined>();
	const [path, setPath] = useState('');
	const [locs, setLocs] = useState<Loc[]>([]);
	const [edit, setEdit] = useState(false);
	const [choose, setChoose] = useState(false);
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
			setChoose(false);
			clearAchievementCache();
			void getAchievements(real, appid).then(setInfo);
			void refreshCurrentPage();
		});
	};
	const current = path.trim() || info?.path || '';
	const found = !!info?.found;
	const account = /^[a-z]{2,}:/i.test(current) && !!info?.source; // "epic:…", "gog:…": the user's account there, not a folder
	const change = async (): Promise<void> => {
		const p = await pickFolder('Where this game keeps its unlocks', current);
		if (p) save(p);
		else setEdit(true);
	};
	if (choose)
		return (
			<div className="gm-card" data-wide>
				<h3>
					Choose A Save
					<button type="button" className="gm-btn2 gm-end" onClick={() => setChoose(false)}>
						Back
					</button>
				</h3>
				<div className="gm-locs">
					{locs.map((l) => (
						<button key={l.path} type="button" className={`gm-loc${l.path === current ? ' on' : ''}`} title={l.path} onClick={() => save(l.path)}>
							<span className="gm-one">{short(l.path)}</span>
							<i>{l.earned} unlocked</i>
						</button>
					))}
				</div>
			</div>
		);
	return (
		<div className="gm-card">
			<h3>
				Achievements
				{info && <span className={found ? 'gm-ok' : 'gm-no'}>{found ? '✓ Found' : 'Not found yet'}</span>}
				<ReadAgain appid={appid} />
			</h3>
			<p className={current ? 'gm-path' : 'gm-mut'} title={account ? undefined : [info?.source, current].filter(Boolean).join('\n')}>
				{account ? `Your ${info!.source} account` : current ? short(current) : info ? 'Unlock something in the game, or choose the folder' : 'Looking…'}
			</p>
			<div className="gm-btns">
				<button type="button" className="gm-btn2" onClick={() => void change()}>
					{account ? 'Use A Folder' : 'Change Folder'}
				</button>
				{locs.length > 1 && (
					<button type="button" className="gm-btn2" onClick={() => setChoose(true)}>
						Choose A Save ({locs.length})
					</button>
				)}
				{current && !account && (
					<button type="button" className="gm-btn2" onClick={() => openFolder(current.replace(/[\\/][^\\/]*\.[a-z0-9]+$/i, ''))}>
						Open
					</button>
				)}
				{path && (
					<button type="button" className="gm-btn2" onClick={() => save('')}>
						Back To Automatic
					</button>
				)}
				{onConsole && (
					<button type="button" className="gm-btn2" title="Show its achievements from RetroAchievements" onClick={onConsole}>
						Console Game?
					</button>
				)}
			</div>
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
	const opts: [GameToastMode, string][] = [['default', 'Global Default'], ['now', 'Right Away'], ['close', 'After Closing']];
	return (
		<div className="gm-card">
			<h3>
				Unlock Pop-Ups
				<InfoDot text={`Some games leave fullscreen when a pop-up shows.\nGlobal default: ${now}`} />
			</h3>
			<span className="gm-seg" role="radiogroup" aria-label="Unlock pop-ups for this game" ref={box}>
				<i className="gm-pill" ref={bar} />
				{opts.map(([k, t]) => (
					<button key={k} type="button" role="radio" aria-checked={v === k} className={v === k ? 'on' : ''} onClick={() => (setGameToastMode(appid, k), setV(k))}>
						{t}
					</button>
				))}
			</span>
		</div>
	);
}
