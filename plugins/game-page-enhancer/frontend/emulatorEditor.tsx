import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CATALOG } from './emulatorCatalog';
import { boolString, fieldMeta, groupOf, isCountSection, isHiddenSection, isOn, POSITIONS, type FieldMeta } from './emulatorMeta';
import { EditorWindow, WinInfo } from './emulatorOverlay';
import { getOverride } from './matchStore';
import { mirrorChanges } from './emulatorGroup';
import { Seg, Sel, Sw } from './settingsKit';
import { applyChanges, FAMILY_NAMES, getRow, LANGUAGES, mySteamIds, myAccountName, onEmulatorData, readFile, scanGame, type Change, type Family, type FileView, type Install } from './emulators';
import { getEmuProfile } from './prefs';
import { Btn, Icon, InfoDot, Muted, Select, Switch, TextInput } from './ui';

/**
 * Save writes every copy of this emulator in the game (see emulatorGroup.ts), so they stay the same.
 * Every setting of one emulator install: the settings its files hold AND the ones they do not hold yet ("not set", from the catalog of
 * every key the library's emulator files are known to use), grouped in categories, searchable, with one Save. Writing a setting that is
 * not set adds it to the file; a file the install lacks altogether (a gbe_fork install without configs.overlay.ini, say) is created, and
 * Undo removes it again. Used inline in the Emulator widget and by the pop-out window (its frame is in emulatorOverlay.tsx).
 */

type Loaded = { path: string; name: string; view: FileView; loose: boolean };
type Pending = Record<string, string>;
/** Changes that were not saved when the window closed (Esc, a click beside it, another page): there again when it opens, until Steam restarts. */
const drafts = new Map<string, Pending>();
const UNSET = '\u0000unset'; // pending value meaning "remove this line from the file"
export type FieldRow = { id: string; path: string; sec: string; key: string; val: string; file: string; loose?: boolean; ghost?: boolean };

const ORDER = ['Profile', 'Saves', 'General', 'Settings', 'Network', 'Achievements','Overlay', 'Overlay look', 'Misc', 'App', 'Cloud saves', 'Loose files'];


type Suggestion = { label: string; value: string; tip?: string };

/** The chips of a field: what its metadata declares, with the `@tokens` filled in from this account, the emulator profile and the game. */
function suggestionsFor(meta: FieldMeta, realAppId: string | undefined): Suggestion[] {
	const out: Suggestion[] = [];
	const add = (value: string | undefined, label?: string, tip?: string) => {
		if (value && !out.some((o) => o.value === value)) out.push({ value, label: label ?? value, tip });
	};
	for (const item of meta.sugg ?? []) {
		if (Array.isArray(item)) add(item[0], item[1], item[0]);
		else if (item === '@myName') add(myAccountName(), undefined, 'Your Steam account name');
		else if (item === '@profileName') add(getEmuProfile().username, undefined, 'The name in your emulator profile');
		else if (item === '@profileSaves') add(getEmuProfile().saves, undefined, 'The save folder name in your emulator profile');
		else if (item === '@mySteamId') add(mySteamIds()?.id64, 'My ID', mySteamIds()?.id64);
		else if (item === '@myAccountId') add(mySteamIds()?.accountid, 'My ID', mySteamIds()?.accountid);
		else if (item === '@realAppId') add(realAppId, undefined, 'The Steam game this one is matched to');
		else add(item);
	}
	return out.slice(0, 5);
}

/** The fixed choices of a field (with the file's own value added when it is none of them), or null for a free field. */
function choicesFor(meta: FieldMeta, val: string): Array<{ v: string; l: string }> | null {
	const list: Array<[string, string]> | null =
		meta.type === 'language' ? LANGUAGES.map((l) => [l.data, l.label]) : meta.type === 'position' ? POSITIONS.map((p) => [p, p.replace('_', ' ')]) : meta.type === 'choice' ? meta.opts ?? [] : null;
	if (!list) return null;
	return (list.some(([v]) => v === val) ? list : ([[val, val || '—'], ...list] as Array<[string, string]>)).map(([v, l]) => ({ v, l }));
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

export function EmulatorEditor({ appid, dir, family, layout, onSaved, onClose }: { appid: number; dir: string; family: Family; layout: 'inline' | 'window'; onSaved?: () => void; onClose?: () => void }) {
	const [, bump] = useState(0);
	useEffect(() => onEmulatorData(() => bump((n) => n + 1)), []);
	const row = getRow(appid);
	const inst: Install | undefined = row?.installs.find((i) => i.dir === dir && i.family === family);
	// the other folders holding this emulator: Save goes to them too
	const copies = row?.installs.filter((i) => i.family === family && !i.shadowed && i.dir !== dir) ?? [];
	const [files, setFiles] = useState<Loaded[] | null>(null);
	const [group, setGroup] = useState('');
	const draft = `${appid}|${dir}|${family}`;
	const [pending, put] = useState<Pending>(() => drafts.get(draft) ?? {});
	useEffect(() => put(drafts.get(draft) ?? {}), [draft]);
	const setPending = (next: Pending | ((p: Pending) => Pending)): void =>
		put((p) => {
			const now = typeof next === 'function' ? next(p) : next;
			if (Object.keys(now).length) drafts.set(draft, now);
			else drafts.delete(draft);
			return now;
		});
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

	const asked = useRef(0);
	const load = useCallback(async () => {
		if (!inst) return;
		const mine = ++asked.current;
		const all = [...inst.files.map((f) => ({ ...f, loose: false })), ...inst.loose.map((f) => ({ ...f, loose: true }))];
		const out: Loaded[] = [];
		for (const f of all) out.push({ path: f.path, name: f.name, loose: f.loose, view: await readFile(f.path) });
		if (mine === asked.current) setFiles(out); // a slow read of the copy shown before must not land here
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
		const sent = pending;
		const changes: Change[] = [];
		for (const rows of groups.map.values()) {
			for (const r of rows) {
				if (!(r.id in pending)) continue;
				const gone = pending[r.id] === UNSET;
				const base = { path: r.path, name: r.file, label: r.key, setting: 'edit', old: r.ghost ? null : r.val, new: gone ? '' : pending[r.id] };
					changes.push(r.loose ? { ...base, kind: 'file' } : { ...base, kind: gone ? 'unset' : 'ini', sec: r.sec, key: r.key });
			}
		}
		const all = inst && !inst.shadowed ? mirrorChanges(changes, inst, copies) : { changes, skipped: [] };
		const res = await applyChanges(all.changes);
		const folders = copies.length && !inst?.shadowed ? ` in ${copies.length + 1 - all.skipped.length} folders` : '';
		setMsg(res.ok ? `Saved ${changes.length} change${changes.length === 1 ? '' : 's'}${folders}. Undo restores the originals.${all.skipped.length ? ` No matching file in ${all.skipped.join(', ')}.` : ''}` : `Could not write: ${res.failed[0]?.error ?? 'unknown error'}`);
		setBusy(false);
		await scanGame(appid);
		if (res.ok) {
			setPending((p) => Object.fromEntries(Object.entries(p).filter(([k, v]) => sent[k] !== v))); // what was typed while it saved stays
			await load();
		}
		onSaved?.();
	};

	if (!inst) return <Muted>This game no longer has an emulator install.</Muted>;

	const realAppId = String(getOverride(appid) ?? (inst.values.appid || '')) || undefined;

	/** Everything one row needs, the same for the inline list and the window. */
	const rowState = (r: FieldRow) => {
		const meta: FieldMeta = r.loose ? { label: r.key, type: 'text', desc: 'A one-line override file next to the emulator.' } : fieldMeta(r.key, r.sec, r.val);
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
		const chips = r.loose || meta.type !== 'text' && meta.type !== 'number' ? [] : suggestionsFor(meta, realAppId);
		const check = r.loose ? <span className="gpe-emu-chk-gap" /> : <Check on={enabled} onChange={toggle} label={`Write ${meta.label} in the file`} />;
		// a chip on a line that is not in the file yet adds it with that value
		const pick = (v: string) => (r.ghost && !enabled ? setPending((p) => ({ ...p, [r.id]: v })) : set(v));
		return { meta, isPending, enabled, val, set, pick, chips, check, choices: choicesFor(meta, val) };
	};
	const chipButtons = (st: ReturnType<typeof rowState>, r: FieldRow) =>
		st.chips.map((c) => (
			<button key={c.value} type="button" className={layout === 'window' ? 'gs-chip' : 'gpe-emu-chip'} aria-pressed={layout === 'window' ? st.enabled && st.val === c.value : undefined} disabled={!st.enabled && !r.ghost} title={c.tip ?? c.value} onClick={() => st.pick(c.value)}>
				{c.label}
			</button>
		));

	const counts = groups.counts.size > 0 && (
		<Muted style={{ marginTop: 10 }}>{Array.from(groups.counts).map(([s, n]) => `${n} ${s} entr${n === 1 ? 'y' : 'ies'}`).join(' · ')}: part of the emulator pack, shown for reference and not edited here.</Muted>
	);

	if (layout === 'window') {
		const windowRow = (r: FieldRow) => {
			const st = rowState(r);
			const { meta, val, set, enabled } = st;
			return (
				<div key={r.id} className={`gs-row ${st.isPending ? 'is-chg' : ''}`} style={{ display: 'flex', flexWrap: 'wrap' }}>
					{st.check}
					<div className="gs-lab" style={{ flex: '1 1 0', minWidth: 0, opacity: enabled ? 1 : 0.55 }}>
						<div className="gs-lab-l">
							<i className="gs-dot" aria-hidden="true" />
							<span className="t">{meta.label}</span>
							<WinInfo tip={meta.desc} />
						</div>
						<span className="gs-sub" style={{ flexBasis: '100%' }}>{r.file}{r.ghost && !enabled ? ' · not set' : ''}</span>
					</div>
					<div className="gs-ctl" aria-disabled={!enabled} style={enabled ? undefined : { opacity: 0.4, pointerEvents: 'none' }}>
						{meta.type === 'bool' ? (
							<Sw label={meta.label} on={isOn(val)} onChange={(on) => set(boolString(r.val, on))} />
						) : st.choices ? (
							st.choices.length <= 5 ? <Seg label={meta.label} opts={st.choices} value={val} onChange={(v) => set(String(v))} /> : <Sel label={meta.label} opts={st.choices} value={val} onChange={(v) => set(String(v))} />
						) : meta.type === 'readonly' ? (
							<span className="gs-mut">{val || '—'}</span>
						) : (
							<input className={`gs-inp ${r.loose ? 'wide' : ''}`} type="text" value={val} disabled={!enabled} spellCheck={false} aria-label={meta.label} onChange={(e) => set(e.target.value)} />
						)}
					</div>
					{st.chips.length > 0 && (
						<div className="gs-chips" style={{ flexBasis: '100%', justifyContent: 'flex-end', padding: '0 0 4px' }}>
							{chipButtons(st, r)}
						</div>
					)}
				</div>
			);
		};
		return (
			<EditorWindow
				title={row?.name ?? ''}
				sub={`${FAMILY_NAMES[inst.family]} · ${inst.rel === '.' ? 'game folder' : inst.rel}`}
				subTip={inst.dir}
				query={query}
				onQuery={setQuery}
				groups={names.map((n) => ({ id: n, set: setCount(n), total: groups.map.get(n)?.length ?? 0 }))}
				active={active}
				onGroup={(n) => (setQuery(''), setGroup(n), setCap(80))}
				onClose={onClose!}
				foot={
					<>
						<span className="gs-mut">{msg || (dirty.length ? `${dirty.length} unsaved change${dirty.length === 1 ? '' : 's'}` : 'Nothing is written until you save. Each file is backed up first.')}</span>
						<span className="gs-sp" />
						<button type="button" className="gs-btn" disabled={!dirty.length || busy} onClick={() => setPending({})}>
							Discard
						</button>
						<button type="button" className="gs-btn pri" disabled={!dirty.length || busy} onClick={() => void save()}>
							Save Changes{dirty.length ? ` (${dirty.length})` : ''}
						</button>
					</>
				}
			>
				{!files ? (
					<div className="ep-empty">Reading the files…</div>
				) : !names.length ? (
					<div className="ep-empty">Nothing to edit in this install.</div>
				) : !shown.length ? (
					<div className="ep-empty">Nothing matches that.</div>
				) : (
					<div className="gs-card">
						<div className="gs-card-b">
							{shown.slice(0, cap).map(windowRow)}
							{shown.length > cap && (
								<button type="button" className="gs-btn sm" style={{ margin: 10 }} onClick={() => setCap(1e9)}>
									Show All {shown.length}
								</button>
							)}
						</div>
					</div>
				)}
				{counts}
			</EditorWindow>
		);
	}

	const fields = (
		<div className="gpe-emu-fields inlinegrid">
			{shown.slice(0, cap).map((r) => {
				const st = rowState(r);
				const { meta, isPending, enabled, val, set, check } = st;
				const label = (
					<span className="gpe-emu-fname">
						<span className="gpe-emu-ftext" title={`${meta.label} (${r.file})`}>{meta.label}</span>
						{!!meta.desc && <InfoDot text={meta.desc} />}
					</span>
				);
				const control = (
					<div className="gpe-emu-fin" aria-disabled={!enabled} data-type={meta.type}>
						{meta.type === 'bool' ? (
										<Switch label={meta.label} checked={isOn(val)} disabled={!enabled} onChange={(on) => set(boolString(r.val, on))} />
									) : st.choices ? (
										<Select<string> label={meta.label} disabled={!enabled} options={st.choices.map((o) => ({ data: o.v, label: o.l }))} value={val} onChange={set} />
									) : meta.type === 'readonly' ? (
										<span className="gpe-emu-ro">{val || '—'}</span>
									) : (
										<TextInput value={val} disabled={!enabled} onChange={(e) => set(e.target.value)} />
									)}
					</div>
				);
				// a setting without quick-fill chips is one dense row (several per line); only the ones with chips keep a card
				if (!r.loose && st.chips.length === 0) {
					return (
						<div key={r.id} className={`gpe-emu-field row ${isPending ? 'dirty' : ''} ${enabled ? 'on' : 'off'}`}>
							{check}
							{label}
							{control}
						</div>
					);
				}
				return (
					<div key={r.id} className={`gpe-emu-field ${isPending ? 'dirty' : ''} ${enabled ? 'on' : 'off'}`}>
						<div className="gpe-emu-flabel">{label}</div>
						<div className="gpe-emu-fctl">
							{check}
							{control}
						</div>
						<div className="gpe-emu-chips">{chipButtons(st, r)}</div>
					</div>
				);
			})}
			{shown.length > cap && (
				<button type="button" className="gpe-emu-chip" onClick={() => setCap(1e9)}>
					Show All {shown.length}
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
