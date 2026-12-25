import { steamWord } from './steamWords';
import { useEffect, useRef, useState } from 'react';
import { openInBrowser } from './openLink';
import { refreshCurrentPage } from './pageWatcher';
import { addPreset, applyTemplate, getPresetCache, presetLabel, previewTemplate, readLink, refreshPresetCache, TOKEN_PATTERN, type Preset } from './presetStore';
import { Seg } from './settingsKit';
import { tokenTip, URL_TOKENS } from './ui';

/**
 * Settings -> Links & news -> My links. The list of link buttons the Links box shows: two lists ("On Every Game", "On Games I Pick"),
 * each row folds out to its address, the tokens it can hold, where it shows, Test and Remove. Re-order by dragging the grip (also
 * between the two lists) or with the arrow keys on the grip. Data and saving are the preset store's; nothing here keeps its own copy
 * of the links beyond the order being dragged.
 */

const SAMPLE_GAME = 'Elden Ring';
const SAMPLE_APPID = 1245620;
type ForGame = { appid: number; real: number; name: string };
/** The game whose menu asked for "Add a link": the next time My links opens, its address box is ready for that game. */
let asked: ForGame | null = null;
export const addLinkFor = (g: ForGame): void => void (asked = g);

/** The words an address can hold, filled in for each game. A click puts one where the cursor is. */
function Tokens({ input, value, set, game, disabled }: { input: React.RefObject<HTMLInputElement | null>; value: string; set: (v: string) => void; game: ForGame; disabled?: boolean }) {
	return (
		<div className="gwl-toks" aria-label="Filled in for each game">
			{URL_TOKENS.map(([t, text]) => (
				<button
					key={t}
					type="button"
					disabled={disabled}
					data-tip={tokenTip(t, text, game.name, game.real)}
					onClick={() => {
						const el = input.current;
						const a = el?.selectionStart ?? value.length;
						set(value.slice(0, a) + t + value.slice(el?.selectionEnd ?? a));
						// back into the field (leaving it is what saves a row)
						setTimeout(() => (el?.focus(), el?.setSelectionRange(a + t.length, a + t.length)), 0);
					}}
				>
					{t}
				</button>
			))}
		</div>
	);
}

type Where = 'every' | 'pick' | 'game';
/** Add a link: the only place for it. The line under the address always stands there, so nothing moves while typing. */
function AddLink({ reload }: { reload: () => Promise<void> }) {
	const [game] = useState(() => asked);
	const at: ForGame = game ?? { appid: SAMPLE_APPID, real: SAMPLE_APPID, name: SAMPLE_GAME };
	const [name, setName] = useState('');
	const [addr, setAddr] = useState('');
	const [picked, setPicked] = useState<Where | null>(null);
	const [msg, setMsg] = useState('');
	const [seen, setSeen] = useState('');
	const input = useRef<HTMLInputElement>(null);
	useEffect(() => {
		asked = null;
		if (game) input.current?.focus();
	}, []);
	const url = readLink(addr);
	const filled = !!url && TOKEN_PATTERN.test(url);
	// a plain address is about one game (a manual, a map), one with a {word} fits them all
	const where: Where = picked ?? (game && !filled ? 'game' : 'every');
	useEffect(() => {
		let dead = false;
		setSeen('');
		if (filled) void previewTemplate(url!, at.real, at.name).then((u) => !dead && setSeen(u ?? ''));
		return () => void (dead = true);
	}, [addr]);
	const type = (v: string) => (setAddr(v), setMsg(''));
	const add = () => {
		if (!url) return setMsg('That is not a web address. Paste one like https://example.com/page.');
		const label = name.trim() || domain(url);
		if (getPresetCache().some((p) => p.name.toLowerCase() === label.toLowerCase() || presetLabel(p.name).toLowerCase() === label.toLowerCase())) return setMsg(`There is already a link called “${label}”. Give this one another name.`);
		const done = where === 'game' && game ? addPreset(label, url, false, game.appid) : backend.save_preset(label, url, where === 'every').then(() => undefined);
		void done.then(reload).then(() => {
			setName('');
			setAddr('');
			setPicked(null);
			setMsg(`Added “${label}” ${where === 'game' ? `to ${game!.name}` : where === 'every' ? 'to every game' : 'to the games you pick'}.`);
		});
	};
	const enter = (e: React.KeyboardEvent) => e.key === 'Enter' && add();
	return (
		<section className="gwl-grp">
			<h2>Add A Link</h2>
			<div className="gw-sf gwl-new">
				<div className="gwl-add">
					<input ref={input} className="gs-inp" aria-label="Address" placeholder="Paste a web address" value={addr} onChange={(e) => type(e.target.value)} onKeyDown={enter} />
					<input className="gs-inp" aria-label="Name" placeholder="Name" value={name} onChange={(e) => (setName(e.target.value), setMsg(''))} onKeyDown={enter} />
					<button type="button" className="gs-btn pri" onClick={add}>
						Add
					</button>
				</div>
				<Tokens input={input} value={addr} set={type} game={at} />
				<p className="gwl-see" role="status" title={msg || seen}>
					{msg || (seen ? `${at.name}: ${seen}` : filled ? 'Looking it up…' : 'Click a {word} to have it filled in for each game.')}
				</p>
				<Seg label="Show on" opts={[...(game ? [{ v: 'game', l: 'This game' }] : []), { v: 'every', l: 'Every Game' }, { v: 'pick', l: 'Games I Pick' }]} value={where} onChange={(v) => setPicked(v as Where)} />
			</div>
		</section>
	);
}

const domain = (u: string) => u.replace(/^https?:\/\/(www\.)?/, '').split('/')[0].split('?')[0];

/** The list the left side edits, shared with the picture half (settings window: one tab, two halves). */
let shared: Preset[] = [];
const subs = new Set<() => void>();
/** The link under the pointer (or the keyboard) in either half: both light it up. */
let hot = '';
const setHot = (name: string) => hot !== name && ((hot = name), subs.forEach((f) => f()));
const hotOn = (name: string) => ({ onMouseEnter: () => setHot(name), onMouseLeave: () => setHot('') });
function useHot(): string {
	const [, n] = useState(0);
	useEffect(() => {
		const f = () => n((x) => x + 1);
		subs.add(f);
		return () => void subs.delete(f);
	}, []);
	return hot;
}
const share = (l: Preset[]) => ((shared = l), subs.forEach((f) => f()));

export function MyLinksAside() {
	const [, n] = useState(0);
	useEffect(() => {
		const f = () => n((x) => x + 1);
		subs.add(f);
		return () => void subs.delete(f);
	}, []);
	const l = shared.length ? shared : getPresetCache();
	const E = l.filter((p) => p.enabled_by_default ?? false);
	const P = l.filter((p) => !(p.enabled_by_default ?? false));
	return (
		<div className="gw-sf gwv gwl-pv">
			<div className="gwl-box">
				<h3>{steamWord('Links')}</h3>
				<div className="gwl-btns">
					{E.map((p) => (
						<span key={p.name} data-link={p.name} className={hot === p.name ? 'hot' : ''} {...hotOn(p.name)}>{presetLabel(p.name)}</span>
					))}
					{E.length === 0 && <em>No links on every game.</em>}
				</div>
				<div className="gwl-more">
					<p>You can still add these from a game’s own menu:</p>
					<div className="gwl-chips">
						{P.map((p) => (
							<span key={p.name} data-link={p.name} className={hot === p.name ? 'hot' : ''} {...hotOn(p.name)}>{presetLabel(p.name)}</span>
						))}
						{P.length === 0 && <span>None left</span>}
					</div>
				</div>
			</div>
			<p className="gwl-cap">This is how the Links box lists them. Drag links between the two lists to see it change.</p>
		</div>
	);
}

export function MyLinks() {
	const [list, setList] = useState<Preset[]>(() => getPresetCache().slice());
	const [open, setOpen] = useState<Record<string, boolean>>({});
	const [drag, setDrag] = useState<string | null>(null);
	const [live, setLive] = useState('');
	const order = useRef<Preset[]>(list);
	order.current = list;
	useEffect(() => share(list), [list]);
	const rows = useRef(new Map<string, HTMLElement>());
	const zones = useRef(new Map<string, HTMLElement>());
	const grips = useRef(new Map<string, HTMLElement>());
	const off = useRef<(() => void) | null>(null);

	const every = (p: Preset) => p.enabled_by_default ?? false;
	const reload = () =>
		refreshPresetCache().then(() => {
			setList(getPresetCache().slice());
			refreshCurrentPage();
		});
	useEffect(() => {
		let dead = false;
		void refreshPresetCache().then(() => !dead && setList(getPresetCache().slice()));
		return () => {
			dead = true;
			off.current?.(); // a drag still going when the window closes
		};
	}, []);

	/** Writes the order and each link's "every game" flag that changed. */
	const save = async (next: Preset[], before: Preset[]) => {
		for (const p of next) {
			const was = before.find((b) => b.name === p.name);
			if (was && every(was) !== every(p)) await backend.save_preset(p.name, p.url_template, every(p));
		}
		await backend.reorder_presets(JSON.stringify(next.map((p) => p.name)));
		await reload();
	};

	const startDrag = (n: string) => (e: React.PointerEvent) => {
		if (e.button !== 0) return;
		e.preventDefault();
		const doc = (e.currentTarget as HTMLElement).ownerDocument;
		const before = order.current.map((p) => ({ ...p }));
		setDrag(n);
		const move = (ev: PointerEvent) => {
			const cur = order.current;
			const from = cur.findIndex((p) => p.name === n);
			let to = from;
			let flag = every(cur[from]);
			for (let i = 0; i < cur.length; i++) {
				const r = rows.current.get(cur[i].name)?.getBoundingClientRect();
				if (r && ev.clientY >= r.top && ev.clientY < r.bottom && cur[i].name !== n) {
					to = i;
					flag = every(cur[i]);
				}
			}
			for (const [k, z] of zones.current) {
				const r = z.getBoundingClientRect();
				if (r.height && ev.clientY >= r.top && ev.clientY < r.bottom && ev.clientX >= r.left && ev.clientX < r.right && !z.querySelector('[data-row]')) flag = k === 'every';
			}
			if (to === from && flag === every(cur[from])) return;
			const next = cur.slice();
			const [it] = next.splice(from, 1);
			next.splice(to, 0, { ...it, enabled_by_default: flag });
			order.current = next;
			setList(next);
		};
		const end = () => {
			doc.removeEventListener('pointermove', move);
			doc.removeEventListener('pointerup', end);
			doc.removeEventListener('pointercancel', end);
			off.current = null;
			setDrag(null);
			void save(order.current, before);
		};
		doc.addEventListener('pointermove', move);
		doc.addEventListener('pointerup', end);
		doc.addEventListener('pointercancel', end);
		off.current = end;
	};

	/** Arrow keys on the grip: up / down within a list, over the edge into the other list. */
	const keyMove = (p: Preset) => (e: React.KeyboardEvent) => {
		const up = e.key === 'ArrowUp';
		if (!up && e.key !== 'ArrowDown') return;
		e.preventDefault();
		const E = order.current.filter(every);
		const P = order.current.filter((x) => !every(x));
		const mine = every(p) ? E : P;
		const i = mine.findIndex((x) => x.name === p.name);
		let a = E.slice();
		let b = P.slice();
		if (every(p)) {
			if (up && i > 0) [a[i - 1], a[i]] = [a[i], a[i - 1]];
			else if (!up && i < a.length - 1) [a[i + 1], a[i]] = [a[i], a[i + 1]];
			else if (!up) (a = a.filter((x) => x.name !== p.name), (b = [{ ...p, enabled_by_default: false }, ...b]));
			else return;
		} else {
			if (up && i > 0) [b[i - 1], b[i]] = [b[i], b[i - 1]];
			else if (!up && i < b.length - 1) [b[i + 1], b[i]] = [b[i], b[i + 1]];
			else if (up) (b = b.filter((x) => x.name !== p.name), (a = [...a, { ...p, enabled_by_default: true }]));
			else return;
		}
		const before = order.current.map((x) => ({ ...x }));
		const next = [...a, ...b];
		setList(next);
		order.current = next;
		const where = a.some((x) => x.name === p.name) ? 'On Every Game' : 'On Games I Pick';
		setLive(`${presetLabel(p.name)}: ${where}, number ${(a.some((x) => x.name === p.name) ? a : b).findIndex((x) => x.name === p.name) + 1}`);
		void save(next, before).then(() => requestAnimationFrame(() => grips.current.get(p.name)?.focus()));
	};

	const E = list.filter(every);
	const P = list.filter((x) => !every(x));
	const edit = async (p: Preset, url: string) => {
		const t = readLink(url);
		if (!t || t === p.url_template) return;
		await backend.save_preset(p.name, t, every(p));
		await reload();
	};

	const group = (key: 'every' | 'pick', title: string, text: string, items: Preset[]) => (
		<section className="gwl-grp">
			<h2>{title}</h2>
			<p>{text}</p>
			<div className="gw-sf gwl-drop" ref={(el) => {
					if (el) zones.current.set(key, el);
					else zones.current.delete(key);
				}}>
				{items.map((p) => (
					<Row key={p.name} p={p} open={!!open[p.name]} dragging={drag === p.name} toggle={() => setOpen((o) => ({ ...o, [p.name]: !o[p.name] }))} grip={startDrag(p.name)} keys={keyMove(p)} reg={(el) => void (el ? rows.current.set(p.name, el) : rows.current.delete(p.name))} regGrip={(el) => void (el ? grips.current.set(p.name, el) : grips.current.delete(p.name))} edit={(u) => edit(p, u)} setEvery={(v) => void backend.save_preset(p.name, p.url_template, v).then(reload)} remove={() => void backend.delete_preset(p.name).then(reload)} />
				))}
				{items.length === 0 && <p className="gwl-empty">Drag a link here.</p>}
			</div>
		</section>
	);

	return (
		<div className="gwl">
			<div className="gwl-stack">
				<AddLink reload={reload} />
				{group('every', 'On Every Game', 'Shown in the Links box of every game page.', E)}
				{group('pick', 'On Games I Pick', 'Hidden until you switch it on in a game’s own menu.', P)}
				<span className="gwl-live" aria-live="polite">
					{live}
				</span>
			</div>
		</div>
	);
}

function Row({ p, open, dragging, toggle, grip, keys, reg, regGrip, edit, setEvery, remove }: { p: Preset; open: boolean; dragging: boolean; toggle: () => void; grip: (e: React.PointerEvent) => void; keys: (e: React.KeyboardEvent) => void; reg: (el: HTMLElement | null) => void; regGrip: (el: HTMLElement | null) => void; edit: (u: string) => void; setEvery: (v: boolean) => void; remove: () => void }) {
	const label = presetLabel(p.name);
	const [url, setUrl] = useState(p.url_template);
	const input = useRef<HTMLInputElement>(null);
	useEffect(() => setUrl(p.url_template), [p.url_template]);
	const on = p.enabled_by_default ?? false;
	const lit = useHot() === p.name;
	return (
		<div {...hotOn(p.name)} onFocus={() => setHot(p.name)} onBlur={() => setHot('')} className={`gwl-row ${lit ? 'hot' : ''} ${open ? 'open' : ''} ${dragging ? 'drag' : ''}`} data-row ref={reg}>
			<div className="gwl-top">
				<button type="button" className="gwl-grip" ref={regGrip} aria-label={`Move ${label}: drag, or press Up or Down`} title="Drag to re-order, or press Up / Down" onPointerDown={grip} onKeyDown={keys}>
					<svg viewBox="0 0 8 14" width="8" height="14" aria-hidden="true" fill="currentColor">
						<circle cx="2" cy="2" r="1.2" /><circle cx="6" cy="2" r="1.2" /><circle cx="2" cy="7" r="1.2" /><circle cx="6" cy="7" r="1.2" /><circle cx="2" cy="12" r="1.2" /><circle cx="6" cy="12" r="1.2" />
					</svg>
				</button>
				<button type="button" className="gwl-op" aria-expanded={open} onClick={toggle}>
					<span className="gwl-tile">{label[0]}</span>
					<b>{label}</b>
					<small>{domain(p.url_template)}</small>
					<svg className="gwl-chev" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
						<path d="M4 6l4 4 4-4" />
					</svg>
				</button>
			</div>
			<div className="gwl-more-w" aria-hidden={!open} inert={!open || undefined}>
				<div>
					<div className="gwl-led">
						<input ref={input} className="gs-inp" aria-label={`${label} address`} value={url} readOnly={!!p.default} onChange={(e) => setUrl(e.target.value)} onBlur={() => edit(url)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
						<Tokens input={input} value={url} set={setUrl} game={{ appid: SAMPLE_APPID, real: SAMPLE_APPID, name: SAMPLE_GAME }} disabled={!!p.default} />
						<div className="gwl-ctl">
							<Seg label="Show on" opts={[{ v: 'every', l: 'Every Game' }, { v: 'pick', l: 'Games I Pick' }]} value={on ? 'every' : 'pick'} onChange={(v) => setEvery(v === 'every')} />
							<span className="gwl-sp" />
							<button type="button" className="gs-btn gh" onClick={(e) => { const u = applyTemplate(p.url_template, SAMPLE_APPID, SAMPLE_GAME); if (u) openInBrowser(e, u); }}>
								Test
							</button>
							{!p.default && (
								<button type="button" className="gs-btn gh dn" onClick={remove}>
									Remove
								</button>
							)}
						</div>
					</div>
				</div>
			</div>
		</div>
	);
}
