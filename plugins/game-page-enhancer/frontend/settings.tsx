import { Dropdown, Field, SliderField } from 'millennium';
import { useEffect, useMemo, useRef, useState } from 'react';
import { asJson } from './bridge';
import { ensureStyles, getLibraryDocument } from './dom';
import { getAppInfo, parseAppId, refreshOverrideCache } from './matchStore';
import { getPreferredOpenMethod, openInBrowser, setPreferredOpenMethod, type OpenMethod } from './openLink';
import { refreshCurrentPage } from './pageWatcher';
import { applyTemplate, getPresetCache, refreshPresetCache, TOKEN_PATTERN } from './presetStore';
import {
	getAboutOpenDefault,
	getAchievementsEnabled,
	setAchievementsEnabled,
	getHideNativeNotice,
	getLinkColumns,
	getLinksScope,
	getNewsCount,
	getNewsEnabled,
	getNewsMode,
	PLUGIN_VERSION,
	resetPrefs,
	setAboutOpenDefault,
	setHideNativeNotice,
	setLinkColumns,
	setLinksScope,
	setNewsCount,
	setNewsEnabled,
	setNewsMode,
	type LinksScope,
	type NewsMode,
} from './prefs';
import { resolveSteamId3 } from './steamUser';
import { SuggestionList, useLiveSearch } from './liveSearch';
import { Btn, LinkPreview, Switch, TextInput, UrlTemplateField } from './ui';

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
	candidates,
	busy,
	onGuess,
	onSetAppid,
	onPick,
}: {
	entry: ShortcutEntry;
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
	const commit = () => {
		const text = draft.trim();
		if (text === (matchedId ? String(matchedId) : '')) return;
		if (text === '') return onSetAppid(null);
		const n = parseAppId(text);
		if (n) {
			onSetAppid(n);
		} else {
			setDraft(matchedId ? String(matchedId) : '');
		}
	};

	return (
		<div className="gpe-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
			<div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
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
							: 'No Steam match yet'}
					</div>
				</div>
				{matchedId ? <Badge kind="ok">Matched</Badge> : <Badge kind="warn">No match</Badge>}
			</div>
			<div style={{ display: 'flex', gap: 8 }}>
				<div
					style={{ flex: 1, minWidth: 0 }}
					onFocus={() => setFocused(true)}
					onBlur={() => {
						setFocused(false);
						commit();
					}}
					onKeyDown={(e) => e.key === 'Enter' && commit()}
				>
					<TextInput value={draft} placeholder="Game name, AppID or store link" onChange={(e) => setDraft(e.target.value)} />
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

const GamesTab = () => {
	const [steamId3, setSteamId3] = useState<string | null | undefined>(undefined); // undefined = still looking
	const [entries, setEntries] = useState<ShortcutEntry[]>([]);
	const [status, setStatus] = useState('Loading…');
	const [filter, setFilter] = useState('');
	const [onlyUnmatched, setOnlyUnmatched] = useState(false);
	const [busy, setBusy] = useState<Record<string, boolean>>({});
	const [candidates, setCandidates] = useState<Record<string, GuessCandidate[]>>({});
	const [bulkRunning, setBulkRunning] = useState(false);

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
		const targets = entries.filter((e) => !e.override?.appid);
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

	const matchedCount = entries.filter((e) => e.override?.appid).length;
	const shown = useMemo(() => {
		const q = filter.trim().toLowerCase();
		return entries.filter((e) => {
			if (onlyUnmatched && e.override?.appid) return false;
			return !q || (e.AppName ?? '').toLowerCase().includes(q);
		});
	}, [entries, filter, onlyUnmatched]);

	return (
		<div>
			<SectionTitle hint="How matching works: the plugin searches the Steam store for each non-Steam game by its name (and, if that misses, by its exe / install-folder name) and links it to the best result — that powers the Store / Community / Guides row, About and News & Updates on its page. Wrong or missing? Type its AppID (the number in its Steam store URL) or click Guess to see candidates. You can also fix it from the gear on the game’s own page.">
				Non-Steam games
			</SectionTitle>
			<div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '4px 4px 8px', flexWrap: 'wrap' }}>
				<div style={{ flex: 1, minWidth: 180 }}>
					<TextInput value={filter} placeholder="Filter games…" onChange={(e) => setFilter(e.target.value)} />
				</div>
				<Btn style={{ opacity: onlyUnmatched ? 1 : 0.7 }} onClick={() => setOnlyUnmatched((v) => !v)}>
					{onlyUnmatched ? 'Showing: no match' : 'Showing: all'}
				</Btn>
				<Btn disabled={bulkRunning || matchedCount === entries.length} onClick={guessAllUnmatched}>
					{bulkRunning ? 'Matching…' : 'Match all missing'}
				</Btn>
			</div>
			<div style={{ ...smallMuted, padding: '0 4px 6px' }}>
				{entries.length > 0 && `${entries.length} games · ${matchedCount} matched · ${entries.length - matchedCount} without a match`}
				{status && (entries.length > 0 ? ` — ${status}` : status)}
			</div>
			<div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))', gap: 10, padding: '4px' }}>
				{shown.map((entry) => (
					<ShortcutCard
						key={entry.key}
						entry={entry}
						candidates={entry.appid !== undefined ? candidates[String(entry.appid)] : undefined}
						busy={!!(entry.appid !== undefined && busy[entry.appid])}
						onGuess={() => guess(entry).then((ok) => ok && applyChange())}
						onSetAppid={(a) => setAppid(entry, a)}
						onPick={(c) => pick(entry, c)}
					/>
				))}
			</div>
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
	{ data: 'all', label: 'All games' },
	{ data: 'nonsteam', label: 'Non-Steam games' },
	{ data: 'steam', label: 'Steam games' },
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
		if (!name) return setMessage('Give the button a name.');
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
			<SectionTitle hint="Quick links shown in a Links box at the top of the right column of a game’s page. Switch a button off here to hide it everywhere; the gear on a game’s page can switch buttons for just that game.">
				Link buttons
			</SectionTitle>
			<SettingRow label="Show the Links box on" description="Which game pages get it.">
				<div style={{ width: 200 }}>
					<Dropdown
						rgOptions={SCOPES}
						selectedOption={scope}
						onChange={(opt) => {
							setLinksScope(opt.data);
							setScope(opt.data);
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

			<SectionTitle hint="Click a {token} to put it in the URL — it’s filled in per game. “Test” on any button opens it for the sample game “Elden Ring”.">
				Add a button
			</SectionTitle>
			<div style={{ padding: '4px 4px 8px' }}>
				<div style={{ display: 'flex', gap: 10 }}>
					<div style={{ flex: 1, minWidth: 0 }}>
						<TextInput value={newName} placeholder="Name — e.g. HowLongToBeat" onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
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
		</div>
	);
};

// -------------------------------------------------------------------------
// Tab 3: news & updates
// -------------------------------------------------------------------------

const NEWS_MODES: Array<{ data: NewsMode; label: string }> = [
	{ data: 'updates', label: 'Update history (patch notes & updates)' },
	{ data: 'news', label: 'Official news' },
	{ data: 'all', label: 'Everything (incl. press & third-party)' },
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
			<SettingRow label="Show News & Updates section">
				<Switch
					label="Show News & Updates section"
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
					<Dropdown
						rgOptions={NEWS_MODES}
						selectedOption={mode}
						disabled={!enabled}
						onChange={(opt) => {
							changed.current = true;
							setNewsMode(opt.data);
							setMode(opt.data);
						}}
					/>
				</div>
			</SettingRow>
			<SliderField
				label="Posts to show"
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
				Back up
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
	{ data: 'browser', label: 'Open in browser' },
];

const COLUMN_OPTIONS = [2, 3, 4].map((n) => ({ data: n, label: `${n} columns` }));

const GeneralTab = () => {
	const [openMethod, setOpenMethod] = useState<OpenMethod>(getPreferredOpenMethod());
	const [hideNotice, setHideNotice] = useState(getHideNativeNotice());
	const [cols, setCols] = useState(getLinkColumns());
	const [aboutOpen, setAboutOpen] = useState(getAboutOpenDefault());
	const [achievements, setAchievements] = useState(getAchievementsEnabled());
	const [confirmReset, setConfirmReset] = useState(false);
	const [resetNote, setResetNote] = useState('');

	return (
		<div>
			<SectionTitle>Clicking a link button</SectionTitle>
			<SettingRow label="Left-click" description="What a normal click does. Right-click always opens a menu with every option (open in Steam, open in browser, copy link).">
				<div style={{ width: 200 }}>
					<Dropdown
						rgOptions={OPEN_METHODS}
						selectedOption={openMethod}
						onChange={(opt) => {
							setPreferredOpenMethod(opt.data);
							setOpenMethod(opt.data);
						}}
					/>
				</div>
			</SettingRow>

			<SectionTitle>Game page</SectionTitle>
			<SettingRow label="Hide Steam’s “non-Steam game” notice" description="Replaces the box saying detailed information is unavailable with this plugin’s sections.">
				<Switch
					label="Hide Steam’s non-Steam notice"
					checked={hideNotice}
					onChange={(v) => {
						setHideNativeNotice(v);
						setHideNotice(v);
						refreshCurrentPage();
					}}
				/>
			</SettingRow>
			<SettingRow label="Open the About panel by default" description="The panel with the game’s description, developer and features, toggled by “About” in the links row.">
				<Switch
					label="Open the About panel by default"
					checked={aboutOpen}
					onChange={(v) => {
						setAboutOpenDefault(v);
						setAboutOpen(v);
						refreshCurrentPage();
					}}
				/>
			</SettingRow>
			<SettingRow label="Show achievements" description="For non-Steam games matched to a Steam game: unlocked achievements read from Goldberg / GSE / CODEX / RUNE save files already on this PC (names and icons from Achievement Watcher's cache when installed). Appears only when a save exists. Read-only.">
				<Switch
					label="Show achievements"
					checked={achievements}
					onChange={(v) => {
						setAchievementsEnabled(v);
						setAchievements(v);
						refreshCurrentPage();
					}}
				/>
			</SettingRow>
			<SettingRow label="Links box columns" description="How many columns the Links box in the right column uses.">
				<div style={{ width: 160 }}>
					<Dropdown
						rgOptions={COLUMN_OPTIONS}
						selectedOption={cols}
						onChange={(opt) => {
							setLinkColumns(opt.data);
							setCols(opt.data);
							refreshCurrentPage();
						}}
					/>
				</div>
			</SettingRow>

			<SectionTitle>Backup</SectionTitle>
			<BackupBlock
				title="Game matches"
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
				title="Link buttons"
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
					{confirmReset ? 'Click again to confirm' : 'Reset preferences'}
				</Btn>
			</SettingRow>
			<Field label=" " bottomSeparator="none" />
		</div>
	);
};

// -------------------------------------------------------------------------

type TabId = 'games' | 'links' | 'news' | 'general';
const TABS: Array<{ id: TabId; title: string }> = [
	{ id: 'games', title: 'Non-Steam games' },
	{ id: 'links', title: 'Link buttons' },
	{ id: 'news', title: 'News & updates' },
	{ id: 'general', title: 'General & backup' },
];

export const SettingsContent = () => {
	const [tab, setTab] = useState<TabId>('games');
	// the settings page is a route inside the same window as the library, so the shared `.gpe-*` CSS has to be present even if no game page was opened yet
	useEffect(() => ensureStyles(getLibraryDocument()), []);
	return (
		<div>
			<div style={{ display: 'flex', gap: 8, padding: '4px 4px 8px', flexWrap: 'wrap' }}>
				{TABS.map((t) => (
					<Btn
						key={t.id}
						style={{
							height: 34,
							padding: '0 16px',
							opacity: tab === t.id ? 1 : 0.55,
							boxShadow: tab === t.id ? 'inset 0 -2px 0 currentColor' : 'none',
						}}
						onClick={() => setTab(t.id)}
					>
						{t.title}
					</Btn>
				))}
			</div>
			{tab === 'games' && <GamesTab />}
			{tab === 'links' && <LinkButtonsTab />}
			{tab === 'news' && <NewsTab />}
			{tab === 'general' && <GeneralTab />}
		</div>
	);
};
