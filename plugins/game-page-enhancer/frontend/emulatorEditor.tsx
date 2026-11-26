import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CATALOG } from './emulatorCatalog';
import { boolString, fieldMeta, groupOf, isCountSection, isHiddenSection, isOn, POSITIONS } from './emulatorMeta';
import { applyChanges, getRow, LANGUAGES, mySteamIds, myAccountName, onEmulatorData, readFile, scanGame, type Change, type Family, type FileView, type Install } from './emulators';
import { getEmuProfile } from './prefs';
import { Btn, Icon, InfoDot, Muted, Select, Switch, TextInput } from './ui';

/**
 * Every setting of one emulator install: the settings its files hold AND the ones they do not hold yet ("not set", from the catalog of
 * every key the library's emulator files are known to use), grouped in categories, searchable, with one Save. Writing a setting that is
 * not set adds it to the file; a file the install lacks altogether (a gbe_fork install without configs.overlay.ini, say) is created, and
 * Undo removes it again. Used inline in the Emulator widget and, as a sidebar layout, by the pop-out window (emulatorOverlay.tsx).
 */

type Loaded = { path: string; name: string; view: FileView; loose: boolean };
const UNSET = '\u0000unset'; // pending value meaning "remove this line from the file"
export type FieldRow = { id: string; path: string; sec: string; key: string; val: string; file: string; loose?: boolean; ghost?: boolean };

const ORDER = ['Profile', 'Saves', 'General', 'Settings', 'Network', 'Achievements','Overlay', 'Overlay look', 'Misc', 'App', 'Cloud saves', 'Loose files'];


/** Quick-fill chips for a setting: "smart" ones (your name, your ID...) and a few common values. */
function suggestionsFor(key: string): Array<{ label: string; value: string; tip?: string }> {
	const out: Array<{ label: string; value: string; tip?: string }> = [];
	const add = (label: string, value: string | undefined, tip?: string) => {
		if (value && !out.some((o) => o.value === value)) out.push({ label, value, tip });
	};
	const profile = getEmuProfile();
	switch (key.toLowerCase()) {
		case 'account_name':
			add(myAccountName() || '', myAccountName(), 'Your Steam account name');
			add(profile.username, profile.username, 'The name in your emulator profile');
			add('Player', 'Player');
			break;
		case 'account_steamid': {
			const me = mySteamIds();
			add('My ID', me?.id64, me?.id64);
			add('Stock ID', '76561197960287930', '76561197960287930');
			break;
		}
		case 'ip_country':
			['US', 'GB', 'DE', 'FR'].forEach((c) => add(c, c));
			break;
		case 'saves_folder_name':
			add(profile.saves, profile.saves, 'The save folder name in your emulator profile');
			add('GSE Saves', 'GSE Saves');
			add('Goldberg', 'Goldberg SteamEmu Saves', 'Goldberg SteamEmu Saves');
			break;
		case 'listen_port':
			add('47584', '47584', 'The default port');
			break;
	}
	return out.slice(0, 3);
}

function Check({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
	return (
		<button type="button" role="checkbox" aria-checked={on} aria-label={label} title={on ? 'In the file. Untick to remove it and use the default.' : 'Not in the file. Tick to add it.'} className={`gpe-emu-chk ${on ? 'on' : ''}`} onClick={() => onChange(!on)}>
			<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
				<path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" pathLength="1" />
			</svg>
		</button>
	);
}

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
	const [searchOpen, setSearchOpen] = useState(false);
	const [cap, setCap] = useState(80); // a long list (a DLC list of hundreds) shows its first rows, the rest on request
	const strip = useRef<HTMLDivElement | null>(null);
	const [edges, setEdges] = useState({ left: false, right: false });
	const measureEdges = useCallback(() => {
		const el = strip.current;
		if (el) setEdges({ left: el.scrollLeft > 2, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 });
	}, []);
	// the wheel scrolls the tab strip sideways (a non-passive listener: React's own wheel handler may not stop the page from scrolling)
	useEffect(() => {
		const el = strip.current;
		if (!el) return undefined;
		const onWheel = (e: WheelEvent) => {
			if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
			e.preventDefault();
			el.scrollLeft += e.deltaY;
		};
		el.addEventListener('wheel', onWheel, { passive: false });
		measureEdges();
		return () => el.removeEventListener('wheel', onWheel);
	});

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
				const gone = pending[r.id] === UNSET;
				const base = { path: r.path, name: r.file, label: r.key, setting: 'edit', old: r.ghost ? null : r.val, new: gone ? '' : pending[r.id] };
					changes.push(r.loose ? { ...base, kind: 'file' } : { ...base, kind: gone ? 'unset' : 'ini', sec: r.sec, key: r.key });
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
			{shown.slice(0, cap).map((r) => {
				const meta = r.loose ? { label: r.key, type: 'text' as const, desc: 'A one-line override file next to the emulator.' } : fieldMeta(r.key, r.sec, r.val);
				const isPending = r.id in pending;
				const gone = pending[r.id] === UNSET;
				// "enabled" = the line exists (or will) in the file; a value can only be edited while it does
				const enabled = r.loose ? true : r.ghost ? isPending && !gone : !gone;
				const val = isPending && !gone ? pending[r.id] : r.val;
				const drop = (id: string) => setPending((p) => Object.fromEntries(Object.entries(p).filter(([k]) => k !== id)));
				const set = (v: string) => setPending((p) => (v === r.val && !r.ghost ? Object.fromEntries(Object.entries(p).filter(([k]) => k !== r.id)) : { ...p, [r.id]: v }));
				const toggle = (on: boolean) => {
					if (r.ghost) return on ? setPending((p) => ({ ...p, [r.id]: r.val })) : drop(r.id);
					return on ? drop(r.id) : setPending((p) => ({ ...p, [r.id]: UNSET }));
				};
				const long = !!meta.desc;
				const chips = r.loose || meta.type !== 'text' ? [] : suggestionsFor(r.key);
				const check = r.loose ? <span className="gpe-emu-chk-gap" /> : <Check on={enabled} onChange={toggle} label={`Write ${meta.label} in the file`} />;
				const label = (
					<span className="gpe-emu-fname">
						<span className="gpe-emu-ftext" title={`${meta.label} (${r.file})`}>{meta.label}</span>
						{long && <InfoDot text={meta.desc!} />}
					</span>
				);
				// a setting without quick-fill chips is one dense row (several per line); only the ones with chips keep a card
				if (!r.loose && chips.length === 0) {
					return (
						<div key={r.id} className={`gpe-emu-field row ${isPending ? 'dirty' : ''} ${enabled ? 'on' : 'off'}`}>
							{check}
							{label}
							<div className="gpe-emu-fin" aria-disabled={!enabled} data-type={meta.type}>
								{meta.type === 'bool' ? (
									<Switch label={meta.label} checked={isOn(val)} disabled={!enabled} onChange={(on) => set(boolString(r.val, on))} />
								) : meta.type === 'language' ? (
									<Select<string> label={meta.label} disabled={!enabled} options={LANGUAGES.some((l) => l.data === val) ? LANGUAGES : [{ data: val, label: val }, ...LANGUAGES]} value={val} onChange={set} />
								) : meta.type === 'position' ? (
									<Select<string> label={meta.label} disabled={!enabled} options={(POSITIONS.includes(val) ? POSITIONS : [val, ...POSITIONS]).map((p) => ({ data: p, label: p.replace('_', ' ') }))} value={val} onChange={set} />
								) : meta.type === 'choice' ? (
<Select<string> label={meta.label} disabled={!enabled} options={((meta.opts ?? []).some(([v]) => v === val) ? meta.opts ?? [] : ([[val, val], ...(meta.opts ?? [])] as Array<[string, string]>)).map(([v, l]) => ({ data: v, label: l }))} value={val} onChange={set} />
) : meta.type === 'readonly' ? (
									<span className="gpe-emu-ro">{val || '—'}</span>
								) : (
									<TextInput value={val} disabled={!enabled} onChange={(e) => set(e.target.value)} />
								)}
							</div>
							{layout === 'sidebar' && <span className="gpe-emu-ffile">{r.file}</span>}
						</div>
					);
				}
				return (
					<div key={r.id} className={`gpe-emu-field ${isPending ? 'dirty' : ''} ${enabled ? 'on' : 'off'}`}>
						<div className="gpe-emu-flabel">
							{label}
							{layout === 'sidebar' && <span className="gpe-emu-ffile">{r.file}</span>}
						</div>
						<div className="gpe-emu-fctl">
							{check}
							<div className="gpe-emu-fin" aria-disabled={!enabled} data-type={meta.type}>
								{meta.type === 'bool' ? (
									<Switch label={meta.label} checked={isOn(val)} disabled={!enabled} onChange={(on) => set(boolString(r.val, on))} />
								) : meta.type === 'language' ? (
									<Select<string> label={meta.label} disabled={!enabled} options={LANGUAGES.some((l) => l.data === val) ? LANGUAGES : [{ data: val, label: val }, ...LANGUAGES]} value={val} onChange={set} />
								) : meta.type === 'position' ? (
									<Select<string> label={meta.label} disabled={!enabled} options={(POSITIONS.includes(val) ? POSITIONS : [val, ...POSITIONS]).map((p) => ({ data: p, label: p.replace('_', ' ') }))} value={val} onChange={set} />
								) : meta.type === 'choice' ? (
<Select<string> label={meta.label} disabled={!enabled} options={((meta.opts ?? []).some(([v]) => v === val) ? meta.opts ?? [] : ([[val, val], ...(meta.opts ?? [])] as Array<[string, string]>)).map(([v, l]) => ({ data: v, label: l }))} value={val} onChange={set} />
) : meta.type === 'readonly' ? (
									<span className="gpe-emu-ro">{val || '—'}</span>
								) : (
									<TextInput value={val} disabled={!enabled} onChange={(e) => set(e.target.value)} />
								)}
							</div>
						</div>
						<div className="gpe-emu-chips">
							{chips.map((c) => (
								<button key={c.value} type="button" className="gpe-emu-chip" disabled={!enabled && !r.ghost} title={c.tip ?? c.value} onClick={() => (r.ghost && !enabled ? setPending((p) => ({ ...p, [r.id]: c.value })) : set(c.value))}>
									{c.label}
								</button>
							))}
						</div>
					</div>
				);
			})}
			{shown.length > cap && (
					<button type="button" className="gpe-emu-chip" onClick={() => setCap(1e9)}>
						Show all {shown.length}
					</button>
				)}
				{files && shown.length === 0 && names.length > 0 && <Muted>No setting matches “{query}”.</Muted>}
		</div>
	);

	const footer = (
		<div className="gpe-emu-editor-foot">
			<Muted style={{ flex: 1 }}>{msg || (dirty.length ? `${dirty.length} unsaved change${dirty.length === 1 ? '' : 's'}` : '')}</Muted>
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
								{setCount(n) > 0 && <span className="gpe-emu-sidecount" title={`${setCount(n)} of ${groups.map.get(n)?.length} settings are written in the file`}>{setCount(n)}</span>}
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
				<div className="gpe-emu-catswrap">
					<div ref={strip} className={`gpe-emu-cats ${edges.left ? 'fade-l' : ''} ${edges.right ? 'fade-r' : ''}`} role="tablist" onScroll={measureEdges}>
						{names.map((n) => (
							<button key={n} type="button" role="tab" aria-selected={!q && n === active} className={`gpe-emu-cat ${!q && n === active ? 'on' : ''}`} onClick={(e) => (setQuery(''), setSearchOpen(false), setGroup(n), e.currentTarget.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' }))}>
								{n}
								{setCount(n) > 0 && <span title={`${setCount(n)} of ${groups.map.get(n)?.length} settings are written in the file`}>{setCount(n)}</span>}
							</button>
						))}
					</div>
					{(searchOpen || !!q) && (
						<div className="gpe-emu-searchover">
							<TextInput autoFocus value={query} onChange={(e) => setQuery(e.target.value)} onClear={() => setQuery('')} onKeyDown={(e) => e.key === 'Escape' && (setQuery(''), setSearchOpen(false))} placeholder="Search settings" />
						</div>
					)}
				</div>
				<Btn className="gpe-emu-ib sm" title={searchOpen || q ? 'Close the search' : 'Search settings'} aria-label="Search settings" onClick={() => (searchOpen || q ? (setQuery(''), setSearchOpen(false)) : setSearchOpen(true))}>
					<Icon name={searchOpen || q ? 'x' : 'search'} />
				</Btn>
			</div>
			{!files && <Muted>Reading the files…</Muted>}
			{files && names.length === 0 && <Muted>Nothing to edit in this install.</Muted>}
			{fields}
			{counts}
			{footer}
		</div>
	);
}
