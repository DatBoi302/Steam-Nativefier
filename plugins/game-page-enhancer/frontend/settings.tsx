import { Field, SliderField } from 'millennium';
import { useEffect, useMemo, useRef, useState } from 'react';
import { asJson } from './bridge';
import { applyHeaderHeight, ensureStyles, getLibraryDocument } from './dom';
import { clearAchievementCache, getAppInfo, parseAppId, refreshOverrideCache } from './matchStore';
import { getPreferredOpenMethod, openInBrowser, setPreferredOpenMethod, type OpenMethod } from './openLink';
import { getCurrentAppid, refreshCurrentPage } from './pageWatcher';
import { applyTemplate, getPresetCache, refreshPresetCache, TOKEN_PATTERN } from './presetStore';
import {
	getAboutOpenDefault,
	getAchievementColumn,
	getAchievementsEnabled,
	getDimMissing,
	setAchievementColumn,
	type AchievementColumn,
	setDimMissing,
	setAchievementsEnabled,
	getHeaderBoost,
	getHeaderBoostEnabled,
	getStoreMetaEnabled,
	setStoreMetaEnabled,
	getHideNativeNotice,
	getLinkColumns,
	getLinksScope,
	getNewsCount,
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
import { applyInstallDimming, getInstallCheckTime, getMissingShortcuts, getOfflineDrives, getScanProgress, onInstallStatus, refreshInstallStatus } from './libraryList';
import { resolveSteamId3 } from './steamUser';
import { syncStoreMeta } from './storeMeta';
import { SuggestionList, useLiveSearch } from './liveSearch';
import { Btn, LinkPreview, Segmented, Select, Switch, TabStrip, TextInput, UrlTemplateField } from './ui';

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

function SectionTitle({ children, hint }: { children: React.ReactNode; hint?: React.ReactNode }) {
	return (
		<div style={{ margin: '18px 4px 6px' }}>
			<div style={{ fontSize: 15, fontWeight: 600 }}>{children}</div>
			{hint && <div style={{ ...smallMuted, marginTop: 2 }}>{hint}</div>}
		</div>
	);
}

/** A label + description on the left, a control on the right. */
function SettingRow({ label, description, children }: { label: string; description?: React.ReactNode; children: React.ReactNode }) {
	return (
		<div style={rowStyle}>
			<div style={{ flex: 1, minWidth: 0 }}>
				<div style={{ fontWeight: 600 }}>{label}</div>
				{description && <div style={smallMuted}>{description}</div>}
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
	onToggleSelect: () => void;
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
				{selecting && <div className="gpe-card-hit" role="checkbox" aria-checked={selected} tabIndex={0} onClick={onToggleSelect} onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && onToggleSelect()} />}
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
					<button type="button" className="gpe-badge-btn" title="Remove this game’s Steam match" onClick={() => onSetAppid(null)}>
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
		for (const entry of targets) {
			if (await guess(entry)) applied++;
		}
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
	const toggleSelected = (id: number) =>
		setSelected((prev) => {
			const next = new Set(prev);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});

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
		for (const entry of targets) {
			if (await guess(entry)) applied++;
		}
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
					style={{ opacity: selecting ? 1 : 0.8 }}
					onClick={() => {
						setSelecting((v) => !v);
						setSelected(new Set());
					}}
				>
					{selecting ? 'Done Selecting' : 'Select'}
				</Btn>
				<Btn disabled={bulkRunning || matchedCount === entries.length} onClick={guessAllUnmatched}>
					{bulkRunning ? 'Matching…' : 'Match All Missing'}
				</Btn>
			</div>
			<div style={{ ...smallMuted, padding: '0 4px 6px' }}>
				{entries.length > 0 && `${entries.length} games · ${matchedCount} matched · ${entries.length - matchedCount - excludedCount} without a match${excludedCount ? ` · ${excludedCount} excluded` : ''}`}
				{status && (entries.length > 0 ? ` — ${status}` : status)}
			</div>
			{selecting && (
				<div className="gpe-bulkbar">
					<span style={{ fontWeight: 600 }}>{selected.size} selected</span>
					<Btn onClick={() => setSelected(new Set(shown.map((e) => e.appid).filter((a): a is number => a !== undefined)))}>Select All Shown</Btn>
					<Btn disabled={selected.size === 0} onClick={() => setSelected(new Set())}>
						Clear
					</Btn>
					<span style={{ flex: 1 }} />
					<Btn disabled={selected.size === 0 || bulkRunning} onClick={matchSelected}>
						{bulkRunning ? 'Matching…' : 'Match'}
					</Btn>
					<Btn disabled={selected.size === 0} onClick={unmatchSelected}>
						Unmatch
					</Btn>
					<Btn disabled={selected.size === 0} onClick={() => excludeSelected(true)} title="Never auto-match these games (their pages get no Steam match, no “find this game” panel)">
						Exclude
					</Btn>
					<Btn disabled={selected.size === 0} onClick={() => excludeSelected(false)}>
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
						onToggleSelect={() => entry.appid !== undefined && toggleSelected(entry.appid)}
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
							placeholder="Name — e.g. HowLongToBeat"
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
					<UrlTemplateField value={newTemplate} onChange={setNewTemplate} placeholder="Link — e.g. https://howlongtobeat.com/?q={query}" />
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
				<div key={p.name} style={rowStyle}>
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
	const changed = useRef(false);

	useEffect(() => {
		if (changed.current) refreshCurrentPage();
	}, [enabled, mode, count]);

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
			<SliderField
				label="Posts to Show"
				value={count}
				min={3}
				max={10}
				step={1}
				showValue
				disabled={!enabled}
				onChange={(v) => {
					changed.current = true;
					setNewsCount(v);
					setCount(v);
				}}
			/>
		</div>
	);
};

// -------------------------------------------------------------------------
// Tab 4: behavior & backup
// -------------------------------------------------------------------------

function downloadJson(filename: string, data: unknown) {
	const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = filename;
	a.click();
	URL.revokeObjectURL(url);
}

function BackupBlock({
	title,
	hint,
	filename,
	exportFn,
	importFn,
	onRestored,
}: {
	title: string;
	hint: string;
	filename: string;
	exportFn: () => Promise<unknown>;
	importFn: (text: string) => Promise<string>;
	onRestored: () => void;
}) {
	const [status, setStatus] = useState('');
	const fileRef = useRef<HTMLInputElement | null>(null);

	return (
		<SettingRow label={title} description={status || hint}>
			<Btn
				onClick={() =>
					exportFn()
						.then((result) => {
							const json = typeof result === 'string' ? result : JSON.stringify(result);
							downloadJson(filename, JSON.parse(json));
							setStatus('Backup downloaded.');
						})
						.catch((e: unknown) => setStatus(`Export failed: ${String(e)}`))
				}
			>
				Back Up
			</Btn>
			<Btn onClick={() => fileRef.current?.click()}>Restore</Btn>
			<input
				ref={fileRef}
				type="file"
				accept="application/json"
				style={{ display: 'none' }}
				onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
					const file = e.target.files?.[0];
					e.target.value = '';
					if (!file) return;
					file
						.text()
						.then(importFn)
						.then((err) => {
							setStatus(err ? `Restore failed: ${err}` : 'Restored.');
							if (!err) onRestored();
						})
						.catch((er: unknown) => setStatus(`Restore failed: ${String(er)}`));
				}}
			/>
		</SettingRow>
	);
}

const OPEN_METHODS: Array<{ data: OpenMethod; label: string }> = [
	{ data: 'steam', label: 'Open in Steam' },
	{ data: 'browser', label: 'Open in Browser' },
];

const ACH_COLUMNS: Array<{ data: AchievementColumn; label: string }> = [
	{ data: 'left', label: 'Left' },
	{ data: 'right', label: 'Right' },
];

const COLUMN_OPTIONS = [2, 3, 4].map((n) => ({ data: n, label: `${n} Columns` }));

const GeneralTab = () => {
	const [openMethod, setOpenMethod] = useState<OpenMethod>(getPreferredOpenMethod('custom'));
	const [nativeOpenMethod, setNativeOpenMethod] = useState<OpenMethod>(getPreferredOpenMethod('native'));
	const [newsOpenMethod, setNewsOpenMethod] = useState<OpenMethod>(getPreferredOpenMethod('news'));
	const [hideNotice, setHideNotice] = useState(getHideNativeNotice());
	const [storeMeta, setStoreMeta] = useState(getStoreMetaEnabled());
	const [hdrOn, setHdrOn] = useState(getHeaderBoostEnabled());
	const [hdrK, setHdrK] = useState(getHeaderBoost());
	const applyHdr = (on: boolean, k: number) => applyHeaderHeight(getLibraryDocument(), getCurrentAppid(), on, k);
	const [cols, setCols] = useState(getLinkColumns());
	const [aboutOpen, setAboutOpen] = useState(getAboutOpenDefault());
	const [achievements, setAchievements] = useState(getAchievementsEnabled());
	const [achColumn, setAchColumn] = useState<AchievementColumn>(getAchievementColumn());
	const [dimMissing, setDimMissingState] = useState(getDimMissing());
	const [, tickInstall] = useState(0);
	const [checking, setChecking] = useState(false);
	const [achFolders, setAchFolders] = useState('');
	const [achFoldersNote, setAchFoldersNote] = useState('');
	useEffect(() => onInstallStatus(() => tickInstall((n) => n + 1)), []);
	useEffect(() => {
		backend
			.get_achievement_config()
			.then(asJson<{ folders?: string[] }>)
			.then((c) => setAchFolders((c.folders ?? []).join('\n')))
			.catch(() => undefined);
	}, []);
	const [confirmReset, setConfirmReset] = useState(false);
	const [resetNote, setResetNote] = useState('');

	return (
		<div>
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

			<SectionTitle>Library List</SectionTitle>
			<SettingRow
				label="Treat Missing Non-Steam Games as Uninstalled"
				description={`Steam can’t tell when a non-Steam game has been uninstalled, so the plugin checks that each game’s exe still exists. A game whose exe is gone is dimmed in the list on the left like an uninstalled Steam game, left out when you filter the library by “Installed”, and its page shows “Not Installed” instead of Play. Checked once shortly after Steam starts, when you open a game (just that game), and when you press Check Now — a full check can take a minute with a big library, so it never runs on a timer.${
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
					}}
				/>
			</SettingRow>

			<SettingRow
				label="Steam Tags & Features for Matched Games"
				description="A matched non-Steam game gets its Steam match’s tags and features (Single-player, Co-op, Controller support, Steam Cloud …) so Steam’s own library filters, tag filters and dynamic collections include it like a real game. Looked up from the Steam store a few games at a time and remembered for 30 days."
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

			<SectionTitle>Game Page</SectionTitle>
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
						applyHdr(v, hdrK);
					}}
				/>
			</SettingRow>
			<SliderField
				label="Header Height"
				description="0 = Steam’s own height for non-Steam games, 100 = exactly a real game’s header (the maximum), below 0 = shorter."
				value={hdrK}
				min={-100}
				max={100}
				step={5}
				showValue
				disabled={!hdrOn}
				onChange={(v) => {
					setHeaderBoost(v);
					setHdrK(v);
					applyHdr(hdrOn, v);
				}}
			/>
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

			<SectionTitle>Backup</SectionTitle>
			<BackupBlock
				title="Game Matches"
				hint="Your non-Steam AppID matches."
				filename="game-page-enhancer-matches-backup.json"
				exportFn={() => backend.export_overrides()}
				importFn={(text) =>
					backend
						.import_overrides(text)
						.then(asJson<{ ok: boolean; error?: string }>)
						.then((r) => (r.ok ? '' : (r.error ?? 'unknown error')))
				}
				onRestored={() => refreshOverrideCache().then(refreshCurrentPage)}
			/>
			<BackupBlock
				title="Link Buttons"
				hint="Your link button presets and per-game settings."
				filename="custom-link-buttons-backup.json"
				exportFn={() => backend.export_all()}
				importFn={(text) =>
					backend
						.import_all(text)
						.then(asJson<{ ok: boolean; error?: string }>)
						.then((r) => (r.ok ? '' : (r.error ?? 'unknown error')))
				}
				onRestored={() => refreshPresetCache().then(refreshCurrentPage)}
			/>
			<SectionTitle>About</SectionTitle>
			<SettingRow
				label={`Game Page Enhancer ${PLUGIN_VERSION}`}
				description={resetNote || 'Native-style game pages for non-Steam games, News & Updates, About panel and quick links. Reset forgets the display preferences on this page (not your matches, links or backups).'}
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

// -------------------------------------------------------------------------

type TabId = 'games' | 'links' | 'news' | 'general';
const TABS: Array<{ id: TabId; title: string }> = [
	{ id: 'games', title: 'Non-Steam Games' },
	{ id: 'links', title: 'Link Buttons' },
	{ id: 'news', title: 'News & Updates' },
	{ id: 'general', title: 'General & Backup' },
];

export const SettingsContent = () => {
	const [tab, setTab] = useState<TabId>('games');
	// the settings page is a route inside the same window as the library, so the shared `.gpe-*` CSS has to be present even if no game page was opened yet
	useEffect(() => ensureStyles(getLibraryDocument()), []);
	return (
		<div className="gpe-settings-root">
			<div style={{ padding: '4px 4px 8px' }}>
				<TabStrip<TabId> tabs={TABS} value={tab} onChange={setTab} />
			</div>
			{tab === 'games' && <GamesTab />}
			{tab === 'links' && <LinkButtonsTab />}
			{tab === 'news' && <NewsTab />}
			{tab === 'general' && <GeneralTab />}
		</div>
	);
};
