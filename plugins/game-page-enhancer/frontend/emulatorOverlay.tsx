import { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { applyChanges, FAMILY_NAMES, getRow, LANGUAGES, onEmulatorData, readFile, scanGame, type Change, type Family, type FileView, type Install } from './emulators';
import { boolString, fieldMeta, groupOf, isCountSection, isHiddenSection, isOn, POSITIONS } from './emulatorMeta';
import { getLibraryDocument, ensureStyles } from './dom';
import { getCurrentAppid } from './pageWatcher';
import { Btn, Muted, Select, Switch, TextInput } from './ui';

/**
 * The dedicated page for every setting of one game's emulator: a sidebar of categories on the left, the settings of the chosen
 * category on the right, one Save for the whole page. It opens over the game page (the way the Achievements page does), so the page's own
 * widgets never have to make room for dozens of settings. Esc, the X or a click outside closes it.
 */

const MARKER = 'data-gpe-emu-page';
let host: HTMLElement | null = null;
let root: Root | null = null;
let outside: ((e: MouseEvent) => void) | null = null;
let keys: ((e: KeyboardEvent) => void) | null = null;

export function closeEmulatorEditor() {
	const doc = getLibraryDocument();
	if (outside) doc.removeEventListener('mousedown', outside, true);
	if (keys) doc.removeEventListener('keydown', keys, true);
	outside = keys = null;
	const h = host;
	const r = root;
	host = null;
	root = null;
	if (h) {
		h.classList.add('leaving');
		setTimeout(() => {
			try {
				r?.unmount();
			} catch {
				/* already gone */
			}
			h.remove();
		}, 200);
	}
}

export function openEmulatorEditor(appid: number, dir: string, family: Family) {
	const doc = getLibraryDocument();
	ensureStyles(doc);
	if (host) closeEmulatorEditor();
	const parent = doc.querySelector('.AppDetailsMain') ?? doc.body;
	const h = doc.createElement('div');
	h.setAttribute(MARKER, String(appid));
	h.className = 'gpe-emu-page-host';
	parent.appendChild(h);
	host = h;
	outside = (e) => {
		const t = e.target as Element | null;
		if (t?.closest?.('.gpe-emu-page, .gpe-select-list, .gpe-tip')) return;
		closeEmulatorEditor();
	};
	keys = (e) => {
		if (e.key === 'Escape' && !doc.querySelector('.gpe-select-list')) {
			e.stopPropagation();
			closeEmulatorEditor();
		}
	};
	doc.addEventListener('mousedown', outside, true);
	doc.addEventListener('keydown', keys, true);
	root = createRoot(h);
	root.render(<EditorPage appid={appid} dir={dir} family={family} />);
	void getCurrentAppid;
}

// ---- the page ----------------------------------------------------------------------------------------------------------

type Loaded = { path: string; name: string; view: FileView; loose: boolean };
type FieldRow = { id: string; path: string; sec: string; key: string; val: string; file: string; loose?: boolean };

const ORDER = ['Profile', 'Saves', 'General', 'Settings', 'Network', 'Stats & achievements', 'Overlay', 'Overlay look', 'Misc', 'App', 'Cloud saves', 'Loose files'];

function EditorPage({ appid, dir, family }: { appid: number; dir: string; family: Family }) {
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
	}, [inst?.dir, inst?.family, inst?.files.length]);
	useEffect(() => void load(), [load]);

	const groups = useMemo(() => {
		const map = new Map<string, FieldRow[]>();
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

	const names = Array.from(groups.map.keys()).sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99));
	const active = names.includes(group) ? group : names[0] ?? '';
	const dirty = Object.keys(pending);
	const q = query.trim().toLowerCase();
	const shown = q
		? names.flatMap((n) => (groups.map.get(n) ?? []).filter((r) => (fieldMeta(r.key, r.sec, r.val).label + ' ' + r.key).toLowerCase().includes(q)))
		: groups.map.get(active) ?? [];

	const save = async () => {
		setBusy(true);
		const changes: Change[] = [];
		for (const rows of groups.map.values()) {
			for (const r of rows) {
				if (!(r.id in pending)) continue;
				changes.push(r.loose ? { path: r.path, name: r.file, label: r.key, setting: 'edit', old: r.val, new: pending[r.id], kind: 'file' } : { path: r.path, name: r.file, label: r.key, setting: 'edit', old: r.val, new: pending[r.id], kind: 'ini', sec: r.sec, key: r.key });
			}
		}
		const res = await applyChanges(changes);
		setMsg(res.ok ? `Saved ${changes.length} change${changes.length === 1 ? '' : 's'}. The original of every file is kept as .gpe-bak.` : `Could not write: ${res.failed[0]?.error ?? 'unknown error'}`);
		setBusy(false);
		await scanGame(appid);
		if (res.ok) await load();
	};

	if (!inst) return <div className="gpe-emu-page" onMouseDown={(e) => e.stopPropagation()}><Muted>This game no longer has an emulator install.</Muted></div>;

	return (
		<div className="gpe-emu-page" role="dialog" aria-label="Emulator settings">
			<div className="gpe-emu-page-head">
				<div>
					<div className="gpe-emu-page-title">{row?.name}</div>
					<div className="gpe-emu-page-sub">
						{FAMILY_NAMES[inst.family]} · <span title={inst.dir}>{inst.rel === '.' ? 'game folder' : inst.rel}</span>
					</div>
				</div>
				<div style={{ flex: 1 }} />
				<div style={{ width: 220 }}>
					<TextInput value={query} onChange={(e) => setQuery(e.target.value)} onClear={() => setQuery('')} placeholder="Search settings" />
				</div>
				<div className="gpe-emu-page-x" role="button" aria-label="Close (Esc)" title="Close (Esc)" onClick={closeEmulatorEditor}>
					<span />
					<span />
				</div>
			</div>
			<div className="gpe-emu-page-body">
				<div className="gpe-emu-side">
					{names.map((n) => (
						<button key={n} type="button" className={`gpe-emu-sidebtn ${!q && n === active ? 'on' : ''}`} onClick={() => (setQuery(''), setGroup(n))}>
							<span>{n}</span>
							<span className="gpe-emu-sidecount">{groups.map.get(n)?.length}</span>
						</button>
					))}
					{files && names.length === 0 && <Muted>Nothing to edit in this install.</Muted>}
				</div>
				<div className="gpe-emu-main">
					{!files && <Muted>Reading the files…</Muted>}
					<div className="gpe-emu-fields wide">
						{shown.map((r) => {
							const val = r.id in pending ? pending[r.id] : r.val;
							const meta = r.loose ? { label: r.key, type: 'text' as const, desc: 'A one-line override file next to the emulator.' } : fieldMeta(r.key, r.sec, r.val);
							const set = (v: string) => setPending((p) => (v === r.val ? Object.fromEntries(Object.entries(p).filter(([k]) => k !== r.id)) : { ...p, [r.id]: v }));
							return (
								<div key={r.id} className={`gpe-emu-field ${r.id in pending ? 'dirty' : ''}`} title={meta.desc}>
									<div className="gpe-emu-flabel">
										<span>{meta.label}</span>
										<span className="gpe-emu-ffile">{r.file}</span>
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
					{groups.counts.size > 0 && (
						<Muted style={{ marginTop: 10 }}>{Array.from(groups.counts).map(([s, n]) => `${n} ${s} entr${n === 1 ? 'y' : 'ies'}`).join(' · ')}: part of the emulator pack, shown here for reference and not edited.</Muted>
					)}
				</div>
			</div>
			<div className="gpe-emu-page-foot">
				<Muted style={{ flex: 1 }}>{msg || (dirty.length ? `${dirty.length} unsaved change${dirty.length === 1 ? '' : 's'}` : 'Edits are written when you press Save; the original of every file is kept as .gpe-bak.')}</Muted>
				<Btn disabled={!dirty.length || busy} onClick={() => setPending({})}>
					Discard
				</Btn>
				<Btn variant="primary" disabled={!dirty.length || busy} onClick={() => void save()}>
					Save changes{dirty.length ? ` (${dirty.length})` : ''}
				</Btn>
			</div>
		</div>
	);
}
