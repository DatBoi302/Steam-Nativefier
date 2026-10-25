import { applyFullscreenToastsSetting } from './fullscreenToasts';
import { Field } from 'millennium';
import { useEffect, useMemo, useRef, useState } from 'react';
import { asJson } from './bridge';
import { ensureStyles, getLibraryDocument } from './dom';
import { applyTidyButtons } from './pageButtons';
import { updatePageFlags } from './pageFlags';
import { showTestAchievementToast } from './achievementNotify';
import { BUILTIN_SOUNDS } from './builtinSounds';
import { getSoundPlan, openSoundsFolder, playFile, playNativePlan, playPlan, resetSounds, scanSounds, type SoundFile } from './notifySound';
import { clearAchievementCache, getAppInfo, parseAppId, refreshOverrideCache } from './matchStore';
import { getPreferredOpenMethod, openInBrowser, setPreferredOpenMethod, type OpenMethod } from './openLink';
import { refreshCurrentPage } from './pageWatcher';
import { applyTemplate, getPresetCache, refreshPresetCache, TOKEN_PATTERN } from './presetStore';
import {
	getAboutOpenDefault,
	getCollapsePersist,
	getCommunityHubEnabled,
	getFoldStyle,
	getTidyButtons,
	setCommunityHubEnabled,
	setFoldStyle,
	setTidyButtons,
	type FoldStyle,
	setCollapsePersist,
	getAchievementColumn,
	getAchievementsEnabled,
	getAchNotifyEnabled,
	getFullscreenToastsAll,
	getToastFsMode,
	getAchSoundChoice,
	getNotifScope,
	getNativeAchSound,
	getArtAutoUpdate,
	getSizeFeed,
	getVersionLong,
	getVersionNote,
	getVersionOnline,
	getVersionPrefix,
	setVersionLong,
	setVersionNote,
	setVersionPrefix,
	setVersionOnline,
	getTierSound,
	setTierSound,
	type SoundKind,
	type SoundTier,
	setSizeFeed,
	setArtAutoUpdate,
	setNativeAchSound,
	getScope,
	setScope,
	type Scope,
	type ScopeFeature,
	setAchSoundChoice,
	setNotifScope,
	type NotifScope,
	getAchSoundVolume,
	setAchSoundVolume,
	setAchNotifyEnabled,
	setFullscreenToastsAll,
	setToastFsMode,
	type ToastFsMode,
	getDimMissing,
	getKeepIcons,
	getSaveMenuEnabled,
	setSaveMenuEnabled,
	setKeepIcons,
	setAchievementColumn,
	type AchievementColumn,
	setDimMissing,
	setAchievementsEnabled,
	getHeaderBoost,
	getHeaderBoostEnabled,
	getLogoDefault,
	getLogoScale,
	LOGO_FACTORS,
	setLogoDefault,
	setLogoScale,
	getStoreMetaEnabled,
	setStoreMetaEnabled,
	getHideNativeNotice,
	getLinkColumns,
	getLinksScope,
	getNewsBadge,
	getNewsCount,
	setNewsBadge,
	type NewsBadge,
	getNewsEnabled,
	getNewsMode,
	PLUGIN_VERSION,
	resetPrefs,
	setAboutOpenDefault,
	setHeaderBoost,
	setHeaderBoostEnabled,
	setHideNativeNotice,
	setLinkColumns,
	setLinksScope,
	setNewsCount,
	setNewsEnabled,
	setNewsMode,
	type LinksScope,
	type NewsMode,
} from './prefs';
import { applyInstallDimming, captureIconsNow, getCachedIconCount, getInstallCheckTime, getMissingShortcuts, getOfflineDrives, getScanProgress, onInstallStatus, refreshInstallStatus } from './libraryList';
import { resolveSteamId3 } from './steamUser';
import { syncStoreMeta } from './storeMeta';
import { SuggestionList, useLiveSearch } from './liveSearch';
import { EmulatorSettings, EmulatorsTab } from './emulatorsTab';
import { LibraryHealth } from './libraryHealth';
import { PlaybarCard } from './playbarSettings';
import { ApiKeysCard } from './apiKeys';
import { PlaytimeSettings } from './playtimeUi';
import { recomputeStat } from './playbarHost';
import { getSortFollows, renamedCount, setSortFollows } from './renamer';
import { ArtBackupPanel } from './artBackupPanel';
import { StylizerCard } from './stylizerSettings';
import { FolderField } from './backupFolder';
import { usePrefTick } from './prefBus';
import { openSetupWindow } from './setupWindow';
import { backupSettingsNow, listSettingsBackups, readSettingsBackup, type SavedBackup } from './settingsBackup';
import { getSetBackupAuto, getSetBackupFolder, setSetBackupAuto, setSetBackupFolder } from './prefs';
import { SteamToolsTab } from './steamToolsTab';
import { importParts, PARTS, partsIn, type PartId } from './backupParts';
import { Btn, LinkPreview, Segmented, Select, Slider, Switch, TabStrip, TextInput, UrlTemplateField, InfoDot } from './ui';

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
type GuessResult = { ok: boolean; results?: GuessCandidate[]; applied?: boolean; error?: string };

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
							? `→ ${name ?? 'Steam game'} · ${entry.override?.source === 'manual' ? 'set by you' : 'matched automatically'}`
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

const GamesTab = () => {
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
		setBusy((b) => ({ ...b, [sid]: true }));
		return backend
			.guess_appid_for_shortcut(sid, entry.AppName, steamId3 ?? '', true)
			.then(asJson<GuessResult>)
			.then((result) => {
				if (!result.ok) {
					setStatus(`Guess failed for ${entry.AppName}: ${result.error}`);
					return false;
				}
				if (result.applied && result.results?.[0]) {
					patch(sid, { appid: result.results[0].appid, name: result.results[0].name, source: 'guessed', confidence: result.results[0].confidence });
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
		backend.set_guessed_appid(sid, c.appid, c.confidence, c.name).then(() => {
			patch(sid, { appid: c.appid, name: c.name, source: 'guessed', confidence: c.confidence });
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
			<SectionTitle hint="How matching works: the plugin searches the Steam store for each non-Steam game by its name (and, if that misses, by its exe / install-folder name) and links it to the best result — that powers the Store / Community / Guides row, About and News & Updates on its page. Wrong or missing? Type its AppID (the number in its Steam store URL) or click Guess to see candidates. You can also fix it from the gear on the game’s own page.">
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
						{bulkRunning && progress ? `Matching ${progress.done + 1} of ${progress.total}…` : selected.size === 0 ? 'Tip: Shift+click selects a range.' : status}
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


const LinkButtonsTab = () => {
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
		const template = newTemplate.trim();
		if (!name) return setMessage('Give the link a name.');
		if (!TOKEN_PATTERN.test(template)) return setMessage('The URL needs a {token} — click one above to insert it.');
		backend
			.save_preset(name, template, true)
			.then(reload)
			.then(() => {
				setNewName('');
				setNewTemplate('');
				setMessage(`Added “${name}”.`);
			});
	};

	return (
		<div>
			<SectionTitle hint="Click a {token} to put it in the URL — it’s filled in per game. “Test” on any link opens it for the sample game “Elden Ring”.">
				Add a Link
			</SectionTitle>
			<div style={{ padding: '4px 4px 8px' }}>
				<div style={{ display: 'flex', gap: 10 }}>
					<div style={{ flex: 1, minWidth: 0 }}>
						<TextInput
							value={newName}
							placeholder="Name"
							onChange={(e) => setNewName(e.target.value)}
							onClear={() => setNewName('')}
							onKeyDown={(e) => e.key === 'Enter' && add()}
						/>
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
			{message && <div style={{ ...smallMuted, padding: '0 4px' }}>{message}</div>}

			<SectionTitle hint="Quick links shown in a Links box at the top of the right column of a game’s page. Switch a link off here to hide it everywhere; the gear on a game’s page can switch links for just that game.">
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
						aria-label={`Drag to move ${p.name}`}
						title="Drag to re-order"
						onPointerDown={startDrag(p.name)}
						style={{ cursor: dragging ? 'grabbing' : 'grab', opacity: 0.55, padding: '0 4px', userSelect: 'none', touchAction: 'none', letterSpacing: -2, fontSize: 16, lineHeight: 1 }}
					>
						⋮⋮
					</span>
					<div style={{ flex: 1, minWidth: 0 }}>
						<div style={{ fontWeight: 600 }}>
							{p.name} {p.default && <Badge kind="info">built-in</Badge>}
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
						label={`Show ${p.name}`}
						checked={p.enabled_by_default ?? false}
						onChange={(checked) => backend.save_preset(p.name, p.url_template, checked).then(reload)}
					/>
					{!p.default && <Btn onClick={() => backend.delete_preset(p.name).then(reload)}>Remove</Btn>}
				</div>
			))}
		</div>
	);
};

// -------------------------------------------------------------------------
// Tab 3: news & updates
// -------------------------------------------------------------------------

const NEWS_MODES: Array<{ data: NewsMode; label: string }> = [
	{ data: 'updates', label: 'Update History (Patch Notes & Updates)' },
	{ data: 'news', label: 'Official News' },
	{ data: 'all', label: 'Everything (Incl. Press & Third-Party)' },
];

const NewsTab = () => {
	const [enabled, setEnabled] = useState(getNewsEnabled());
	const [mode, setMode] = useState<NewsMode>(getNewsMode());
	const [count, setCount] = useState(getNewsCount());
	const [badge, setBadge] = useState<NewsBadge>(getNewsBadge());
	const changed = useRef(false);

	useEffect(() => {
		if (changed.current) refreshCurrentPage();
	}, [enabled, mode, count, badge]);

	return (
		<div>
			<SectionTitle hint="For non-Steam games matched to a Steam game: a section on the game’s page, like a real game’s. Pulled from that game’s Steam announcements.">
				News & Updates
			</SectionTitle>
			<SettingRow label="Show News & Updates Section">
				<Switch
					label="Show News & Updates Section"
					checked={enabled}
					onChange={(v) => {
						changed.current = true;
						setNewsEnabled(v);
						setEnabled(v);
					}}
				/>
			</SettingRow>
			<SettingRow
				label="Content"
				description="“Update history” shows posts Steam tags as patch notes plus official posts whose titles look like updates (patch, hotfix, version numbers…). If a game has none, the latest official announcements are shown instead."
			>
				<div style={{ width: 280 }}>
					<Select
						options={NEWS_MODES}
						value={mode}
						disabled={!enabled}
						onChange={(v) => {
							changed.current = true;
							setNewsMode(v);
							setMode(v);
						}}
					/>
				</div>
			</SettingRow>
			<SettingRow label="New Chip" description="The NEW chip on the News header shows for posts from the last 14 days you haven’t seen yet. Clicking it marks them as read.">
				<div style={{ width: 280 }}>
					<Select<NewsBadge>
						label="New chip"
						options={[
							{ data: 'viewed', label: 'Clear After I View the Game' },
							{ data: 'click', label: 'Clear When I Click It' },
							{ data: 'time', label: 'Last 14 Days (No Clearing)' },
							{ data: 'off', label: 'Never Show' },
						]}
						value={badge}
						disabled={!enabled}
						onChange={(v) => {
							changed.current = true;
							setNewsBadge(v);
							setBadge(v);
						}}
					/>
				</div>
			</SettingRow>
			<SettingRow label="Maximum Posts" description="How many posts the News & Updates section can list on a game page (the first 5 show; “Load more” reveals the rest).">
				<Slider
					value={count}
					min={5}
					max={50}
					step={5}
					disabled={!enabled}
					label="Maximum posts"
					onChange={(v) => {
						changed.current = true;
						setNewsCount(v);
						setCount(v);
					}}
				/>
			</SettingRow>
		</div>
	);
};

// -------------------------------------------------------------------------
// Tab 4: behavior & backup
// -------------------------------------------------------------------------

const OPEN_METHODS: Array<{ data: OpenMethod; label: string }> = [
	{ data: 'steam', label: 'Open in Steam' },
	{ data: 'browser', label: 'Open in Browser' },
];

const ACH_COLUMNS: Array<{ data: AchievementColumn; label: string }> = [
	{ data: 'left', label: 'Left' },
	{ data: 'right', label: 'Right' },
];

const COLUMN_OPTIONS = [2, 3, 4].map((n) => ({ data: n, label: `${n} Columns` }));

const SCOPE_OPTIONS: Array<{ data: Scope; label: string }> = [
	{ data: 'all', label: 'Steam & Non-Steam' },
	{ data: 'steam', label: 'Steam Games Only' },
	{ data: 'nonsteam', label: 'Non-Steam Only' },
];

/** Which kind of game page a feature runs on (Steam games / non-Steam games / both). Applies to the open page at once. */
function ScopeSelect({ feature, disabled, onChange }: { feature: ScopeFeature; disabled?: boolean; onChange?: () => void }) {
	const [scope, setScopeState] = useState<Scope>(getScope(feature));
	return (
		<div style={{ width: 200 }}>
			<Select<Scope>
				label={`${feature} applies to`}
				options={SCOPE_OPTIONS}
				value={scope}
				disabled={disabled}
				onChange={(v) => {
					setScope(feature, v);
					setScopeState(v);
					onChange?.();
					refreshCurrentPage();
				}}
			/>
		</div>
	);
}

/** Not shown (see the commented-out mount in the Artwork section); exported so the unused code stays valid. */
export function SizeFeedRow() {
	const [on, setOn] = useState(getSizeFeed());
	return (
		<SettingRow label="Help Size on Disk With Non-Steam Games" description="Tells the Size on Disk plugin where each non-Steam game lives (it otherwise waits for Steam to answer and sometimes gives up). Folders it already knows, or you cleared there, are left alone. Applies at the next Steam start.">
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

function LogoDefaultRow({ scope, label }: { scope: 'steam' | 'nonsteam'; label: string }) {
	const [v, setV] = useState(getLogoDefault(scope));
	return (
		<SettingRow label={label} description="Off keeps the logo as Steam draws it. 1.25× to 2× makes custom logos that much bigger.">
			<Segmented
				label={label}
				options={LOGO_FACTORS.map((f) => ({ data: f, label: f === 0 ? 'Off' : `${f}×` }))}
				value={v}
				onChange={(x) => {
					setLogoDefault(scope, Number(x));
					setV(Number(x));
					updatePageFlags();
				}}
			/>
		</SettingRow>
	);
}

function VersionRows() {
	const [prefix, setPrefix] = useState(getVersionPrefix());
	const [note, setNote] = useState(getVersionNote());
	const [long, setLong] = useState(getVersionLong());
	const [online, setOnline] = useState(getVersionOnline());
	return (
		<>
			<SettingRow label="Check Steam for the Newest Version" description="Asks api.steamcmd.net (a public mirror of Steam’s app info) which build is the newest public one. Only the game’s AppID is sent. Off: the installed version only.">
				<Switch
					label="Check Steam for the newest version"
					checked={online}
					onChange={(v) => {
						setVersionOnline(v);
						setOnline(v);
						refreshCurrentPage();
					}}
				/>
			</SettingRow>
			<SettingRow label="Show “Build” Before the Number" description="Steam games: “Build 4710954” or just “4710954”.">
				<Switch
					label="Show Build before the number"
					checked={prefix}
					onChange={(v) => {
						setVersionPrefix(v);
						setPrefix(v);
						recomputeStat('version');
					}}
				/>
			</SettingRow>
			<SettingRow label="Show the “latest” / “update” Note" description="The short note after a Steam game’s build number. Off: the number only (it still turns green or amber).">
				<Switch
					label="Show the latest or update note"
					checked={note}
					onChange={(v) => {
						setVersionNote(v);
						setNote(v);
						recomputeStat('version');
					}}
				/>
			</SettingRow>
			<SettingRow label="Long Version Text" description="Wrap: a long value goes onto a second line. Shorten: it is cut with … (the full text stays in the tooltip).">
				<Segmented
					label="Long version text"
					options={[
						{ data: 'wrap', label: 'Wrap' },
						{ data: 'cut', label: 'Shorten' },
					]}
					value={long}
					onChange={(v) => {
						setVersionLong(v === 'cut' ? 'cut' : 'wrap');
						setLong(v === 'cut' ? 'cut' : 'wrap');
						recomputeStat('version');
					}}
				/>
			</SettingRow>
		</>
	);
}

function ArtAutoRow() {
	const [on, setOn] = useState(getArtAutoUpdate());
	return (
		<SettingRow label="Keep Official Artwork Current" description="When a game page opens, replaces the official pictures this plugin applied if Steam’s own changed. Your own custom art is never touched.">
			<Switch
				label="Keep official artwork current"
				checked={on}
				onChange={(v) => {
					setArtAutoUpdate(v);
					setOn(v);
				}}
			/>
		</SettingRow>
	);
}

const GamePageTab = () => {
	const [hideNotice, setHideNotice] = useState(getHideNativeNotice());
	const [hdrOn, setHdrOn] = useState(getHeaderBoostEnabled());
	const [hdrK, setHdrK] = useState(getHeaderBoost());
	const [logoScale, setLogoScaleState] = useState(getLogoScale());
	const [aboutOpen, setAboutOpen] = useState(getAboutOpenDefault());
	const [foldPersist, setFoldPersist] = useState(getCollapsePersist());
	const [communityHub, setCommunityHub] = useState(getCommunityHubEnabled());
	const [tidy, setTidy] = useState(getTidyButtons());
	const [foldStyle, setFoldStyleState] = useState<FoldStyle>(getFoldStyle());
	return (
		<div>
			<SectionTitle hint="How the page looks: header, artwork and the button row.">Layout</SectionTitle>
			<SettingRow label="Hide Steam’s “Non-Steam Game” Notice" description="Replaces the box saying detailed information is unavailable with this plugin’s sections.">
				<Switch
					label="Hide Steam’s Non-Steam Notice"
					checked={hideNotice}
					onChange={(v) => {
						setHideNativeNotice(v);
						setHideNotice(v);
						refreshCurrentPage();
					}}
				/>
			</SettingRow>
			<SettingRow label="Taller Artwork Header" description="Steam gives non-Steam game pages a shorter header (logo + background art) than real games. Turn this on to use the same height a real game gets.">
				<Switch
					label="Taller Artwork Header"
					checked={hdrOn}
					onChange={(v) => {
						setHeaderBoostEnabled(v);
						setHdrOn(v);
						updatePageFlags();
					}}
				/>
			</SettingRow>
			<SettingRow label="Header Height" description="0 is Steam’s own height for non-Steam games; 100 is exactly a real game’s header, the maximum. Below 0 makes it shorter.">
				<Slider
					value={hdrK}
					min={-100}
					max={100}
					step={5}
					disabled={!hdrOn}
					label="Header height"
					format={(v) => (v === 100 ? 'Max' : v === 0 ? 'Default' : String(v))}
					onChange={(v) => {
						setHeaderBoost(v);
						setHdrK(v);
						updatePageFlags();
					}}
				/>
			</SettingRow>
			<SettingRow label="Scale Logo With Header" description="Off: the logo keeps the size it had before the header grew. On: it grows with the header, like a real game’s logo.">
				<Switch
					label="Scale Logo With Header"
					checked={logoScale}
					disabled={!hdrOn}
					onChange={(v) => {
						setLogoScale(v);
						setLogoScaleState(v);
						updatePageFlags();
					}}
				/>
			</SettingRow>
			<SectionTitle hint="A default size for custom logos (from SteamGridDB or your own file) on game pages that have no logo position of their own. The logo grows from its corner.">Page Logos</SectionTitle>
			<LogoDefaultRow scope="steam" label="Steam Games: Custom Logo Size" />
			<LogoDefaultRow scope="nonsteam" label="Non-Steam Games: Custom Logo Size" />
			<SettingRow label="Tidy Page Buttons" description="Puts the button row on a game page in a fixed order (fold all, About, favourite, Manage) and moves the SteamGridDB (SG) and Collections+ (C+) buttons into the Manage menu, as entries that open the same thing. Off: the row stays as Steam and the other plugins make it.">
				<ScopeSelect feature="tidy" disabled={!tidy} onChange={applyTidyButtons} />
				<Switch
					label="Tidy Page Buttons"
					checked={tidy}
					onChange={(v) => {
						setTidyButtons(v);
						setTidy(v);
						applyTidyButtons();
					}}
				/>
			</SettingRow>
			<SectionTitle hint="Folding, remembering and the panels under the play bar.">Widgets</SectionTitle>
			<SettingRow label="Foldable Widgets" description="Click a widget’s title on a game page (or the button next to the heart) to fold it down to its header. Choose which pages get this: games from Steam’s store, non-Steam games, or both.">
				<ScopeSelect feature="fold" />
			</SettingRow>
			<SettingRow label="Widget Fold Animation" description="How a widget folds on a game page. Slide: only the height moves (safest). Fade: the content fades as well, can flash black on some GPUs or page colours. Instant: no animation.">
				<Segmented<FoldStyle>
					label="Widget fold animation"
					options={[
						{ data: 'slide', label: 'Slide' },
						{ data: 'fade', label: 'Fade' },
						{ data: 'instant', label: 'Instant' },
					]}
					value={foldStyle}
					onChange={(v) => {
						setFoldStyle(v);
						setFoldStyleState(v);
					}}
				/>
			</SettingRow>
			<SettingRow label="Community Content Widget" description="Non-Steam games matched to a Steam game: Steam’s own Community Content section (screenshots, videos, artwork, guides) at the bottom of the page, like a real game’s.">
				<Switch
					label="Community Content Widget"
					checked={communityHub}
					onChange={(v) => {
						setCommunityHubEnabled(v);
						setCommunityHub(v);
						refreshCurrentPage();
					}}
				/>
			</SettingRow>
			<SettingRow label="Default Widget State Persistence" description="Fold any widget on a game page by clicking its title (or all of them with the button next to the heart). On: games remember which widgets are folded. Off: every visit starts unfolded. A game’s gear menu can override this per game.">
				<Switch
					label="Default Widget State Persistence"
					checked={foldPersist}
					onChange={(v) => {
						setCollapsePersist(v);
						setFoldPersist(v);
					}}
				/>
			</SettingRow>
			<SettingRow label="Open the About Panel by Default" description="The panel with the game’s description, developer and features, toggled by “About” in the links row.">
				<Switch
					label="Open the About Panel by Default"
					checked={aboutOpen}
					onChange={(v) => {
						setAboutOpenDefault(v);
						setAboutOpen(v);
						refreshCurrentPage();
					}}
				/>
			</SettingRow>
			<SectionTitle hint="Steam keeps no play time for non-Steam games: the plugin counts it and feeds Steam’s own boxes.">Play Time</SectionTitle>
			<PlaytimeSettings />
			<SectionTitle hint="Keys for the services the plugin can use when you have an account there. The Steam Web API key is only used to fetch a game’s stats list for the emulator.">API Keys</SectionTitle>
			<ApiKeysCard />
			<SectionTitle hint="Official pictures applied from a game’s Page Settings → Game Artwork.">Artwork</SectionTitle>
			<ArtAutoRow />
			<StylizerCard />
			{/* "Help Size on Disk with non-Steam games": hidden, our own Size on Disk stat replaced that plugin (see getSizeFeed in prefs.ts)
			<SizeFeedRow /> */}
			<SectionTitle hint="The stats next to the Play button: switch them off or drag them into the order you like, for Steam games and non-Steam games separately. Steam’s own boxes can be moved and hidden too.">Play Bar</SectionTitle>
			<PlaybarCard />
			<VersionRows />
		</div>
	);
};

function TierSoundRow({ tier, kind, label, description, disabled, soundList }: { tier: SoundTier; kind: SoundKind; label: string; description: string; disabled: boolean; soundList: SoundFile[] }) {
	const [v, setV] = useState(getTierSound(tier, kind));
		useEffect(() => setV(getTierSound(tier, kind)), [tier, kind]);
	const [, bump] = useState(0);
	const play = async () => {
		setTierSound(tier, v, kind);
		if (v === 'same' && kind === 'steam') {
			await playNativePlan();
			bump((n) => n + 1);
			return;
		}
		const c = v === 'same' ? getSoundPlan() : v === 'native' ? { steam: true } : v === 'none' ? { steam: false } : { steam: false, path: v };
		if (c.path) await playFile(c.path);
		else if (c.steam) await playPlan();
		bump((n) => n + 1);
	};
	return (
		<SettingRow label={label} description={description}>
			<div style={{ width: 220 }}>
				<Select<string>
					label={label}
					disabled={disabled}
					options={[
						{ data: 'same', label: kind === 'steam' ? 'Same as the Steam Sound' : 'Same as Above' },
						{ data: 'native', label: 'Steam (Default)' },
						{ data: 'none', label: 'None' },
						...BUILTIN_SOUNDS.map((b) => ({ data: `builtin:${b.id}`, label: `${b.label} (built-in)` })),
						...soundList.map((f) => ({ data: f.name, label: f.name.replace(/\.[^.]+$/, '') })),
					]}
					value={v}
					onChange={(x) => {
						setTierSound(tier, x, kind);
						setV(x);
					}}
				/>
			</div>
			<Btn disabled={disabled || v === 'none'} onClick={() => void play()}>
				Play
			</Btn>
		</SettingRow>
	);
}

const AchievementsTab = () => {
	const [achievements, setAchievements] = useState(getAchievementsEnabled());
	const [achColumn, setAchColumn] = useState<AchievementColumn>(getAchievementColumn());
	const [achNotify, setAchNotify] = useState(getAchNotifyEnabled());
	const [fsToasts, setFsToasts] = useState(getFullscreenToastsAll());
	const [fsMode, setFsMode] = useState<ToastFsMode>(getToastFsMode());
	const [soundChoice, setSoundChoice] = useState(getAchSoundChoice());
	const [soundList, setSoundList] = useState<SoundFile[]>([]);
	const [soundVol, setSoundVol] = useState(getAchSoundVolume());
	const [notifScope, setNotifScopeState] = useState<NotifScope>(getNotifScope());
	const [nativeSound, setNativeSound] = useState(getNativeAchSound());
	const [nativeMsg, setNativeMsg] = useState('');
	const [soundMsg, setSoundMsg] = useState('');
	const [soundKind, setSoundKind] = useState<SoundKind>('nonsteam');
	const scanSoundFolder = async () => {
		resetSounds();
		const r = await scanSounds();
		setSoundList(r.files);
		setSoundMsg(r.files.length ? `${r.files.length} sound${r.files.length === 1 ? '' : 's'} found` : 'No sounds in the folder yet');
		return r.files;
	};
	useEffect(() => {
		void scanSoundFolder();
	}, []);
	const playCurrent = () => playPlan(); // the sound only (Steam's own included); the toast has its own Test button
	const [achFolders, setAchFolders] = useState('');
	const [achFoldersNote, setAchFoldersNote] = useState('');
	useEffect(() => {
		backend
			.get_achievement_config()
			.then(asJson<{ folders?: string[] }>)
			.then((c) => setAchFolders((c.folders ?? []).join('\n')))
			.catch(() => undefined);
	}, []);
	return (
		<div>
			<SectionTitle hint="Unlocks are read from the save files of Steam emulators, so they appear for non-Steam games matched to a Steam game.">Achievements</SectionTitle>
			<SettingRow label="Show Achievements" description="For non-Steam games matched to a Steam game: unlocked achievements read from the save files Steam emulators (Goldberg / GSE, CODEX / RUNE, OnlineFix, EMPRESS, …) already keep on this PC, with names, icons and rarity from Steam. Appears only when a save is found. Read-only.">
				<Switch
					label="Show Achievements"
					checked={achievements}
					onChange={(v) => {
						setAchievementsEnabled(v);
						setAchievements(v);
						refreshCurrentPage();
					}}
				/>
			</SettingRow>
			<SettingRow label="Achievements Column" description="Where the Achievements section goes on a game’s page: the right column like Steam’s own, or the left. (Also in the gear on a game’s page.)">
				<Segmented
					label="Achievements column"
					options={ACH_COLUMNS}
					value={achColumn}
					onChange={(v) => {
						setAchievementColumn(v);
						setAchColumn(v);
						refreshCurrentPage();
					}}
				/>
			</SettingRow>
			<SettingRow label="Extra Achievement Folders" description="Other places to look for achievement saves, one folder per line — searched for every game, on top of the usual emulator locations and the folders Achievement Watcher watches. A single game’s save can be set from the gear on its page.">
				<div style={{ width: 300, display: 'flex', flexDirection: 'column', gap: 6 }}>
					<textarea
						className="gpe-input"
						spellCheck={false}
						rows={3}
						style={{ height: 'auto', padding: '6px 9px', resize: 'vertical' }}
						placeholder={'D:/Games/Saves\nE:/Emulator/Achievements'}
						value={achFolders}
						onChange={(e) => {
							setAchFolders(e.target.value);
							setAchFoldersNote('');
						}}
					/>
					<div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
						<Btn
							onClick={() =>
								backend.set_achievement_folders(achFolders).then(() => {
									clearAchievementCache();
									refreshCurrentPage();
									setAchFoldersNote('Saved.');
								})
							}
						>
							Save Folders
						</Btn>
						<span style={smallMuted}>{achFoldersNote}</span>
					</div>
				</div>
			</SettingRow>
			<SectionTitle hint="The Steam-style toast and its sound. Non-Steam games use the sound below; Steam draws the toast of games from its store, and its sound can be set separately.">Notifications</SectionTitle>
			<SettingRow label="Achievement Notifications" description="A Steam-style “Achievement Unlocked” toast when a matched non-Steam game unlocks something while it’s running. Checked every few seconds, only while such a game is open.">
				<Btn onClick={showTestAchievementToast} title="Shows a sample notification, with the sound chosen below">Test Toast</Btn>
				<Switch
					label="Achievement Notifications"
					checked={achNotify}
					onChange={(v) => {
						setAchNotifyEnabled(v);
						setAchNotify(v);
					}}
				/>
			</SettingRow>
			<SettingRow
				label="When a Game Is Fullscreen"
				description="A notification on top of a fullscreen game can knock it out of fullscreen (The Last Flight does). Wait: the sound plays at once and the notification shows when you leave the game. Right away: it shows over the game."
			>
				<Segmented<ToastFsMode>
					label="When a game is fullscreen"
					options={[
						{ data: 'wait', label: 'Wait Until I Leave' },
						{ data: 'now', label: 'Show Right Away' },
					]}
					value={fsMode}
					onChange={(v) => {
						setToastFsMode(v);
						setFsMode(v);
					}}
				/>
			</SettingRow>
			<SettingRow label="Steam’s Own Notifications Over Fullscreen Games" description="Steam hides its own toasts (friends, downloads, achievements of games from its store) while a fullscreen game is on the main monitor. On: they are shown anyway, like the separate “Fullscreen Notifications Fix” plugin (turn that one off). Works only in borderless fullscreen, and the toast window can take the focus from the game: some games then minimize. Our own unlock toasts for non-Steam games are always shown over fullscreen games.">
				<Switch
					label="Steam’s own notifications over fullscreen games"
					checked={fsToasts}
					onChange={(v) => {
						setFullscreenToastsAll(v);
						setFsToasts(v);
						applyFullscreenToastsSetting();
					}}
				/>
			</SettingRow>
				<SettingRow label="Sounds For" description="The sound settings below are kept separately for games from Steam’s store and for non-Steam games.">
					<Segmented<SoundKind>
						label="Sounds for"
						options={[
							{ data: 'nonsteam', label: 'Non-Steam Games' },
							{ data: 'steam', label: 'Steam Games' },
						]}
						value={soundKind}
						onChange={setSoundKind}
					/>
				</SettingRow>
				{soundKind === 'nonsteam' ? (
					<>
							<SettingRow label="Notification Sound (Non-Steam Games)" description={soundMsg || 'Steam’s own sound, silence, one of the built-in sounds, or a file from the custom_sounds folder (mp3, wav, ogg, flac; up to 1.5 MB).'}>
					<div style={{ width: 220 }}>
						<Select<string>
							label="Notification sound"
							disabled={!achNotify}
							options={[
								{ data: 'native', label: 'Steam (Default)' },
								{ data: 'none', label: 'None' },
								...BUILTIN_SOUNDS.map((b) => ({ data: `builtin:${b.id}`, label: `${b.label} (built-in)` })),
								...soundList.map((f) => ({ data: f.name, label: f.name.replace(/\.[^.]+$/, '') })),
								...(soundChoice !== 'native' && soundChoice !== 'none' && !soundChoice.startsWith('builtin:') && !soundList.some((f) => f.name === soundChoice) ? [{ data: soundChoice, label: soundChoice + ' (missing)' }] : []),
							]}
							value={soundChoice}
							onChange={(v) => {
								setAchSoundChoice(v);
								setSoundChoice(v);
								setSoundMsg('');
							}}
						/>
					</div>
					<Btn disabled={!achNotify} onClick={() => void scanSoundFolder()}>
						Scan
					</Btn>
					<Btn disabled={!achNotify || soundChoice === 'none'} onClick={() => void playCurrent()}>
						Play
					</Btn>
					<Btn onClick={() => void openSoundsFolder()}>Open Folder</Btn>
				</SettingRow>
					</>
				) : (
					<>
			<SettingRow label="Notification Sound (Steam Games)" description={nativeMsg || 'Steam draws the achievement toast of a game from its store itself; this is the sound that plays with it. “Same as Non-Steam” follows the sound above.'}>
				<div style={{ width: 220 }}>
					<Select<string>
						label="Notification sound for Steam games"
						options={[
							{ data: 'native', label: 'Steam (Default)' },
							{ data: 'same', label: 'Same as Non-Steam Games' },
							{ data: 'none', label: 'None' },
							...BUILTIN_SOUNDS.map((b) => ({ data: `builtin:${b.id}`, label: `${b.label} (built-in)` })),
							...soundList.map((f) => ({ data: f.name, label: f.name.replace(/\.[^.]+$/, '') })),
							...(nativeSound !== 'native' && nativeSound !== 'same' && nativeSound !== 'none' && !nativeSound.startsWith('builtin:') && !soundList.some((f) => f.name === nativeSound) ? [{ data: nativeSound, label: nativeSound + ' (missing)' }] : []),
						]}
						value={nativeSound}
						onChange={(v) => {
							setNativeAchSound(v);
							setNativeSound(v);
							setNativeMsg('');
						}}
					/>
				</div>
				<Btn disabled={nativeSound === 'none'} onClick={() => void playNativePlan()}>
					Play
				</Btn>
			</SettingRow>
					</>
				)}
				<TierSoundRow tier="rare" kind={soundKind} label="Rare Achievements" description="A different sound for achievements few players have (under 10%). “Same” uses the sound above." disabled={soundKind === 'nonsteam' && !achNotify} soundList={soundList} />
				<TierSoundRow tier="ultra" kind={soundKind} label="Ultra Rare Achievements" description="A sound for the very rarest unlocks (under 2%)." disabled={soundKind === 'nonsteam' && !achNotify} soundList={soundList} />
				<SettingRow label="Sound Volume" description="Volume of a custom sound (Steam’s own sound has no volume setting).">
				<Slider
					value={soundVol}
					min={0}
					max={100}
					step={5}
					disabled={!achNotify || !getSoundPlan().path}
					label="Sound volume"
					format={(v) => `${v}%`}
					onChange={(v) => {
						setAchSoundVolume(v);
						setSoundVol(v);
					}}
				/>
			</SettingRow>
			<SettingRow label="Other Steam Notifications" description="Sound of Steam’s own toasts (friend messages, downloads...): keep Steam’s, use the sound above, or silence them.">
				<div style={{ width: 200 }}>
					<Select<NotifScope>
						label="Other Steam notifications"
						options={[
							{ data: 'steam', label: 'Steam (Default)' },
							{ data: 'same', label: 'Use Sound Above' },
							{ data: 'none', label: 'Silent' },
						]}
						value={notifScope}
						onChange={(v) => {
							setNotifScope(v);
							setNotifScopeState(v);
						}}
					/>
				</div>
			</SettingRow>
		</div>
	);
};

function BackupPanel() {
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

function RenameSettings() {
	const [sort, setSort] = useState(getSortFollows());
	const [n, setN] = useState(renamedCount());
	return (
		<SettingRow label="Renamed Games Sort by Their New Name" description={`${n} game${n === 1 ? '' : 's'} renamed so far (a game’s Page Settings → Library Name). With this on, the library list is ordered by the new names; your own sort names are put back when you reset a game.`}>
			<Switch
				label="Renamed games sort by their new name"
				checked={sort}
				onChange={(v) => {
					setSortFollows(v);
					setSort(v);
					setN(renamedCount());
				}}
			/>
		</SettingRow>
	);
}

const LibraryTab = () => {
	const [storeMeta, setStoreMeta] = useState(getStoreMetaEnabled());
	const [dimMissing, setDimMissingState] = useState(getDimMissing());
	const [keepIcons, setKeepIconsState] = useState(getKeepIcons());
	const [capturing, setCapturing] = useState(false);
	const [saveMenu, setSaveMenu] = useState(getSaveMenuEnabled());
	const [, tickInstall] = useState(0);
	const [checking, setChecking] = useState(false);
	useEffect(() => onInstallStatus(() => tickInstall((n) => n + 1)), []);
	const [confirmReset, setConfirmReset] = useState(false);
	const [resetNote, setResetNote] = useState('');
	return (
		<div>
			<SectionTitle hint="What in your non-Steam library needs attention. Click a number for the list, click a game to open it.">Library Health</SectionTitle>
			<LibraryHealth />
			<SectionTitle>Library Names</SectionTitle>
			<RenameSettings />
			<SectionTitle>Library List</SectionTitle>
			<SettingRow
				label="Treat Missing Non-Steam Games as Uninstalled"
				description={`Dims a non-Steam game whose exe is gone, leaves it out of the “Installed” filter, and shows “Not Installed” on its page. Checked shortly after Steam starts, when you open a game, and with Check Now.${
					getInstallCheckTime()
						? ` Last check: ${getMissingShortcuts().size} not installed${getOfflineDrives().length ? `; games on ${getOfflineDrives().join(', ')} skipped (drive not connected)` : ''}.`
						: ''
				}`}
			>
				<Btn
					disabled={checking}
					onClick={() => {
						setChecking(true);
						refreshInstallStatus().finally(() => setChecking(false));
					}}
				>
					{checking ? (getScanProgress() ? `Checking… ${getScanProgress()?.done}/${getScanProgress()?.total}` : 'Checking…') : 'Check Now'}
				</Btn>
				<Switch
					label="Treat missing non-Steam games as uninstalled"
					checked={dimMissing}
					onChange={(v) => {
						setDimMissing(v);
						setDimMissingState(v);
						applyInstallDimming();
						updatePageFlags();
					}}
				/>
			</SettingRow>

			<SettingRow
				label="Open Save Location in the Game Menu"
				description="Adds “Open save location” next to “Browse local files” in Steam’s game menu (right-click a game, or the gear on its page → Manage), for Steam and non-Steam games. Paths come from PCGamingWiki and only ones that exist on this PC are offered; for matched non-Steam games the achievement save folders are listed too."
			>
				<ScopeSelect feature="savemenu" disabled={!saveMenu} />
				<Switch
					label="Open save location in the game menu"
					checked={saveMenu}
					onChange={(v) => {
						setSaveMenuEnabled(v);
						setSaveMenu(v);
					}}
				/>
			</SettingRow>

			<SettingRow
				label="Remember Game Icons"
				description={`Steam draws a non-Steam game’s list icon from its exe, so it turns into a grey square once the exe is gone. This keeps a copy of each icon while the game exists and keeps showing it afterwards. ${getCachedIconCount()} remembered so far (a game whose exe is already gone can’t be remembered). “Capture Now” scrolls the game list once so every game’s icon is saved.`}
			>
				<Btn
					disabled={!keepIcons || capturing}
					onClick={() => {
						setCapturing(true);
						captureIconsNow().finally(() => setCapturing(false));
					}}
				>
					{capturing ? 'Scrolling…' : 'Capture Now'}
				</Btn>
				<Switch
					label="Remember game icons"
					checked={keepIcons}
					onChange={(v) => {
						setKeepIcons(v);
						setKeepIconsState(v);
						applyInstallDimming();
					}}
				/>
			</SettingRow>

			<SettingRow
				label="Steam Tags & Features for Matched Games"
				description="Gives a matched game its Steam match’s tags and features (Single-player, Co-op, Indie …) so Steam’s own filters and collections include it. Looked up a few at a time, remembered for 30 days."
			>
				<Switch
					label="Steam Tags and Features for Matched Games"
					checked={storeMeta}
					onChange={(v) => {
						setStoreMetaEnabled(v);
						setStoreMeta(v);
						void syncStoreMeta();
					}}
				/>
			</SettingRow>

			<SectionTitle hint="Your settings and the plugin’s records, saved as one file per backup into the folder below. Restore reads them back.">Backup</SectionTitle>
			<BackupPanel />
			<SectionTitle hint="The pictures themselves. The settings backup above only holds records about them.">Artwork Backup</SectionTitle>
			<ArtBackupPanel />
			<SectionTitle>About</SectionTitle>
			<SettingRow
				label={`Steam Nativefier ${PLUGIN_VERSION}`}
				description={resetNote || 'Native-style game pages for non-Steam games, News & Updates, About panel and quick links. Reset forgets the display preferences on this page (not your matches, links, backups, saved icons, fold memory or emulator profile).'}
			>
				<Btn
					onClick={() => {
						if (!confirmReset) {
							setConfirmReset(true);
							setTimeout(() => setConfirmReset(false), 4000);
							return;
						}
						resetPrefs();
						setConfirmReset(false);
						setResetNote('Preferences reset — reopen this page to see the defaults.');
						refreshCurrentPage();
					}}
				>
					{confirmReset ? 'Click Again to Confirm' : 'Reset Preferences'}
				</Btn>
			</SettingRow>
			<Field label=" " bottomSeparator="none" />
		</div>
	);
};

const LinksExtras = () => {
	const [openMethod, setOpenMethod] = useState<OpenMethod>(getPreferredOpenMethod('custom'));
	const [nativeOpenMethod, setNativeOpenMethod] = useState<OpenMethod>(getPreferredOpenMethod('native'));
	const [newsOpenMethod, setNewsOpenMethod] = useState<OpenMethod>(getPreferredOpenMethod('news'));
	const [cols, setCols] = useState(getLinkColumns());
	return (
		<div>
			<SectionTitle hint="How the Links box on a game page is laid out.">Links Box</SectionTitle>
			<SettingRow label="Links Box Columns" description="How many columns the Links box in the right column uses.">
				<div style={{ width: 160 }}>
					<Select
						options={COLUMN_OPTIONS}
						value={cols}
						onChange={(v) => {
							setLinkColumns(v);
							setCols(v);
							refreshCurrentPage();
						}}
					/>
				</div>
			</SettingRow>

			<SectionTitle hint="Right-click any button for a menu with every option (open in Steam, open in browser, copy link).">Clicking a Button</SectionTitle>
			<SettingRow label="Steam Page Buttons" description="Left-click on the Store Page / DLC / Community Hub / Guides … row. Steam’s own pages normally belong inside Steam.">
				<div style={{ width: 200 }}>
					<Select
						options={OPEN_METHODS}
						value={nativeOpenMethod}
						onChange={(v) => {
							setPreferredOpenMethod(v, 'native');
							setNativeOpenMethod(v);
						}}
					/>
				</div>
			</SettingRow>
			<SettingRow label="Link Buttons" description="Left-click on your Links box (SteamDB, PCGamingWiki, Nexus, anything you added).">
				<div style={{ width: 200 }}>
					<Select
						options={OPEN_METHODS}
						value={openMethod}
						onChange={(v) => {
							setPreferredOpenMethod(v, 'custom');
							setOpenMethod(v);
						}}
					/>
				</div>
			</SettingRow>
			<SettingRow label="News Posts" description="Left-click on a post in News & Updates (and its “All news” link).">
				<div style={{ width: 200 }}>
					<Select
						options={OPEN_METHODS}
						value={newsOpenMethod}
						onChange={(v) => {
							setPreferredOpenMethod(v, 'news');
							setNewsOpenMethod(v);
						}}
					/>
				</div>
			</SettingRow>

		</div>
	);
};

// -------------------------------------------------------------------------

type TabId = 'games' | 'page' | 'links' | 'news' | 'achievements' | 'emulators' | 'steam' | 'library';
const TABS: Array<{ id: TabId; title: string }> = [
	{ id: 'games', title: 'Non-Steam Games' },
	{ id: 'page', title: 'Game Page' },
	{ id: 'links', title: 'Links' },
	{ id: 'news', title: 'News & Updates' },
	{ id: 'achievements', title: 'Achievements' },
	{ id: 'emulators', title: 'Emulators' },
	{ id: 'steam', title: 'Steam' },
	{ id: 'library', title: 'Library & Backup' },
];

/**
 * Settings search: with text in the box, the settings of every tab (except the games list) are shown together and only the rows whose name or
 * help mentions it stay; section titles and tabs without a hit disappear. It filters the live rows, so every control still works.
 */
function SearchResults({ query }: { query: string }) {
	const host = useRef<HTMLDivElement | null>(null);
	const [hits, setHits] = useState(0);
	useEffect(() => {
		const el = host.current;
		if (!el) return undefined;
		const apply = () => {
			const q = query.trim().toLowerCase();
			let total = 0;
			el.querySelectorAll<HTMLElement>('.gpe-sr-group').forEach((group) => {
				let any = false;
				let currentTitle: HTMLElement | null = null;
				let titleHasRow = false;
				const settle = () => {
					if (currentTitle) currentTitle.classList.toggle('gpe-sr-hide', !titleHasRow);
				};
				Array.from(group.querySelectorAll<HTMLElement>('.gpe-sect, .gpe-setrow')).forEach((n) => {
					if (n.classList.contains('gpe-sect')) {
						settle();
						currentTitle = n;
						titleHasRow = false;
						return;
					}
					const text = (n.textContent + ' ' + (n.getAttribute('data-help') ?? '')).toLowerCase();
					const show = text.includes(q);
					n.classList.toggle('gpe-sr-hide', !show);
					if (show) {
						any = true;
						titleHasRow = true;
						total++;
					}
				});
				settle();
				group.classList.toggle('gpe-sr-hide', !any);
			});
			setHits(total);
		};
		apply();
		// the tabs fill in after they mount (sound list, backend values): filter again when something is added
		const View = (el.ownerDocument.defaultView as any).MutationObserver as typeof MutationObserver;
		const obs = new View(() => apply());
		obs.observe(el, { childList: true, subtree: true });
		return () => obs.disconnect();
	}, [query]);
	const group = (title: string, body: React.ReactNode) => (
		<div className="gpe-sr-group">
			<div className="gpe-sr-title">{title}</div>
			{body}
		</div>
	);
	return (
		<div ref={host}>
			{group('Game Page', <GamePageTab />)}
			{group('Links', <LinksExtras />)}
			{group('News & Updates', <NewsTab />)}
			{group('Achievements', <AchievementsTab />)}
			{group('Emulators', <EmulatorSettings />)}
			{group('Steam', <SteamToolsTab />)}
			{group('Library & Backup', <LibraryTab />)}
			{hits === 0 && <div style={{ ...smallMuted, padding: '14px 6px' }}>No setting mentions “{query}”.</div>}
		</div>
	);
}

export const SettingsContent = () => {
	const [tab, setTab] = useState<TabId>('games');
	const [query, setQuery] = useState('');
	// the settings page is a route inside the same window as the library, so the shared `.gpe-*` CSS has to be present even if no game page was opened yet
	useEffect(() => ensureStyles(getLibraryDocument()), []);
	return (
		<div className="gpe-settings-root">
			<div style={{ padding: '4px 4px 8px' }}>
				<div style={{ marginBottom: 8, maxWidth: 360 }}>
					<TextInput value={query} onChange={(e) => setQuery(e.target.value)} onClear={() => setQuery('')} placeholder="Search all settings" />
				</div>
				<div className="gpe-row" style={{ margin: '0 0 10px', padding: '9px 12px', border: '1px solid rgba(255,255,255,.1)', borderRadius: 6, background: 'rgba(255,255,255,.03)', justifyContent: 'space-between', gap: 12 }}>
					<div>
						<div style={{ fontWeight: 600 }}>User Config Panel</div>
						<div style={smallMuted}>The roomy version of the main choices: how much runs by itself, where safe copies go, your name, API keys. The same switches as below.</div>
					</div>
					<Btn variant="primary" onClick={openSetupWindow}>
						Open
					</Btn>
				</div>
				<div style={{ opacity: query ? 0.45 : 1, transition: 'opacity .2s' }}>
					<TabStrip<TabId> tabs={TABS} value={tab} onChange={(t) => (setQuery(''), setTab(t))} />
				</div>
			</div>
			{query.trim() && <SearchResults query={query} />}
			{!query.trim() && tab === 'games' && <GamesTab />}
			{!query.trim() && tab === 'page' && <GamePageTab />}
			{!query.trim() && tab === 'links' && (
				<>
					<LinksExtras />
					<LinkButtonsTab />
				</>
			)}
			{!query.trim() && tab === 'news' && <NewsTab />}
			{!query.trim() && tab === 'achievements' && <AchievementsTab />}
			{!query.trim() && tab === 'emulators' && <EmulatorsTab />}
			{!query.trim() && tab === 'steam' && <SteamToolsTab />}
			{!query.trim() && tab === 'library' && <LibraryTab />}
		</div>
	);
};
