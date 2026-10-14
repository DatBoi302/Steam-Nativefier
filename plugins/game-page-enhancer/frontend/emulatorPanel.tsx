import { useCallback, useEffect, useMemo, useState } from 'react';
import { applyChanges, differences, FAMILY_NAMES, getRow, LANGUAGES, listBackups, mySteamIds, onEmulatorData, planFor, readFile, restoreFile, scanGame, setAvatar, tidyFile, type Change, type FileView, type Install, type PlanItem } from './emulators';
import { boolString, fieldMeta, groupOf, isCountSection, isHiddenSection, isOn, POSITIONS, familyNote } from './emulatorMeta';
import { getEmuProfile } from './prefs';
import { Btn, Collapse, Muted, Section, Select, Switch, TabStrip, TextInput } from './ui';

/**
 * The "Emulator" widget of a game page (non-Steam games that ship an achievement emulator): what the emulator is set to, whether it
 * matches the profile from the plugin settings, one-click apply with a preview of every line that would change, undo from the backups,
 * tidy (strip comments), avatar, and an editor for every setting of every file. Nothing is written without a click on Apply / Save.
 */

const sc = () => (globalThis as any).SteamClient;

function openFolder(path: string) {
	try {
		sc().System.OpenLocalDirectoryInSystemExplorer(path.replace(/\//g, '\\'));
	} catch (e) {
		console.warn('[GamePageEnhancer] could not open ' + path + ': ' + String(e));
	}
}

const yesNo = (v?: boolean) => (v === undefined ? '—' : v ? 'On' : 'Off');

function Value({ label, children }: { label: string; children: React.ReactNode }) {
	return (
		<div className="gpe-emu-val">
			<div className="gpe-emu-vlabel">{label}</div>
			<div className="gpe-emu-vtext">{children}</div>
		</div>
	);
}

// ---- editor ------------------------------------------------------------------------------------------------------------

type Loaded = { path: string; name: string; view: FileView; loose: boolean };

function Editor({ inst, onSaved }: { inst: Install; onSaved: () => void }) {
	const [files, setFiles] = useState<Loaded[] | null>(null);
	const [group, setGroup] = useState('');
	const [pending, setPending] = useState<Record<string, string>>({});
	const [msg, setMsg] = useState('');
	const [busy, setBusy] = useState(false);

	const load = useCallback(async () => {
		const all = [...inst.files.map((f) => ({ ...f, loose: false })), ...inst.loose.map((f) => ({ ...f, loose: true }))];
		const out: Loaded[] = [];
		for (const f of all) out.push({ path: f.path, name: f.name, loose: f.loose, view: await readFile(f.path) });
		setFiles(out);
		setPending({});
	}, [inst]);
	useEffect(() => void load(), [load]);

	const groups = useMemo(() => {
		const map = new Map<string, Array<{ id: string; path: string; sec: string; key: string; val: string; file: string; loose?: boolean }>>();
		const counts = new Map<string, number>();
		for (const f of files ?? []) {
			if (f.view.kind === 'txt') {
				const arr = map.get('Loose files') ?? [];
				arr.push({ id: `${f.path}||`, path: f.path, sec: '', key: f.name, val: f.view.text ?? '', file: f.name, loose: true });
				map.set('Loose files', arr);
				continue;
			}
			for (const r of f.view.rows ?? []) {
				if (isHiddenSection(r.sec)) continue;
				if (isCountSection(r.sec)) {
					counts.set(r.sec, (counts.get(r.sec) ?? 0) + 1);
					continue;
				}
				const g = groupOf(r.sec);
				const arr = map.get(g) ?? [];
				arr.push({ id: `${f.path}|${r.sec}|${r.key}`, path: f.path, sec: r.sec, key: r.key, val: r.val, file: f.name });
				map.set(g, arr);
			}
		}
		return { map, counts };
	}, [files]);

	const ORDER = ['Profile', 'Saves', 'General', 'Settings', 'Network', 'Stats & achievements', 'Overlay', 'Overlay look', 'Misc', 'App', 'Cloud saves', 'Loose files'];
	const names = Array.from(groups.map.keys()).sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99));
	const active = names.includes(group) ? group : names[0] ?? '';
	const dirty = Object.keys(pending);

	const save = async () => {
		setBusy(true);
		const changes: Change[] = [];
		for (const [name, rows] of groups.map) {
			void name;
			for (const r of rows) {
				if (!(r.id in pending)) continue;
				changes.push(r.loose ? { path: r.path, name: r.file, label: r.key, setting: 'edit', old: r.val, new: pending[r.id], kind: 'file' } : { path: r.path, name: r.file, label: r.key, setting: 'edit', old: r.val, new: pending[r.id], kind: 'ini', sec: r.sec, key: r.key });
			}
		}
		const res = await applyChanges(changes);
		setMsg(res.ok ? `Saved ${changes.length} change${changes.length === 1 ? '' : 's'} (originals kept as .gpe-bak).` : `Could not write: ${res.failed[0]?.error ?? 'unknown error'}`);
		setBusy(false);
		onSaved();
		if (res.ok) void load();
	};

	if (!files) return <Muted>Reading the files…</Muted>;
	if (!names.length) return <Muted>Nothing to edit in this install.</Muted>;
	const rows = groups.map.get(active) ?? [];
	return (
		<div className="gpe-emu-editor">
			<TabStrip tabs={names.map((n) => ({ id: n, title: n }))} value={active} onChange={setGroup} />
			<div className="gpe-emu-fields">
				{rows.map((r) => {
					const val = r.id in pending ? pending[r.id] : r.val;
					const meta = r.loose ? { label: r.key, type: 'text' as const, desc: 'A one-line override file next to the emulator.' } : fieldMeta(r.key, r.sec, r.val);
					const set = (v: string) => setPending((p) => (v === r.val ? Object.fromEntries(Object.entries(p).filter(([k]) => k !== r.id)) : { ...p, [r.id]: v }));
					return (
						<div key={r.id} className={`gpe-emu-field ${r.id in pending ? 'dirty' : ''}`} title={meta.desc}>
							<div className="gpe-emu-flabel">
								<span>{meta.label}</span>
								<span className="gpe-emu-ffile">{r.file}</span>
							</div>
							<div className="gpe-emu-fctl">
								{meta.type === 'bool' ? (
									<Switch label={meta.label} checked={isOn(val)} onChange={(on) => set(boolString(r.val, on))} />
								) : meta.type === 'language' ? (
									<Select<string> label={meta.label} options={LANGUAGES.some((l) => l.data === val) ? LANGUAGES : [{ data: val, label: val }, ...LANGUAGES]} value={val} onChange={set} />
								) : meta.type === 'position' ? (
									<Select<string> label={meta.label} options={(POSITIONS.includes(val) ? POSITIONS : [val, ...POSITIONS]).map((p) => ({ data: p, label: p.replace('_', ' ') }))} value={val} onChange={set} />
								) : meta.type === 'readonly' ? (
									<span className="gpe-emu-ro">{val || '—'}</span>
								) : (
									<TextInput value={val} onChange={(e) => set(e.target.value)} />
								)}
							</div>
						</div>
					);
				})}
			</div>
			{groups.counts.size > 0 && (
				<Muted style={{ marginTop: 6 }}>{Array.from(groups.counts).map(([s, n]) => `${n} ${s} entr${n === 1 ? 'y' : 'ies'}`).join(' · ')}: part of the emulator pack, not edited here.</Muted>
			)}
			<div className="gpe-emu-bar">
				<Muted style={{ flex: 1 }}>{msg || (dirty.length ? `${dirty.length} unsaved change${dirty.length === 1 ? '' : 's'}` : 'Edits are written when you press Save; the original of every file is kept as .gpe-bak.')}</Muted>
				<Btn disabled={!dirty.length || busy} onClick={() => setPending({})}>
					Discard
				</Btn>
				<Btn variant="primary" disabled={!dirty.length || busy} onClick={() => void save()}>
					Save changes
				</Btn>
			</div>
		</div>
	);
}

// ---- one install -------------------------------------------------------------------------------------------------------

function InstallCard({ appid, inst, index }: { appid: number; inst: Install; index: number }) {
	const profile = getEmuProfile();
	const diffs = differences(inst, profile);
	const [preview, setPreview] = useState<PlanItem | null>(null);
	const [editing, setEditing] = useState(false);
	const [msg, setMsg] = useState('');
	const [busy, setBusy] = useState(false);
	const [backups, setBackups] = useState<Array<{ path: string; name: string }>>([]);
	const [avatarOpen, setAvatarOpen] = useState(false);
	const [avatarPath, setAvatarPath] = useState('');

	const refreshBackups = useCallback(() => void listBackups(inst.dir).then((b) => setBackups(b.filter((x) => x.path.startsWith(inst.dir)))), [inst.dir]);
	useEffect(refreshBackups, [refreshBackups, inst]);

	const after = async () => {
		await scanGame(appid);
		refreshBackups();
	};

	const showPlan = async () => {
		setBusy(true);
		const plan = (await planFor(inst.dir, inst.rel, profile)).find((p) => p.rel === inst.rel);
		setBusy(false);
		if (!plan || !plan.changes.length) {
			setPreview(null);
			setMsg('Already matches your profile.');
			return;
		}
		setMsg('');
		setPreview(plan);
	};
	const apply = async () => {
		if (!preview) return;
		setBusy(true);
		const res = await applyChanges(preview.changes);
		setBusy(false);
		setPreview(null);
		setMsg(res.ok ? `Applied ${preview.changes.length} change${preview.changes.length === 1 ? '' : 's'}. Undo restores the originals.` : `Could not write: ${res.failed[0]?.error ?? 'unknown error'}`);
		await after();
	};
	const undo = async () => {
		setBusy(true);
		let n = 0;
		for (const b of backups) if ((await restoreFile(b.path)).ok) n++;
		setBusy(false);
		setMsg(n ? `Restored ${n} file${n === 1 ? '' : 's'} from the backups.` : 'Nothing could be restored.');
		await after();
	};
	const tidy = async () => {
		setBusy(true);
		let removed = 0;
		for (const f of inst.files) {
			const r = await tidyFile(f.path, false);
			if (r.ok) removed += r.removed ?? 0;
		}
		setBusy(false);
		setMsg(removed ? `Removed ${removed} comment / blank lines (originals kept as .gpe-bak).` : 'Nothing to tidy.');
		await after();
	};
	const avatar = async (mode: 'steam' | 'path') => {
		if (!inst.settings) return;
		const me = mySteamIds();
		if (mode === 'steam' && !me) return setMsg('Could not read your Steam ID.');
		setBusy(true);
		const r = await setAvatar(inst.settings, mode, mode === 'steam' ? me!.id64 : avatarPath.trim());
		setBusy(false);
		setMsg(r.ok ? 'Avatar saved to steam_settings (enable “Show account avatar” in the editor if it is off).' : r.error ?? 'Could not set the avatar.');
		await after();
	};

	const v = inst.values;
	return (
		<div className="gpe-emu-card">
			<div className="gpe-emu-head">
				<span className="gpe-emu-family">{FAMILY_NAMES[inst.family]}</span>
				<span className="gpe-emu-rel" title={inst.dir}>{inst.rel === '.' ? 'game folder' : inst.rel}</span>
				<span className={`gpe-emu-status ${diffs.length ? 'diff' : 'ok'}`}>{diffs.length ? `${diffs.length} differ: ${diffs.join(', ')}` : 'matches your profile'}</span>
			</div>
			<div className="gpe-emu-vals">
				<Value label="Name">{v.username ?? '—'}</Value>
				<Value label="Language">{v.language ?? '—'}</Value>
				<Value label="Overlay">{yesNo(v.overlay)}</Value>
				<Value label="Offline">{yesNo(v.offline)}</Value>
				{inst.family === 'gbe' && <Value label="Popups">{yesNo(v.popups)}</Value>}
				{inst.family === 'gbe' && <Value label="Saves">{v.saves ?? '—'}</Value>}
			</div>
			{inst.issues.length > 0 && (
				<div className="gpe-emu-issues">
					{inst.issues.map((i, k) => (
						<div key={k} className={`gpe-emu-issue ${i.sev}`}>
							{i.sev === 'bad' ? '✕' : i.sev === 'warn' ? '!' : 'i'} {i.text}
						</div>
					))}
				</div>
			)}
			<Collapse open={!!preview}>
				<div className="gpe-emu-preview">
					{(preview?.changes ?? []).map((c, k) => (
						<div key={k} className="gpe-emu-change">
							<span className="gpe-emu-cfile">{c.name}</span>
							<span className="gpe-emu-ckey">{c.label}</span>
							<span className="gpe-emu-cold">{c.old ?? '(not set)'}</span>
							<span className="gpe-emu-arrow">→</span>
							<span className="gpe-emu-cnew">{c.new}</span>
						</div>
					))}
					<div className="gpe-emu-bar">
						<Muted style={{ flex: 1 }}>Each file is copied to .gpe-bak first.</Muted>
						<Btn onClick={() => setPreview(null)}>Cancel</Btn>
						<Btn variant="primary" disabled={busy} onClick={() => void apply()}>
							Apply {preview?.changes.length}
						</Btn>
					</div>
				</div>
			</Collapse>
			<div className="gpe-emu-actions">
				<Btn variant="primary" tone="accent" disabled={busy || inst.family === 'cream'} onClick={() => void showPlan()} title="Shows exactly which lines would change before anything is written">
					Apply profile{diffs.length ? ` (${diffs.length})` : ''}
				</Btn>
				<Btn disabled={busy || inst.family === 'cream'} onClick={() => setEditing((e) => !e)}>
					{editing ? 'Close editor' : 'Edit all settings'}
				</Btn>
				{inst.family === 'gbe' && (
					<Btn disabled={busy} onClick={() => setAvatarOpen((o) => !o)}>
						Avatar
					</Btn>
				)}
				<Btn disabled={busy || inst.family === 'cream' || inst.files.length === 0} onClick={() => void tidy()} title="Removes comment lines and extra blank lines from the .ini files (originals kept)">
					Tidy files
				</Btn>
				<Btn disabled={busy || backups.length === 0} onClick={() => void undo()} title={backups.length ? backups.map((b) => b.name).join(', ') : 'No backups yet'}>
					Undo{backups.length ? ` (${backups.length})` : ''}
				</Btn>
				<Btn variant="ghost" onClick={() => openFolder(inst.dir)}>
					Open folder
				</Btn>
			</div>
			<Collapse open={avatarOpen && inst.family === 'gbe'}>
				<div className="gpe-emu-avatar">
					<Btn disabled={busy} onClick={() => void avatar('steam')}>
						Use my Steam picture
					</Btn>
					<div style={{ flex: 1, minWidth: 160 }}>
						<TextInput value={avatarPath} onChange={(e) => setAvatarPath(e.target.value)} onClear={() => setAvatarPath('')} placeholder="…or a .jpg / .png file on this PC" />
					</div>
					<Btn disabled={busy || !avatarPath.trim()} onClick={() => void avatar('path')}>
						Use this file
					</Btn>
				</div>
			</Collapse>
			{msg && <Muted style={{ marginTop: 6 }}>{msg}</Muted>}
			<Collapse open={editing}>{editing && <Editor inst={inst} onSaved={() => void after()} />}</Collapse>
			<Muted style={{ marginTop: 4, opacity: 0.55 }} key={index}>
				{familyNote(inst.family)}
			</Muted>
		</div>
	);
}

// ---- the widget --------------------------------------------------------------------------------------------------------

export function EmulatorSection({ appid }: { appid: number }) {
	const [, bump] = useState(0);
	useEffect(() => onEmulatorData(() => bump((n) => n + 1)), []);
	useEffect(() => {
		void scanGame(appid);
	}, [appid]);
	const row = getRow(appid);
	if (!row || !row.installs.length) return null;
	const total = row.installs.reduce((n, i) => n + differences(i).length, 0);
	return (
		<Section
			title="Emulator"
			headerRight={<span className={`gpe-emu-status ${total ? 'diff' : 'ok'}`}>{total ? `${total} to fix` : 'matches profile'}</span>}
		>
			<div className="gpe-emu-wrap">
				{row.installs.map((inst, i) => (
					<InstallCard key={inst.dir + inst.family} appid={appid} inst={inst} index={i} />
				))}
			</div>
		</Section>
	);
}
