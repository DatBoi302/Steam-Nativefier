import { useEffect, useState, type ReactNode } from 'react';
import { GamePic } from './gamePic';
import { SuggestionList, useLiveSearch } from './liveSearch';
import { PasteMatch } from './matchPanel';
import { getMatchInfo, isExcluded, refreshOverrideCache, type GuessCandidate } from './matchStore';
import { makeLinkHandlers } from './openLink';
import { refreshCurrentPage } from './pageWatcher';
import { recomputeStat } from './playbarHost';
import { formatDuration, minutesOf, parseDuration, setPlaytimeMinutes } from './playtime';
import { getManualVersion, setManualVersion } from './prefs';
import { originalName, renamedTo, setRename } from './renamer';

/** The Game tab of the page menu: the Steam page card (summary first; Change opens the search in place) and the Details lines (value + Rename / Edit that turns into its field). */

const changed = () => refreshOverrideCache().then(refreshCurrentPage);
const header = (id: number) => `https://shared.steamstatic.com/store_item_assets/steam/apps/${id}/header.jpg`;

export function SteamPageCard({ appid, name, shortcut }: { appid: number; name: string; shortcut: boolean }) {
	const current = getMatchInfo(appid);
	const [editing, setEditing] = useState(!current && !isExcluded(appid));
	const [query, setQuery] = useState(name);
	const [touched, setTouched] = useState(false);
	const live = useLiveSearch(query, editing && (touched || !current));
	const [, bump] = useState(0);
	useEffect(() => setEditing(!getMatchInfo(appid) && !isExcluded(appid)), [appid]);
	if (!shortcut) return null;
	const pick = (c: GuessCandidate): void => void backend.set_override(appid, c.appid, c.name).then(changed).then((): void => (setEditing(false), bump((n) => n + 1)));
	const how = !current ? '' : current.source === 'manual' ? 'Set by you' : current.source === 'store id' ? 'Matched by its store id' : `Matched by name${current.confidence ? `, ${Math.round(current.confidence * 100)} % sure` : ''}`;
	const store = makeLinkHandlers({ label: 'Search the Steam store', httpUrl: `https://store.steampowered.com/search/?term=${encodeURIComponent(query.trim() || name)}` });
	return (
		<div className="gm-card">
			<h3>
				Steam page
				{current && <span className="gm-ok">✓ Linked</span>}
			</h3>
			{editing ? (
				<div className="gm-edit">
					<input className="gm-in" value={query} placeholder="Search by game name" onChange={(e) => (setQuery(e.target.value), setTouched(true))} />
					<SuggestionList query={query} results={live.results} loading={live.loading} error={live.error} onPick={pick} />
					<PasteMatch appid={appid} />
					<div className="gm-btns">
						<button type="button" className="gm-btn2" {...store}>
							Steam store ↗
						</button>
						{!current && !isExcluded(appid) && (
							<button type="button" className="gm-btn2" title="For a game that is not on Steam at all: stops the search. SteamGridDB artwork keeps working" onClick={() => void backend.set_excluded(JSON.stringify([appid]), true).then(changed).then(() => (setEditing(false), bump((n) => n + 1)))}>
								Not on Steam
							</button>
						)}
						{(current || isExcluded(appid)) && (
							<button type="button" className="gm-btn2" onClick={() => setEditing(false)}>
								Cancel
							</button>
						)}
					</div>
				</div>
			) : current ? (
				<div className="gm-mt">
					<GamePic appid={appid} real={current.appid} kind="wide" first={[header(current.appid)]} />
					<div>
						<b>{current.name ?? `AppID ${current.appid}`}</b>
						<p className="gm-mut">{how}</p>
						<div className="gm-btns">
							<button type="button" className="gm-btn2" onClick={() => setEditing(true)}>
								Change
							</button>
							<button type="button" className="gm-lk" onClick={() => void backend.set_override(appid, null as unknown as number, '').then(changed).then(() => bump((n) => n + 1))}>
								Remove match
							</button>
						</div>
					</div>
				</div>
			) : (
				<>
					<p className="gm-mut">Marked as not on Steam: no guessing. Artwork from SteamGridDB still works by the game’s name.</p>
					<div className="gm-btns">
						<button type="button" className="gm-btn2" onClick={() => setEditing(true)}>
							Change
						</button>
						<button type="button" className="gm-lk" onClick={() => void backend.set_excluded(JSON.stringify([appid]), false).then(changed).then(() => bump((n) => n + 1))}>
							Look on Steam again
						</button>
					</div>
				</>
			)}
		</div>
	);
}

function Line({ label, value, action, edit, onSave, onAuto, autoLabel, placeholder, check, children }: { label: string; value: ReactNode; action: string; edit: string; onSave: (text: string) => string | void; onAuto?: () => void; autoLabel?: string; placeholder?: string; check?: (t: string) => string; children?: ReactNode }) {
	const [open, setOpen] = useState(false);
	const [text, setText] = useState(edit);
	const [msg, setMsg] = useState('');
	useEffect(() => setText(edit), [edit, open]);
	if (!open)
		return (
			<div className="gm-ln">
				<span className="gm-lbl">{label}</span>
				<b>{value}</b>
				<button type="button" className="gm-btn2 sm" onClick={() => setOpen(true)}>
					{action}
				</button>
			</div>
		);
	const save = () => {
		const bad = check?.(text);
		if (bad) return setMsg(bad);
		const r = onSave(text);
		if (typeof r === 'string' && r) return setMsg(r);
		setOpen(false);
		setMsg('');
	};
	return (
		<div className="gm-ln ed">
			<span className="gm-lbl">{label}</span>
			<input className="gm-in" autoFocus value={text} placeholder={placeholder} onChange={(e) => (setText(e.target.value), setMsg(''))} onKeyDown={(e) => (e.key === 'Enter' ? save() : e.key === 'Escape' ? (e.stopPropagation(), setOpen(false)) : undefined)} />
			<button type="button" className="gm-btn2 sm pri" onClick={save}>
				Save
			</button>
			<button type="button" className="gm-btn2 sm" onClick={() => (setOpen(false), setMsg(''))}>
				Cancel
			</button>
			{onAuto && (
				<button type="button" className="gm-lk" onClick={() => (onAuto(), setOpen(false))}>
					{autoLabel ?? 'Back to automatic'}
				</button>
			)}
			{msg && <p className="gm-mut gm-msg">{msg}</p>}
			{children}
		</div>
	);
}

export function DetailsCard({ appid, shortcut }: { appid: number; shortcut: boolean }) {
	const [, bump] = useState(0);
	const real = originalName(appid) ?? '';
	const shown = renamedTo(appid) ?? real;
	const ver = getManualVersion(appid);
	const mins = minutesOf(appid);
	return (
		<div className="gm-card">
			<h3>Details</h3>
			<Line
				label="Name"
				value={shown}
				action="Rename"
				edit={shown}
				placeholder="Name in your library"
				check={(t) => (t.trim() ? '' : 'Type a name.')}
				onSave={(t) => (setRename(appid, t), bump((n) => n + 1))}
				onAuto={renamedTo(appid) !== undefined ? () => (setRename(appid, null), bump((n) => n + 1)) : undefined}
				autoLabel={renamedTo(appid) !== undefined ? `Back to “${real}”` : undefined}
			/>
			{shortcut && (
				<>
					<Line
						label="Version"
						value={ver || 'Automatic'}
						action="Edit"
						edit={ver}
						placeholder="e.g. 1.4.2"
						onSave={(t) => (setManualVersion(appid, t), recomputeStat('version'), bump((n) => n + 1))}
						onAuto={ver ? () => (setManualVersion(appid, ''), recomputeStat('version'), bump((n) => n + 1)) : undefined}
					/>
					<Line
						label="Play time"
						value={mins ? formatDuration(mins) : 'None yet'}
						action="Edit"
						edit={mins ? formatDuration(mins) : ''}
						placeholder="e.g. 2h 30m"
						check={(t) => (parseDuration(t) === null ? 'Try “2h 30m”, “90m”, “1.5h” or “2:30”.' : '')}
						onSave={(t) => {
							const m = parseDuration(t);
							if (m === null) return 'Try “2h 30m”.';
							void setPlaytimeMinutes(appid, m).then(() => bump((n) => n + 1));
							return '';
						}}
					/>
				</>
			)}
		</div>
	);
}
