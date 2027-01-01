import { useEffect, useState, type ReactNode } from 'react';
import { resolveStoreUrls } from './artwork';
import { GamePic } from './gamePic';
import { gameKind, KIND_NAMES } from './gameType';
import { importRecords, linkOffer, linkStore, onImportChange, unlinkStore } from './importer';
import { SuggestionList, useLiveSearch } from './liveSearch';
import { getAppInfo, getMatchInfo, isExcluded, onMatchesChanged, parseAppId, refreshOverrideCache, type GuessCandidate } from './matchStore';
import { makeLinkHandlers } from './openLink';
import { refreshCurrentPage } from './pageWatcher';
import { recomputeStat } from './playbarHost';
import { formatDuration, minutesOf, parseDuration, setPlaytimeMinutes } from './playtime';
import { getManualVersion, setManualVersion } from './prefs';
import { originalName, properName, renamedTo, setRename } from './renamer';
import { InfoDot } from './ui';

/** The Game tab of the page menu: the Steam page card (summary first; Change opens the search in place) and the Details lines (value + Rename / Edit that turns into its field). */

const changed = () => refreshOverrideCache().then(refreshCurrentPage);
const header = (id: number) => `https://shared.steamstatic.com/store_item_assets/steam/apps/${id}/header.jpg`;
/** The header Steam lists for this game first: newer games keep it in a folder of their own, where the fixed address finds nothing. */
function useHeader(real: number): string[] {
	const [found, setFound] = useState<{ real: number; urls: string[] } | null>(null);
	useEffect(() => {
		let dead = false;
		if (real) void resolveStoreUrls(real).then((u) => !dead && setFound({ real, urls: (u.wide ?? []).slice(0, 2) }));
		return () => {
			dead = true;
		};
	}, [real]);
	return found?.real === real ? [...found.urls, header(real)] : [];
}

/** A store link or an AppID in the search field: the game it stands for, one click away. */
function ByNumber({ id, onPick }: { id: number; onPick: (c: { appid: number; name: string }) => void }) {
	const [name, setName] = useState('');
	useEffect(() => {
		let dead = false;
		setName('');
		const timer = setTimeout((): void => void getAppInfo(id).then((i) => !dead && setName(i?.ok ? i.name ?? '' : '')).catch((): void => undefined), 250);
		return () => {
			dead = true;
			clearTimeout(timer);
		};
	}, [id]);
	return (
		<button type="button" className="gm-btn2 pri" onClick={() => onPick({ appid: id, name })}>
			Link To {name || `AppID ${id}`}
		</button>
	);
}

export function SteamPageCard({ appid, name, shortcut }: { appid: number; name: string; shortcut: boolean }) {
	const current = getMatchInfo(appid);
	const wide = useHeader(current?.appid ?? 0);
	const [editing, setEditing] = useState(!current && !isExcluded(appid));
	const [query, setQuery] = useState(name);
	const live = useLiveSearch(query, editing);
	const [, bump] = useState(0);
	useEffect(() => setEditing(!getMatchInfo(appid) && !isExcluded(appid)), [appid]);
	if (!shortcut) return null;
	const typed = editing ? parseAppId(query) : null;
	const plainNumber = /^\d+$/.test(query.trim()); // may be a name too ("1954")
	const pick = (c: Pick<GuessCandidate, 'appid' | 'name'>): void => void backend.set_override(appid, c.appid, c.name).then(changed).then((): void => (setEditing(false), bump((n) => n + 1)));
	const how = !current ? '' : current.source === 'manual' ? 'Set by you' : current.source === 'store id' ? 'Matched by its store id' : `Matched by name${current.confidence ? `, ${Math.round(current.confidence * 100)} % sure` : ''}`;
	const store = makeLinkHandlers({ label: 'Search the Steam store', httpUrl: `https://store.steampowered.com/search/?term=${encodeURIComponent(query.trim() || name)}` });
	return (
		<div className="gm-card" data-wide={(editing && (!!current || isExcluded(appid))) || undefined}>
			<h3>
				Steam Page
				{current && !editing && <InfoDot text={how} />}
				{editing ? (
					<>
						<button type="button" className="gm-btn2 gm-end" {...store}>
							Steam Store ↗
						</button>
						{!current && !isExcluded(appid) ? (
							<button type="button" className="gm-btn2 gm-end gm-next" title="Stops the search. SteamGridDB artwork keeps working" onClick={() => void backend.set_excluded(JSON.stringify([appid]), true).then(changed).then((): void => (setEditing(false), bump((n) => n + 1)))}>
								Not On Steam
							</button>
						) : (
							<button type="button" className="gm-btn2 gm-end gm-next" onClick={() => setEditing(false)}>
								Cancel
							</button>
						)}
					</>
				) : (
					current && <span className="gm-ok">✓ Linked</span>
				)}
			</h3>
			{editing ? (
				<div className="gm-edit gm-find">
					<input className="gm-in" value={query} placeholder="Name, store link or AppID" onChange={(e) => setQuery(e.target.value)} />
					{typed && <ByNumber id={typed} onPick={pick} />}
					{(!typed || plainNumber) && <SuggestionList query={query} results={live.results} loading={live.loading} error={live.error} onPick={pick} />}
				</div>
			) : current ? (
				<div className="gm-mt">
					<div className="gm-mpic">{wide.length > 0 && <GamePic appid={appid} real={current.appid} kind="wide" first={wide} />}</div>
					<b className="gm-one">{current.name ?? `AppID ${current.appid}`}</b>
					<div className="gm-btns">
						<button type="button" className="gm-btn2 sm" onClick={() => setEditing(true)}>
							Change
						</button>
						<button type="button" className="gm-btn2 sm" onClick={() => void backend.set_override(appid, null as unknown as number, '').then(changed).then(() => bump((n) => n + 1))}>
							Unlink
						</button>
					</div>
				</div>
			) : (
				<>
					<p className="gm-mut">Not on Steam. SteamGridDB artwork still works.</p>
					<div className="gm-btns">
						<button type="button" className="gm-btn2" onClick={() => setEditing(true)}>
							Change
						</button>
						<button type="button" className="gm-btn2" onClick={() => void backend.set_excluded(JSON.stringify([appid]), false).then(changed).then(() => bump((n) => n + 1))}>
							Search Again
						</button>
					</div>
				</>
			)}
		</div>
	);
}

function Line({ label, value, action, edit, onSave, onAuto, autoLabel, placeholder, check, extra, children }: { extra?: ReactNode; label: string; value: ReactNode; action: string; edit: string; onSave: (text: string) => string | void; onAuto?: () => void; autoLabel?: string; placeholder?: string; check?: (t: string) => string; children?: ReactNode }) {
	const [open, setOpen] = useState(false);
	const [text, setText] = useState(edit);
	const [msg, setMsg] = useState('');
	useEffect(() => setText(edit), [edit, open]);
	if (!open)
		return (
			<div className="gm-ln">
				<span className="gm-lbl">{label}</span>
				<b>{value}</b>
				{extra}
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
					{autoLabel ?? 'Back To Automatic'}
				</button>
			)}
			{msg && <p className="gm-mut gm-msg">{msg}</p>}
			{children}
		</div>
	);
}

/** Which store the user's own shortcut belongs to. Only there when a store has this game (or it was linked): a guess is offered, never applied. */
function StoreLine({ appid, name }: { appid: number; name: string }) {
	const [, bump] = useState(0);
	const [busy, setBusy] = useState(false);
	useEffect(() => onImportChange(() => bump((n) => n + 1)), []);
	const linked = !!importRecords()[String(appid >>> 0)]?.linked;
	const offer = linked ? undefined : linkOffer(appid, name);
	if (!linked && !offer) return null;
	const store = offer && offer.store !== 'folder' && offer.store !== 'console' ? KIND_NAMES[offer.store] : '';
	const act = async (): Promise<void> => {
		setBusy(true);
		await (offer ? linkStore(appid, offer) : unlinkStore(appid)).catch(() => undefined);
		setBusy(false);
		refreshCurrentPage();
	};
	return (
		<div className="gm-ln" data-gpe-storeline={linked ? 'linked' : 'offer'}>
			<span className="gm-lbl">Store</span>
			<b>{KIND_NAMES[gameKind(appid)]}</b>
			<button type="button" className="gm-btn2 sm" disabled={busy} title={offer ? `“${offer.title}” is in your ${store} games. Link it if this is that copy: its play time and achievements then come from ${store}. How it starts stays as it is.` : 'Back to a standalone game. The shortcut stays as it is.'} onClick={() => void act()}>
				{offer ? `Link To ${store}` : 'Unlink'}
			</button>
		</div>
	);
}

export function DetailsCard({ appid, shortcut }: { appid: number; shortcut: boolean }) {
	const [, bump] = useState(0);
	const real = originalName(appid) ?? '';
	const shown = renamedTo(appid) ?? real;
	useEffect(() => onMatchesChanged(() => bump((n) => n + 1)), []);
	useEffect(() => onImportChange(() => bump((n) => n + 1)), []);
	const steam = shortcut && !isExcluded(appid) ? getMatchInfo(appid)?.name : undefined;
	const right = shortcut ? properName(shown, steam, importRecords()[String(appid >>> 0)]?.title) : '';
	const ver = getManualVersion(appid);
	const mins = minutesOf(appid);
	return (
		<div className="gm-card">
			<h3>Details</h3>
			<Line
				label="Name"
				value={shown}
				action="Edit"
				edit={shown}
				placeholder="Name in your library"
				extra={
					right && (
						<button type="button" className="gm-btn2 sm" data-gpe-rightname="" title={`“${right}”, as ${steam ? 'its Steam page' : 'its store'} calls it. Edit brings the old name back.`} onClick={() => (setRename(appid, right), bump((n) => n + 1))}>
							{steam ? 'Use Steam’s Name' : 'Use Store’s Name'}
						</button>
					)
				}
				check={(t) => (t.trim() ? '' : 'Type a name.')}
				onSave={(t) => (setRename(appid, t), bump((n) => n + 1))}
				onAuto={renamedTo(appid) !== undefined ? () => (setRename(appid, null), bump((n) => n + 1)) : undefined}
				autoLabel={renamedTo(appid) !== undefined ? `Back To “${real}”` : undefined}
			/>
			{shortcut && <StoreLine appid={appid} name={real || shown} />}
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
