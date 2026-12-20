import { withNames } from './shortcutNames';
import { useEffect, useMemo, useRef, useState } from 'react';
import { asJson } from './bridge';
import { getAppInfo, parseAppId, refreshOverrideCache } from './matchStore';
import { matchByStoreId } from './storeOrigin';

import { refreshCurrentPage } from './pageWatcher';

import { getMissingShortcuts, onInstallStatus } from './libraryList';
import { resolveSteamId3 } from './steamUser';
import { SuggestionList, useLiveSearch } from './liveSearch';

import { Btn, Select, TextInput, InfoDot } from './ui';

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
				const list = withNames(result.entries ?? []).sort((a, b) => (a.AppName ?? '').localeCompare(b.AppName ?? ''));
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

// -------------------------------------------------------------------------
// Tab 3: news & updates
// -------------------------------------------------------------------------

// -------------------------------------------------------------------------
// Tab 4: behavior & backup
// -------------------------------------------------------------------------

