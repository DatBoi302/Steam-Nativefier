import { useCallback, useEffect, useMemo, useState } from 'react';
import { CATALOG } from './emulatorCatalog';
import { boolString, fieldMeta, groupOf, isCountSection, isHiddenSection, isOn, POSITIONS } from './emulatorMeta';
import { applyChanges, getRow, LANGUAGES, onEmulatorData, readFile, scanGame, type Change, type Family, type FileView, type Install } from './emulators';
import { Btn, Muted, Select, Switch, TextInput } from './ui';

/**
 * Every setting of one emulator install: the settings its files hold AND the ones they do not hold yet ("not set", from the catalog of
 * every key the library's emulator files are known to use), grouped in categories, searchable, with one Save. Writing a setting that is
 * not set adds it to the file; a file the install lacks altogether (a gbe_fork install without configs.overlay.ini, say) is created, and
 * Undo removes it again. Used inline in the Emulator widget and, as a sidebar layout, by the pop-out window (emulatorOverlay.tsx).
 */

type Loaded = { path: string; name: string; view: FileView; loose: boolean };
export type FieldRow = { id: string; path: string; sec: string; key: string; val: string; file: string; loose?: boolean; ghost?: boolean };

const ORDER = ['Profile', 'Saves', 'General', 'Settings', 'Network', 'Stats & achievements', 'Overlay', 'Overlay look', 'Misc', 'App', 'Cloud saves', 'Loose files'];

export function EmulatorEditor({ appid, dir, family, layout, onSaved }: { appid: number; dir: string; family: Family; layout: 'inline' | 'sidebar'; onSaved?: () => void }) {
	const [, bump] = useState(0);
	useEffect(() => onEmulatorData(() => bump((n) => n + 1)), []);
	const row = getRow(appid);
	const inst: Install | undefined = row?.installs.find((i) => i.dir === dir && i.family === family);
	const [files, setFiles] = useState<Loaded[] | null>(null);
	const [group, setGroup] = useState('');
	const [pending, setPending] = useState<Record<string, string>>({});
	const [msg, setMsg] = useState('');
	const [busy, setBusy] = useState(false);
	const [query, setQuery] = useState('');

	const load = useCallback(async () => {
		if (!inst) return;
		const all = [...inst.files.map((f) => ({ ...f, loose: false })), ...inst.loose.map((f) => ({ ...f, loose: true }))];
		const out: Loaded[] = [];
		for (const f of all) out.push({ path: f.path, name: f.name, loose: f.loose, view: await readFile(f.path) });
		setFiles(out);
		setPending({});
	}, [inst?.dir, inst?.family, inst?.files.length, inst?.loose.length]);
	useEffect(() => void load(), [load]);

	const groups = useMemo(() => {
		const map = new Map<string, FieldRow[]>();
		const counts = new Map<string, number>();
		const push = (g: string, r: FieldRow) => {
			const arr = map.get(g) ?? [];
			arr.push(r);
			map.set(g, arr);
		};
		const have = new Set<string>(); // file|sec|key (lower case) of everything the files hold
		for (const f of files ?? []) {
			if (f.view.kind === 'txt') {
				push('Loose files', { id: `${f.path}||`, path: f.path, sec: '', key: f.name, val: f.view.text ?? '', file: f.name, loose: true });
				continue;
			}
			for (const r of f.view.rows ?? []) {
				if (isHiddenSection(r.sec)) continue;
				if (isCountSection(r.sec)) {
					counts.set(r.sec, (counts.get(r.sec) ?? 0) + 1);
					continue;
				}
				have.add(`${f.name.toLowerCase()}|${r.sec.toLowerCase()}|${r.key.toLowerCase()}`);
				push(groupOf(r.sec), { id: `${f.path}|${r.sec}|${r.key}`, path: f.path, sec: r.sec, key: r.key, val: r.val, file: f.name });
			}
		}
		// what the files do not hold yet
		if (inst && files) {
			const folder = inst.settings ?? '';
			for (const [fname, keys] of Object.entries(CATALOG[family] ?? {})) {
				const existing = files.find((f) => f.name.toLowerCase() === fname);
				const path = existing?.path ?? (family === 'gbe' && folder ? `${folder}/${fname}` : '');
				if (!path) continue; // only gbe_fork installs may grow a new file
				for (const k of keys) {
					if (have.has(`${fname}|${k.sec.toLowerCase()}|${k.key.toLowerCase()}`)) continue;
					push(groupOf(k.sec), { id: `${path}|${k.sec}|${k.key}`, path, sec: k.sec, key: k.key, val: k.def, file: fname, ghost: true });
				}
			}
		}
		return { map, counts };
	}, [files, inst?.settings, family]);

	const names = Array.from(groups.map.keys()).sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99));
	const active = names.includes(group) ? group : names[0] ?? '';
	const dirty = Object.keys(pending);
	const q = query.trim().toLowerCase();
	const shown = q
		? names.flatMap((n) => (groups.map.get(n) ?? []).filter((r) => (fieldMeta(r.key, r.sec, r.val).label + ' ' + r.key).toLowerCase().includes(q)))
		: groups.map.get(active) ?? [];
	const setCount = (n: string) => (groups.map.get(n) ?? []).filter((r) => !r.ghost).length;

	const save = async () => {
		setBusy(true);
		const changes: Change[] = [];
		for (const rows of groups.map.values()) {
			for (const r of rows) {
				if (!(r.id in pending)) continue;
				const base = { path: r.path, name: r.file, label: r.key, setting: 'edit', old: r.ghost ? null : r.val, new: pending[r.id] };
				changes.push(r.loose ? { ...base, kind: 'file' } : { ...base, kind: 'ini', sec: r.sec, key: r.key });
			}
		}
		const res = await applyChanges(changes);
		setMsg(res.ok ? `Saved ${changes.length} change${changes.length === 1 ? '' : 's'}. Undo restores the originals.` : `Could not write: ${res.failed[0]?.error ?? 'unknown error'}`);
		setBusy(false);
		await scanGame(appid);
		if (res.ok) await load();
		onSaved?.();
	};

	if (!inst) return <Muted>This game no longer has an emulator install.</Muted>;

	const fields = (
		<div className={`gpe-emu-fields ${layout === 'sidebar' ? 'wide' : 'inlinegrid'}`}>
			{shown.map((r) => {
				const val = r.id in pending ? pending[r.id] : r.val;
				const meta = r.loose ? { label: r.key, type: 'text' as const, desc: 'A one-line override file next to the emulator.' } : fieldMeta(r.key, r.sec, r.val);
				const set = (v: string) => setPending((p) => (v === r.val ? Object.fromEntries(Object.entries(p).filter(([k]) => k !== r.id)) : { ...p, [r.id]: v }));
				return (
					<div key={r.id} className={`gpe-emu-field ${r.id in pending ? 'dirty' : ''} ${r.ghost ? 'ghost' : ''}`} title={meta.desc}>
						<div className="gpe-emu-flabel">
							<span>{meta.label}</span>
							<span className="gpe-emu-ffile">{r.ghost ? 'not set' : r.file}</span>
						</div>
						{meta.desc && <div className="gpe-emu-fdesc">{meta.desc}</div>}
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
			{files && shown.length === 0 && names.length > 0 && <Muted>No setting matches “{query}”.</Muted>}
		</div>
	);

	const footer = (
		<div className="gpe-emu-editor-foot">
			<Muted style={{ flex: 1 }}>{msg || (dirty.length ? `${dirty.length} unsaved change${dirty.length === 1 ? '' : 's'}` : 'Settings marked “not set” are written to the file when you change them. The original of every file is kept as .gpe-bak.')}</Muted>
			<Btn disabled={!dirty.length || busy} onClick={() => setPending({})}>
				Discard
			</Btn>
			<Btn variant="primary" disabled={!dirty.length || busy} onClick={() => void save()}>
				Save changes{dirty.length ? ` (${dirty.length})` : ''}
			</Btn>
		</div>
	);

	const counts = groups.counts.size > 0 && (
		<Muted style={{ marginTop: 10 }}>{Array.from(groups.counts).map(([s, n]) => `${n} ${s} entr${n === 1 ? 'y' : 'ies'}`).join(' · ')}: part of the emulator pack, shown for reference and not edited here.</Muted>
	);

	if (layout === 'sidebar') {
		// the pop-out window lays the pieces out itself (sidebar, search in the header): it takes them from here
		return (
			<>
				<div className="gpe-emu-page-body">
					<div className="gpe-emu-side">
						{names.map((n) => (
							<button key={n} type="button" className={`gpe-emu-sidebtn ${!q && n === active ? 'on' : ''}`} onClick={() => (setQuery(''), setGroup(n))}>
								<span>{n}</span>
								<span className="gpe-emu-sidecount">{setCount(n)}/{groups.map.get(n)?.length}</span>
							</button>
						))}
						{files && names.length === 0 && <Muted>Nothing to edit in this install.</Muted>}
					</div>
					<div className="gpe-emu-main">
						{!files && <Muted>Reading the files…</Muted>}
						<div style={{ width: 240, marginBottom: 10 }}>
							<TextInput value={query} onChange={(e) => setQuery(e.target.value)} onClear={() => setQuery('')} placeholder="Search settings" />
						</div>
						{fields}
						{counts}
					</div>
				</div>
				<div className="gpe-emu-page-foot">{footer}</div>
			</>
		);
	}

	return (
		<div className="gpe-emu-editor-inline">
			<div className="gpe-emu-editor-top">
				<div className="gpe-emu-cats" role="tablist">
					{names.map((n) => (
						<button key={n} type="button" role="tab" aria-selected={!q && n === active} className={`gpe-emu-cat ${!q && n === active ? 'on' : ''}`} onClick={() => (setQuery(''), setGroup(n))}>
							{n}
							<span>{setCount(n)}/{groups.map.get(n)?.length}</span>
						</button>
					))}
				</div>
				<div className="gpe-emu-editor-search">
					<TextInput value={query} onChange={(e) => setQuery(e.target.value)} onClear={() => setQuery('')} placeholder="Search settings" />
				</div>
			</div>
			{!files && <Muted>Reading the files…</Muted>}
			{files && names.length === 0 && <Muted>Nothing to edit in this install.</Muted>}
			{fields}
			{counts}
			{footer}
		</div>
	);
}
