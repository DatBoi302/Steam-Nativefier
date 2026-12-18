import { useEffect, useMemo, useRef, useState } from 'react';
import { asJson } from './bridge';
import { getAppInfo, parseAppId, refreshOverrideCache } from './matchStore';
import { matchByStoreId } from './storeOrigin';
import { openInBrowser } from './openLink';
import { refreshCurrentPage } from './pageWatcher';
import { applyTemplate, getPresetCache, presetLabel, readLink, refreshPresetCache, TOKEN_PATTERN } from './presetStore';
import {
	getSizeFeed,
	setSizeFeed,
	getLinksScope,
	setLinksScope,
	type LinksScope,
} from './prefs';
import { getMissingShortcuts, onInstallStatus } from './libraryList';
import { resolveSteamId3 } from './steamUser';
import { SuggestionList, useLiveSearch } from './liveSearch';
import { FolderField } from './backupFolder';
import { usePrefTick } from './prefBus';
import { backupSettingsNow, listSettingsBackups, readSettingsBackup, type SavedBackup } from './settingsBackup';
import { getSetBackupAuto, getSetBackupFolder, setSetBackupAuto, setSetBackupFolder } from './prefs';
import { importParts, PARTS, partsIn, type PartId } from './backupParts';
import { Btn, LinkPreview, Select, Switch, TextInput, UrlTemplateField, InfoDot } from './ui';

/**
 * Settings panel (rebuilt 2026-10-06, refined 2026-10-07): four tabs, one
 * compact row per item, nothing writes to disk per keystroke, and every change
 * that affects an already-open game page re-applies immediately
 * (`refreshCurrentPage`). On/off settings use our own `Switch` (Millennium's
 * "Off | On" toggle was hard to read under the user's skin); text inputs are
 * plain inputs (Millennium's `TextField` shows a magnifier icon that made the
 * Add-a-button form look like two search bars).
 */

const smallMuted = { fontSize: 12, opacity: 0.6, lineHeight: 1.4 } as const;
const rowStyle = {
	display: 'flex',
	alignItems: 'center',
	gap: 12,
	padding: '10px 4px',
	borderBottom: '1px solid rgba(255,255,255,0.07)',
} as const;
const badgeBase = {
	fontSize: 11,
	letterSpacing: 0.4,
	textTransform: 'uppercase',
	padding: '2px 8px',
	borderRadius: 10,
	whiteSpace: 'nowrap',
} as const;

function Badge({ kind, children }: { kind: 'ok' | 'warn' | 'info'; children: React.ReactNode }) {
	const colors = { ok: 'rgba(80,200,120,0.22)', warn: 'rgba(230,160,60,0.25)', info: 'rgba(120,160,230,0.22)' } as const;
	return <span style={{ ...badgeBase, background: colors[kind] }}>{children}</span>;
}

export function SectionTitle({ children, hint }: { children: React.ReactNode; hint?: React.ReactNode }) {
	return (
		<div className="gpe-sect" style={{ margin: '22px 4px 6px' }}>
			<div style={{ fontSize: 15, fontWeight: 600 }}>{children}</div>
			{hint && <div style={{ ...smallMuted, marginTop: 2 }}>{hint}</div>}
		</div>
	);
}

/** A label + description on the left, a control on the right. */
/** A long help text shows its first sentence in the row; the whole text sits behind a small (i) that explains on hover. */
function splitHelp(d: React.ReactNode): { short: React.ReactNode; full?: string } {
	if (typeof d !== 'string' || d.length <= 110) return { short: d };
	const m = d.match(/^(.{20,110}?[.!?])\s/);
	return { short: m ? m[1] : d.slice(0, 100).replace(/\s+\S*$/, '…'), full: d };
}

export function SettingRow({ label, description, children }: { label: string; description?: React.ReactNode; children: React.ReactNode }) {
	const help = splitHelp(description);
	return (
		<div className="gpe-setrow" style={rowStyle} data-help={help.full ?? (typeof description === 'string' ? description : '')}>
			<div style={{ flex: 1, minWidth: 0 }}>
				<div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 7 }}>
					{label}
					{help.full && <InfoDot text={help.full} />}
				</div>
				{help.short && <div style={smallMuted}>{help.short}</div>}
			</div>
			{children}
		</div>
	);
}

// -------------------------------------------------------------------------
// Tab 1: non-Steam games
// -------------------------------------------------------------------------

/** Cards rendered at once: hundreds of shortcuts as live cards (each with its own state, effects and store lookups) made the tab sluggish. */
const PAGE_SIZE = 40;

type ShortcutOverride = { appid?: number; name?: string; source?: string; confidence?: number };
type GuessCandidate = { appid: number; name: string; confidence: number };
type ShortcutEntry = {
	key: string;
	appid?: number;
	AppName?: string;
	Exe?: string;
	override?: ShortcutOverride | null;
};
type GuessResult = { ok: boolean; results?: GuessCandidate[]; applied?: boolean; error?: string; byId?: boolean };

function ShortcutCard({
	entry,
	missingExe,
	excluded,
	selecting,
	selected,
	onToggleSelect,
	candidates,
	busy,
	onGuess,
	onSetAppid,
	onPick,
}: {
	entry: ShortcutEntry;
	missingExe: boolean;
	excluded: boolean;
	selecting: boolean;
	selected: boolean;
	onToggleSelect: (range?: boolean) => void;
	candidates?: GuessCandidate[];
	busy: boolean;
	onGuess: () => void;
	onSetAppid: (appid: number | null, name?: string) => void;
	onPick: (c: GuessCandidate) => void;
}) {
	const matchedId = entry.override?.appid;
	const [draft, setDraft] = useState(matchedId ? String(matchedId) : '');
	const [focused, setFocused] = useState(false);
	// typing something that isn't an AppID or a store link = searching by name: show matching games to click
	const nameQuery = focused && draft.trim() && !parseAppId(draft) ? draft : '';
	const live = useLiveSearch(nameQuery, nameQuery !== '');
	const [name, setName] = useState(entry.override?.name);
	useEffect(() => setDraft(matchedId ? String(matchedId) : ''), [matchedId]);
	useEffect(() => {
		setName(entry.override?.name);
		if (!matchedId || entry.override?.name) return undefined;
		let cancelled = false;
		getAppInfo(matchedId).then((i) => !cancelled && i.ok && setName(i.name));
		return () => {
			cancelled = true;
		};
	}, [matchedId, entry.override?.name]);

	// accepts a bare AppID or a pasted store link (the number is pulled out of it)
	// Clearing the box (x or backspace) never removes a match by itself: leaving it empty puts the match back; Enter on an empty box (or the "Matched" tag, which turns into "Unmatch") removes it.
	const commit = (explicit = false) => {
		const text = draft.trim();
		if (text === (matchedId ? String(matchedId) : '')) return;
		if (text === '') {
			if (explicit) onSetAppid(null);
			else setDraft(matchedId ? String(matchedId) : '');
			return;
		}
		const n = parseAppId(text);
		if (n) {
			onSetAppid(n);
		} else {
			setDraft(matchedId ? String(matchedId) : '');
		}
	};

	return (
		<div className={`gpe-card ${selecting ? 'selectable' : ''} ${selected ? 'selected' : ''} ${excluded ? 'excluded' : ''}`} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
			<div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
				{selecting && <div className="gpe-card-hit" role="checkbox" aria-checked={selected} tabIndex={0} onClick={(e) => onToggleSelect(e.shiftKey)} onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && onToggleSelect(e.shiftKey)} />}
				{selecting && <span className={`gpe-check ${selected ? 'on' : ''}`} />}
				<div style={{ flex: 'none', width: 92, height: 35, borderRadius: 2, background: 'rgba(0,0,0,0.3)', overflow: 'hidden' }}>
					{matchedId && (
						<img
							alt=""
							src={`https://cdn.cloudflare.steamstatic.com/steam/apps/${matchedId}/capsule_184x69.jpg`}
							onError={(e) => ((e.currentTarget as HTMLImageElement).style.display = 'none')}
							style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
						/>
					)}
				</div>
				<div style={{ flex: 1, minWidth: 0 }}>
					<div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={entry.Exe}>
						{entry.AppName ?? `Shortcut ${entry.key}`}
					</div>
					<div style={{ ...smallMuted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
						{matchedId
							? `→ ${name ?? 'Steam game'} · ${entry.override?.source === 'manual' ? 'set by you' : entry.override?.source === 'store id' ? 'matched by its store id' : 'matched automatically'}`
							: excluded
								? 'Excluded from matching'
								: 'No Steam match yet'}
					</div>
				</div>
				{missingExe && <Badge kind="info">Not installed</Badge>}
				{matchedId ? (
					<button type="button" className="gpe-badge-btn" onClick={() => onSetAppid(null)}>
						<span className="n">Matched</span>
						<span className="h">Unmatch</span>
					</button>
				) : (
					excluded ? <Badge kind="info">Excluded</Badge> : <Badge kind="warn">No match</Badge>
				)}
			</div>
			<div style={{ display: 'flex', gap: 8 }}>
				<div
					style={{ flex: 1, minWidth: 0 }}
					onFocus={() => setFocused(true)}
					onBlur={() => {
						setFocused(false);
						commit();
					}}
					onKeyDown={(e) => e.key === 'Enter' && commit(true)}
				>
					<TextInput value={draft} placeholder="Game name, AppID or store link" onChange={(e) => setDraft(e.target.value)} onClear={() => setDraft('')} />
				</div>
				<Btn disabled={busy} onClick={onGuess}>
					{busy ? '…' : 'Guess'}
				</Btn>
			</div>
			{nameQuery && <SuggestionList query={nameQuery} results={live.results} loading={live.loading} error={live.error} onPick={onPick} />}
			{candidates && candidates.length > 0 && (
				<div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
					{candidates.map((c) => (
						<Btn key={c.appid} title={`AppID ${c.appid}`} onClick={() => onPick(c)}>
							{c.name} ({Math.round(c.confidence * 100)}%)
						</Btn>
					))}
				</div>
			)}
		</div>
	);
}

type Mode = 'all' | 'unmatched' | 'excluded' | 'missing';
const MODES: Array<{ data: Mode; label: string }> = [
	{ data: 'all', label: 'Show: All' },
	{ data: 'unmatched', label: 'Show: No Match' },
	{ data: 'excluded', label: 'Show: Excluded' },
	{ data: 'missing', label: 'Show: Not Installed' },
];

export const GamesTab = () => {
	const [steamId3, setSteamId3] = useState<string | null | undefined>(undefined); // undefined = still looking
	const [entries, setEntries] = useState<ShortcutEntry[]>([]);
	const [status, setStatus] = useState('Loading…');
	const [filter, setFilter] = useState('');
	const [mode, setMode] = useState<Mode>('all');
	const [selecting, setSelecting] = useState(false);
	const [selected, setSelected] = useState<Set<number>>(new Set());
	const [busy, setBusy] = useState<Record<string, boolean>>({});
	const [candidates, setCandidates] = useState<Record<string, GuessCandidate[]>>({});
	const [bulkRunning, setBulkRunning] = useState(false);
	const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
	const lastPicked = useRef<number | null>(null);
	const [limit, setLimit] = useState(PAGE_SIZE);
	const [installTick, tickInstall] = useState(0);
	useEffect(() => onInstallStatus(() => tickInstall((n) => n + 1)), []);
	useEffect(() => setLimit(PAGE_SIZE), [filter, mode]);

	useEffect(() => {
		resolveSteamId3().then(setSteamId3);
	}, []);

	useEffect(() => {
		if (steamId3 === undefined) return;
		if (!steamId3) {
			setStatus('Could not find your Steam account folder (config/loginusers.vdf), so your non-Steam games list can’t be read.');
			return;
		}
		backend
			.list_nonsteam_shortcuts(steamId3)
			.then(asJson<{ ok: boolean; entries?: ShortcutEntry[]; error?: string }>)
			.then((result) => {
				if (!result.ok) return setStatus(`Failed to read your shortcuts list: ${result.error}`);
				const list = (result.entries ?? []).slice().sort((a, b) => (a.AppName ?? '').localeCompare(b.AppName ?? ''));
				setEntries(list);
				setStatus(list.length ? '' : 'No non-Steam games found.');
			})
			.catch((e: unknown) => setStatus(`RPC error: ${String(e)}`));
	}, [steamId3]);

	const patch = (appid: number, override: ShortcutOverride | null) => {
		setEntries((prev) => prev.map((e) => (e.appid === appid ? { ...e, override } : e)));
		setCandidates((prev) => {
			const next = { ...prev };
			delete next[String(appid)];
			return next;
		});
	};

	const applyChange = () =>
		refreshOverrideCache().then(refreshCurrentPage);

	const setAppid = (entry: ShortcutEntry, appid: number | null) => {
		if (entry.appid === undefined) return;
		const sid = entry.appid;
		backend.set_override(sid, appid, '').then(() => {
			patch(sid, appid ? { appid, source: 'manual' } : null);
			applyChange();
		});
	};

	/** Resolves true if it auto-applied a confident match. */
	const guess = (entry: ShortcutEntry): Promise<boolean> => {
		if (entry.appid === undefined || !entry.AppName) return Promise.resolve(false);
		const sid = entry.appid;
		const name = entry.AppName;
		setBusy((b) => ({ ...b, [sid]: true }));
		// a GOG / Epic copy is matched by its store id first (only when it has no match yet: the backend keeps any other)
		return matchByStoreId(sid, name)
			.catch(() => null)
			.then((byId) =>
				byId
					? ({ ok: true, applied: true, results: [{ appid: byId.appid, name: byId.name ?? '', confidence: 1 }], byId: true } as GuessResult)
					: backend.guess_appid_for_shortcut(sid, name, steamId3 ?? '', true).then(asJson<GuessResult>),
			)
			.then((result) => {
				if (!result.ok) {
					setStatus(`Guess failed for ${entry.AppName}: ${result.error}`);
					return false;
				}
				if (result.applied && result.results?.[0]) {
					patch(sid, { appid: result.results[0].appid, name: result.results[0].name, source: result.byId ? 'store id' : 'guessed', confidence: result.results[0].confidence });
					return true;
				}
				setCandidates((prev) => ({ ...prev, [sid]: result.results ?? [] }));
				if (!result.results?.length) setStatus(`No candidates found for ${entry.AppName} — enter its AppID manually.`);
				return false;
			})
			.catch((e: unknown) => {
				setStatus(`Guess error: ${String(e)}`);
				return false;
			})
			.finally(() => setBusy((b) => ({ ...b, [sid]: false })));
	};

	const guessAllUnmatched = async () => {
		setBulkRunning(true);
		let applied = 0;
		const targets = entries.filter((e) => !e.override?.appid && e.override?.source !== 'excluded');
		let done = 0;
		for (const entry of targets) {
			setProgress({ done, total: targets.length });
			if (await guess(entry)) applied++;
			done++;
		}
		setProgress(null);
		await applyChange();
		setStatus(`Checked ${targets.length} unmatched game(s): ${applied} matched automatically.`);
		setBulkRunning(false);
	};

	const pick = (entry: ShortcutEntry, c: GuessCandidate) => {
		if (entry.appid === undefined) return;
		const sid = entry.appid;
		backend.set_override(sid, c.appid, c.name).then(() => { // clicked: the user's own choice
			patch(sid, { appid: c.appid, name: c.name, source: 'manual', confidence: undefined });
			applyChange();
		});
	};

	/** Batch actions on the selected games (settings -> Non-Steam Games -> Select). */
	const selectedEntries = () => entries.filter((e) => e.appid !== undefined && selected.has(e.appid));
	const shownIds = useRef<number[]>([]);
	/** Click toggles one game; Shift+click selects everything between the last click and this one (like a file list). */
	const toggleSelected = (id: number, range = false) => {
		const from = lastPicked.current;
		lastPicked.current = id;
		setSelected((prev) => {
			const next = new Set(prev);
			if (range && from !== null && from !== id) {
				const ids = shownIds.current;
				const a = ids.indexOf(from);
				const b = ids.indexOf(id);
				if (a >= 0 && b >= 0) {
					const add = !prev.has(id);
					for (const x of ids.slice(Math.min(a, b), Math.max(a, b) + 1)) {
						if (add) next.add(x);
						else next.delete(x);
					}
					return next;
				}
			}
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	};

	const excludeSelected = async (exclude: boolean) => {
		const ids = selectedEntries()
			.filter((e) => (exclude ? !isExcludedEntry(e) : isExcludedEntry(e)))
			.map((e) => e.appid as number);
		if (!ids.length) return setStatus(exclude ? 'Nothing to exclude in the selection.' : 'None of the selected games are excluded.');
		await backend.set_excluded(JSON.stringify(ids), exclude);
		ids.forEach((id) => patch(id, exclude ? { source: 'excluded' } : null));
		await applyChange();
		setStatus(`${exclude ? 'Excluded' : 'Included'} ${ids.length} game(s).`);
	};

	const unmatchSelected = async () => {
		const targets = selectedEntries().filter((e) => e.override?.appid);
		for (const e of targets) {
			await backend.set_override(e.appid as number, null as unknown as number, '');
			patch(e.appid as number, null);
		}
		await applyChange();
		setStatus(`Removed the match from ${targets.length} game(s).`);
	};

	const matchSelected = async () => {
		setBulkRunning(true);
		const targets = selectedEntries().filter((e) => !isExcludedEntry(e));
		let applied = 0;
		let done = 0;
		for (const entry of targets) {
			setProgress({ done, total: targets.length });
			if (await guess(entry)) applied++;
			done++;
		}
		setProgress(null);
		await applyChange();
		setStatus(`Checked ${targets.length} selected game(s): ${applied} matched automatically.`);
		setBulkRunning(false);
	};

	const matchedCount = entries.filter((e) => e.override?.appid).length;
	const excludedCount = entries.filter((e) => e.override?.source === 'excluded').length;
	const isExcludedEntry = (e: ShortcutEntry) => e.override?.source === 'excluded';
	const isMissingEntry = (e: ShortcutEntry) => e.appid !== undefined && getMissingShortcuts().has(e.appid);
	const shown = useMemo(() => {
		const q = filter.trim().toLowerCase();
		return entries.filter((e) => {
			if (mode === 'unmatched' && (e.override?.appid || isExcludedEntry(e))) return false;
			if (mode === 'excluded' && !isExcludedEntry(e)) return false;
			if (mode === 'missing' && !isMissingEntry(e)) return false;
			return !q || (e.AppName ?? '').toLowerCase().includes(q);
		});
	}, [entries, filter, mode, installTick]); // eslint-disable-line react-hooks/exhaustive-deps
	shownIds.current = shown.map((e) => e.appid).filter((a): a is number => a !== undefined);

	return (
		<div>
			<SectionTitle hint="The plugin searches the Steam store for each non-Steam game by name and links the best result. Wrong or missing? Type its AppID or click Guess.">
				Non-Steam Games
			</SectionTitle>
			<div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '4px 4px 8px', flexWrap: 'wrap' }}>
				<div style={{ flex: 1, minWidth: 180 }}>
					<TextInput value={filter} placeholder="Filter games…" onChange={(e) => setFilter(e.target.value)} onClear={() => setFilter('')} />
				</div>
				<div style={{ width: 168 }}>
					<Select<Mode> options={MODES} value={mode} onChange={setMode} label="Show" />
				</div>
				<Btn
					tone={selecting ? 'accent' : undefined}
					onClick={() => {
						setSelecting((v) => !v);
						setSelected(new Set());
						lastPicked.current = null;
					}}
				>
					{selecting ? 'Done Selecting' : 'Select'}
				</Btn>
				<Btn variant="primary" disabled={bulkRunning || matchedCount === entries.length} onClick={guessAllUnmatched}>
					{bulkRunning ? (progress ? `Matching ${progress.done + 1}/${progress.total}…` : 'Matching…') : 'Match All Missing'}
				</Btn>
			</div>
			<div style={{ ...smallMuted, padding: '0 4px 6px' }}>
				{entries.length > 0 && `${entries.length} games · ${matchedCount} matched · ${entries.length - matchedCount - excludedCount} without a match${excludedCount ? ` · ${excludedCount} excluded` : ''}`}
				{status && !selecting && (entries.length > 0 ? ` — ${status}` : status)}
			</div>
			{selecting && (
				<div className="gpe-bulkbar">
					<span key={selected.size} className="gpe-bulk-count">
						{selected.size} selected
					</span>
					<Btn onClick={() => setSelected(new Set(shown.map((e) => e.appid).filter((a): a is number => a !== undefined)))}>Select All Shown</Btn>
					<Btn disabled={selected.size === 0} onClick={() => setSelected(new Set())}>
						Clear
					</Btn>
					<span className="gpe-bulk-note" style={{ flex: 1, minWidth: 0 }}>
						{bulkRunning && progress ? `Matching ${progress.done + 1} of ${progress.total}…` : selected.size === 0 ? 'Shift+click selects a range.' : status}
					</span>
					<Btn tone="green" disabled={selected.size === 0 || bulkRunning} onClick={matchSelected}>
						{bulkRunning ? 'Matching…' : 'Match'}
					</Btn>
					<Btn tone="red" disabled={selected.size === 0} onClick={unmatchSelected}>
						Unmatch
					</Btn>
					<Btn tone="amber" disabled={selected.size === 0} onClick={() => excludeSelected(true)} title="Skip auto-matching for these games">
						Exclude
					</Btn>
					<Btn tone="blue" disabled={selected.size === 0} onClick={() => excludeSelected(false)}>
						Include
					</Btn>
				</div>
			)}
			<div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))', gap: 10, padding: '4px' }}>
				{shown.slice(0, limit).map((entry) => (
					<ShortcutCard
						key={entry.key}
						entry={entry}
						missingExe={isMissingEntry(entry)}
						excluded={isExcludedEntry(entry)}
						selecting={selecting}
						selected={entry.appid !== undefined && selected.has(entry.appid)}
						onToggleSelect={(range) => entry.appid !== undefined && toggleSelected(entry.appid, !!range)}
						candidates={entry.appid !== undefined ? candidates[String(entry.appid)] : undefined}
						busy={!!(entry.appid !== undefined && busy[entry.appid])}
						onGuess={() => guess(entry).then((ok) => ok && applyChange())}
						onSetAppid={(a) => setAppid(entry, a)}
						onPick={(c) => pick(entry, c)}
					/>
				))}
			</div>
			{shown.length > limit && (
				<div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12, padding: '10px 0' }}>
					<span style={smallMuted}>Showing {limit} of {shown.length}</span>
					<Btn onClick={() => setLimit((l) => l + PAGE_SIZE)}>Show More</Btn>
					<Btn onClick={() => setLimit(shown.length)}>Show All</Btn>
				</div>
			)}
		</div>
	);
};

// -------------------------------------------------------------------------
// Tab 2: link buttons
// -------------------------------------------------------------------------

type Preset = { name: string; url_template: string; enabled_by_default?: boolean; default?: boolean };

const SAMPLE_GAME = 'Elden Ring';
const SAMPLE_APPID = 1245620;

const SCOPES: Array<{ data: LinksScope; label: string }> = [
	{ data: 'all', label: 'All Games' },
	{ data: 'nonsteam', label: 'Non-Steam Games' },
	{ data: 'steam', label: 'Steam Games' },
];


/** `embedded`: inside the settings window's "My links" card (the list first, a compact add form under it, no headings, and no "Show the Links Box On": the Links box card has it). */
export const LinkButtonsTab = ({ embedded }: { embedded?: boolean } = {}) => {
	const [presets, setPresets] = useState<Preset[]>(() => getPresetCache());
	const [newName, setNewName] = useState('');
	const [newTemplate, setNewTemplate] = useState('');
	const [message, setMessage] = useState('');
	const [scope, setScope] = useState<LinksScope>(getLinksScope());

	const reload = () =>
		refreshPresetCache().then(() => {
			setPresets(getPresetCache().slice());
			refreshCurrentPage();
		});

	useEffect(() => {
		refreshPresetCache().then(() => setPresets(getPresetCache().slice()));
	}, []);

	// drag to re-order: pointer events on the grip; the list re-orders live while dragging and is saved on release
	const rowRefs = useRef(new Map<string, HTMLDivElement>());
	const [dragging, setDragging] = useState<string | null>(null);
	const order = useRef<Preset[]>([]);
	order.current = presets;
	const startDrag = (name: string) => (e: React.PointerEvent) => {
		if (e.button !== 0) return;
		e.preventDefault();
		const handle = e.currentTarget as HTMLElement;
		const doc = handle.ownerDocument; // listen on the document: re-ordering moves the row's DOM node, which would drop a pointer capture
		setDragging(name);
		const move = (ev: PointerEvent) => {
			const list = order.current;
			const from = list.findIndex((p) => p.name === name);
			let to = from;
			for (let i = 0; i < list.length; i++) {
				const r = rowRefs.current.get(list[i].name)?.getBoundingClientRect();
				if (r && ev.clientY >= r.top && ev.clientY < r.bottom) to = i;
			}
			if (to === from) return;
			const next = list.slice();
			next.splice(to, 0, next.splice(from, 1)[0]);
			order.current = next;
			setPresets(next);
		};
		const end = () => {
			doc.removeEventListener('pointermove', move);
			doc.removeEventListener('pointerup', end);
			doc.removeEventListener('pointercancel', end);
			setDragging(null);
			backend.reorder_presets(JSON.stringify(order.current.map((p) => p.name))).then(reload);
		};
		doc.addEventListener('pointermove', move);
		doc.addEventListener('pointerup', end);
		doc.addEventListener('pointercancel', end);
	};

	const add = () => {
		const name = newName.trim();
		const template = readLink(newTemplate);
		if (!name) return setMessage('Give the link a name.');
		if (!template) return setMessage('That is not a web address. Paste one like https://example.com/page.');
		backend
			.save_preset(name, template, true)
			.then(reload)
			.then(() => {
				setNewName('');
				setNewTemplate('');
				setMessage(TOKEN_PATTERN.test(template) ? `Added “${name}”.` : `Added “${name}”: the same page on every game. To show it on one game only, switch it off here and on from that game’s page gear.`);
			});
	};

	const addForm = (
		<div style={{ padding: '4px 4px 8px' }}>
			<div style={{ display: 'flex', gap: 10 }}>
				<div style={{ flex: 1, minWidth: 0 }}>
					<TextInput value={newName} placeholder="Name" onChange={(e) => setNewName(e.target.value)} onClear={() => setNewName('')} onKeyDown={(e) => e.key === 'Enter' && add()} />
				</div>
				<Btn variant="primary" onClick={add}>
					Add
				</Btn>
			</div>
			<div style={{ marginTop: 8 }}>
				<UrlTemplateField value={newTemplate} onChange={setNewTemplate} placeholder="Link" />
			</div>
			<LinkPreview template={newTemplate} gameName={SAMPLE_GAME} appid={SAMPLE_APPID} />
		</div>
	);
	const list = (
		<>
			{presets.map((p) => (
				<div
					key={p.name}
					ref={(el) => {
						if (el) rowRefs.current.set(p.name, el);
						else rowRefs.current.delete(p.name);
					}}
					style={{ ...rowStyle, background: dragging === p.name ? 'rgba(255,255,255,0.08)' : undefined }}
				>
					<span
						role="button"
						aria-label={`Drag to move ${presetLabel(p.name)}`}
						title="Drag to re-order"
						onPointerDown={startDrag(p.name)}
						style={{ cursor: dragging ? 'grabbing' : 'grab', opacity: 0.55, padding: '0 4px', userSelect: 'none', touchAction: 'none', letterSpacing: -2, fontSize: 16, lineHeight: 1 }}
					>
						⋮⋮
					</span>
					<div style={{ flex: 1, minWidth: 0 }}>
						<div style={{ fontWeight: 600 }}>
							{presetLabel(p.name)} {p.default && <Badge kind="info">built-in</Badge>}
						</div>
						<div style={{ ...smallMuted, fontFamily: 'monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
							{p.url_template}
						</div>
					</div>
					<Btn
						onClick={(e: React.MouseEvent) => {
							const url = applyTemplate(p.url_template, SAMPLE_APPID, SAMPLE_GAME);
							if (url) openInBrowser(e, url);
						}}
					>
						Test
					</Btn>
					<Switch
						label={`Show ${presetLabel(p.name)}`}
						checked={p.enabled_by_default ?? false}
						onChange={(checked) => backend.save_preset(p.name, p.url_template, checked).then(reload)}
					/>
					{!p.default && <Btn onClick={() => backend.delete_preset(p.name).then(reload)}>Remove</Btn>}
				</div>
			))}
		</>
	);
	if (embedded)
		return (
			<div className="gpe-mylinks">
				{list}
				<div className="gs-row gs-rowwrap" style={{ marginTop: 6 }}>
					<div className="gs-lab">
						<div className="gs-lab-l">
							<span className="t">Add a link</span>
						</div>
						<span className="gs-sub">Paste any address. Optional: click a {'{token}'} to put it in, it is filled in per game. “Test” opens a link for the sample game “Elden Ring”.</span>
					</div>
				</div>
				{addForm}
				{message && <div style={{ ...smallMuted, padding: '0 4px' }}>{message}</div>}
			</div>
		);

	return (
		<div>
			<SectionTitle hint="Paste any address. Optional: click a {token} to put it in, it’s filled in per game. “Test” on any link opens it for the sample game “Elden Ring”.">
				Add a Link
			</SectionTitle>
			{addForm}
			{message && <div style={{ ...smallMuted, padding: '0 4px' }}>{message}</div>}

			<SectionTitle hint="Quick links in a box at the top of a game page’s right column. Switch one off to hide it everywhere, or per game from the page gear.">
				Link Buttons
			</SectionTitle>
			<SettingRow label="Show the Links Box On" description="Which game pages get it.">
				<div style={{ width: 200 }}>
					<Select
						options={SCOPES}
						value={scope}
						onChange={(v) => {
							setLinksScope(v);
							setScope(v);
							refreshCurrentPage();
						}}
					/>
				</div>
			</SettingRow>
			{list}
		</div>
	);
};

// -------------------------------------------------------------------------
// Tab 3: news & updates
// -------------------------------------------------------------------------



// -------------------------------------------------------------------------
// Tab 4: behavior & backup
// -------------------------------------------------------------------------






/** Not shown (see the commented-out mount in the Artwork section); exported so the unused code stays valid. */
export function SizeFeedRow() {
	const [on, setOn] = useState(getSizeFeed());
	return (
		<SettingRow label="Help Size on Disk With Non-Steam Games" description="Lets sizes show for non-Steam games. Applies at the next Steam start.">
			<Switch
				label="Help Size on Disk with non-Steam games"
				checked={on}
				onChange={(v) => {
					setSizeFeed(v);
					setOn(v);
				}}
			/>
		</SettingRow>
	);
}







export function BackupPanel() {
	const [sel, setSel] = useState<Set<PartId>>(new Set(['matches', 'links', 'prefs', 'memory']));
	const [status, setStatus] = useState('');
	const [loaded, setLoaded] = useState<{ file: any; has: PartId[]; pick: Set<PartId>; name: string } | null>(null);
	const [restoring, setRestoring] = useState(false); // the restore dialog
	const fileRef = useRef<HTMLInputElement | null>(null);
	const [auto, setAuto] = useState(getSetBackupAuto());
	const [folder, setFolder] = useState(getSetBackupFolder());
	const [moveAsk, setMoveAsk] = useState<{ from: string; to: string; n: number } | null>(null);
	const tick = usePrefTick();
	useEffect((): void => {
		setAuto(getSetBackupAuto());
		setFolder(getSetBackupFolder());
	}, [tick]);
	const [saved, setSaved] = useState<{ dir: string; files: SavedBackup[]; error?: string } | null>(null);
	const refreshSaved = (): void => void listSettingsBackups().then(setSaved);
	useEffect(refreshSaved, []);
	const toggle = (set: Set<PartId>, id: PartId) => {
		const n = new Set(set);
		if (n.has(id)) n.delete(id);
		else n.add(id);
		return n;
	};
	const saveNow = async () => {
		if (!sel.size) return setStatus('Tick at least one item.');
		const r = await backupSettingsNow(false, PARTS.map((p) => p.id).filter((id) => sel.has(id)));
		setStatus(r.text);
		refreshSaved();
	};
	// a new folder: when the old one holds copies, offer to bring them along
	const changeFolder = async (next: string) => {
		const old = folder;
		const oldList = await listSettingsBackups();
		setSetBackupFolder(next);
		setFolder(next);
		setMoveAsk(oldList.files.length ? { from: old, to: next, n: oldList.files.length } : null);
		refreshSaved();
	};
	const transfer = async (mode: 'copy' | 'move' | 'leave') => {
		const ask = moveAsk;
		setMoveAsk(null);
		if (!ask || mode === 'leave') return;
		const r = asJson<{ ok: boolean; count?: number; error?: string }>(await backend.settings_backup_transfer(ask.from, ask.to, mode));
		setStatus(r.ok ? `${mode === 'move' ? 'Moved' : 'Copied'} ${r.count} backup${r.count === 1 ? '' : 's'} to the new folder.` : 'Could not do that: ' + (r.error ?? 'unknown error'));
		refreshSaved();
	};
	const openSaved = async (name: string) => {
		const file = await readSettingsBackup(name);
		const has = file ? partsIn(file) : [];
		if (!file || !has.length) return setStatus('Could not read ' + name + '.');
		setLoaded({ file, has, pick: new Set(has), name });
		setStatus('');
	};
	const restoreNow = async () => {
		if (!loaded) return;
		const ids = loaded.has.filter((id) => loaded.pick.has(id));
		if (!ids.length) return setStatus('Tick at least one item to restore.');
		try {
			const err = await importParts(loaded.file, ids);
			setStatus(err ? `Restored with problems: ${err}` : `Restored ${ids.length} item${ids.length === 1 ? '' : 's'}. Reopen this page to see the new values.`);
			setLoaded(null);
			setRestoring(false);
		} catch (e) {
			setStatus('Restore failed: ' + String(e));
		}
	};
	return (
		<div style={{ padding: '4px 4px 10px' }}>
			<SettingRow label="Backup Folder" description={`Where the copies are written${saved?.dir && !folder ? ` (now: ${saved.dir})` : ''}. Empty: the default folder inside the plugin folder. Reset goes back to that one.`}>
				<FolderField
					value={folder}
					title="Folder for the settings backups"
					placeholder="Default folder"
					openPath={saved?.dir}
					onCommit={(v) => void changeFolder(v)}
				/>
				<Btn disabled={!folder} onClick={() => void changeFolder('')} title="Back to the default folder">
					Reset
				</Btn>
			</SettingRow>
			{moveAsk && (
				<div className="gpe-bulkbar" style={{ margin: '4px 0 8px', flexWrap: 'wrap' }}>
					<span className="gpe-bulk-count">The old folder holds {moveAsk.n} backup{moveAsk.n === 1 ? '' : 's'}.</span>
					<span style={{ flex: 1 }} />
					<Btn onClick={() => void transfer('copy')}>Copy Them</Btn>
					<Btn onClick={() => void transfer('move')}>Move Them</Btn>
					<Btn onClick={() => void transfer('leave')}>Leave Them</Btn>
				</div>
			)}
			<div style={{ margin: '10px 0 4px', fontWeight: 600, fontSize: 13 }}>What To Back Up</div>
			<div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 8, margin: '6px 0 10px' }}>
				{PARTS.map((p) => (
					<label key={p.id} className="gpe-art-replace" title={p.hint} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
						<Switch label={p.label} checked={sel.has(p.id)} onChange={() => setSel((s) => toggle(s, p.id))} />
						<span>{p.label}</span>
					</label>
				))}
			</div>
			<div style={{ ...smallMuted, marginBottom: 8 }}>
				Backed up here: your settings and the records the plugin keeps. The pictures themselves (custom artwork) have their own backup further down. Your Steam Web API key is never written into a copy.
			</div>
			<div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
				<Btn variant="primary" onClick={() => void saveNow()} title="Writes a copy of the ticked items into the backup folder">
					Back Up Now
				</Btn>
				<Btn onClick={() => (setRestoring((r) => !r), setLoaded(null), setStatus(''))} aria-expanded={restoring}>
					Restore…
				</Btn>
				<span style={smallMuted}>{status}</span>
			</div>
			<SettingRow
				label="Back Up Automatically"
				description="Once a day, shortly after Steam starts, when something changed. The newest 20 copies are kept in the folder above."
			>
				<Switch
					label="Back up settings automatically"
					checked={auto}
					onChange={(v) => {
						setSetBackupAuto(v);
						setAuto(v);
					}}
				/>
			</SettingRow>
			{restoring && (
				<div className="gpe-art-replace" role="dialog" aria-label="Restore settings" style={{ margin: '10px 0', padding: '12px 14px', display: 'block' }}>
					<div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
						<span style={{ fontWeight: 600 }}>Restore From A Copy</span>
						<span style={{ flex: 1 }} />
						<Btn onClick={() => (setRestoring(false), setLoaded(null))}>Close</Btn>
					</div>
					{!loaded ? (
						<>
							<div style={{ ...smallMuted, marginBottom: 6 }}>Pick a copy from the backup folder (newest first), or choose a file from anywhere.</div>
							<div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
								{(saved?.files ?? []).slice(0, 10).map((f) => (
									<Btn key={f.name} onClick={() => void openSaved(f.name)}>
										{f.name.replace('steam-nativefier-settings-', '').replace('.json', '')}
									</Btn>
								))}
								{!saved?.files.length && <span style={smallMuted}>No copies in the folder yet.</span>}
								<Btn onClick={() => fileRef.current?.click()}>From A File…</Btn>
							</div>
							<input
								ref={fileRef}
								type="file"
								accept="application/json"
								style={{ display: 'none' }}
								onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
									const f = e.target.files?.[0];
									e.target.value = '';
									if (!f) return;
									f.text()
										.then((t) => {
											const file = JSON.parse(t);
											const has = partsIn(file);
											if (!has.length) return setStatus('That file is not a Steam Nativefier backup.');
											setLoaded({ file, has, pick: new Set(has), name: f.name });
											setStatus('');
										})
										.catch((er: unknown) => setStatus('Could not read that file: ' + String(er)));
								}}
							/>
						</>
					) : (
						<div className="gpe-bulkbar" style={{ flexWrap: 'wrap' }}>
							<span className="gpe-bulk-count">{loaded.name} holds:</span>
							{PARTS.filter((p) => loaded.has.includes(p.id)).map((p) => (
								<label key={p.id} className="gpe-art-replace" title={p.hint} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
									<Switch label={p.label} checked={loaded.pick.has(p.id)} onChange={() => setLoaded((l) => (l ? { ...l, pick: toggle(l.pick, p.id) } : l))} />
									<span>{p.label}</span>
								</label>
							))}
							<span style={{ flex: 1 }} />
							<Btn onClick={() => setLoaded(null)}>Back</Btn>
							<Btn variant="primary" tone="green" onClick={() => void restoreNow()}>
								Restore Ticked
							</Btn>
						</div>
					)}
				</div>
			)}
		</div>
	);
}



