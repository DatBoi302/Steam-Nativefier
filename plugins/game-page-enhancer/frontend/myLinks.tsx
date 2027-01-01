import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { breaks } from './diag/breaks';
import { useGlide } from './motion';
import { pickProgram } from './backupFolder';
import { openFile, openInBrowser } from './openLink';
import { refreshCurrentPage } from './pageWatcher';
import { PageAside } from './pictures';
import { LinkIcon } from './linkIcon';
import { addPreset, applyTemplate, fileName, getPresetCache, presetLabel, previewTemplate, programOf, readLink, refreshPresetCache, TOKEN_PATTERN, type Preset } from './presetStore';
import { CHEV, InfoDot, Seg, useUi } from './settingsKit';
import { Sym } from './symbols';
import { Collapse, URL_TOKENS } from './ui';

/**
 * Settings -> Game Page -> Links. "Add A Link" stays in reach at the top; under it the two lists ("On Every Game", "On Games I Pick") share one
 * scroll box. A line is dragged to its place (also into the other list) or moved with the arrow keys on its grip; the arrow left of the name opens its
 * address. The picture is the game page every page setting has. Data and saving are the preset store's; nothing here keeps its own copy of the
 * links beyond the order being dragged.
 */

const SAMPLE_GAME = 'Elden Ring';
const SAMPLE_APPID = 1245620;
type ForGame = { appid: number; real: number; name: string };
/** The game whose menu asked for "Add a link": the next time this tab opens, its address box is ready for that game. */
let asked: ForGame | null = null;
export const addLinkFor = (g: ForGame): void => void (asked = g);

const every = (p: Preset): boolean => p.enabled_by_default ?? false;
const domain = (u: string): string => (programOf(u) ? fileName(programOf(u)!) : site(u));
const site = (u: string): string => u.replace(/^https?:\/\/(www\.)?/, '').split('/')[0].split('?')[0];
/** A link's own name in `data-r` and `data-f`: pointing at the line frames the button in the picture. */
export const linkMark = (name: string): string => `lk${breaks.linkmark ? '-' : ':'}${encodeURIComponent(name)}`;

/** The list the left half edits, shared with the picture: it follows while a link is still being dragged. */
let shared: Preset[] | null = null;
const subs = new Set<() => void>();
const share = (l: Preset[] | null): void => ((shared = l), subs.forEach((f) => f()));
/** One picture for both tabs of Game Page: it stays where it is when the tab changes. */
export function GameAside({ tab }: { tab?: string }) {
	const [, n] = useState(0);
	useEffect(() => {
		const f = () => n((x) => x + 1);
		subs.add(f);
		return () => void subs.delete(f);
	}, []);
	return <PageAside links={tab === 'links' ? shared ?? getPresetCache() : undefined} />;
}

/** What an address can hold, written the way it comes out: the shape says what it is for. A click puts it where the cursor is. */
function Tokens({ input, value, set }: { input: React.RefObject<HTMLInputElement | null>; value: string; set: (v: string) => void }) {
	return (
		<div className="gwl-toks" role="group" aria-label="Filled in for each game">
			{URL_TOKENS.map(([t]) => (
				<button
					key={t}
					type="button"
					className="gs-btn sm"
					aria-label={`Insert ${t}`}
					onMouseDown={(e) => e.preventDefault()} // the cursor stays in the field: leaving it is what saves a line
					onClick={() => {
						const el = input.current;
						const a = el?.selectionStart ?? value.length;
						set(value.slice(0, a) + t + value.slice(el?.selectionEnd ?? a));
						setTimeout(() => (el?.focus(), el?.setSelectionRange(a + t.length, a + t.length)), 0);
					}}
				>
					{t === '{nexus}' ? 'Nexus' : t === '{appid}' ? 'App ID' : applyTemplate(t, SAMPLE_APPID, 'My Game')}
				</button>
			))}
		</div>
	);
}

type Note = { text: string; bad?: boolean; undo?: () => void } | null;
type Where = 'every' | 'pick' | 'game';

/** The only place to add a link. The line under it always stands there, so nothing moves while typing; it also answers what happens in the lists. */
function AddLink({ reload, note, say }: { reload: () => Promise<void>; note: Note; say: (n: Note) => void }) {
	const [game] = useState(() => asked);
	const at: ForGame = game ?? { appid: SAMPLE_APPID, real: SAMPLE_APPID, name: SAMPLE_GAME };
	const [name, setName] = useState('');
	const [addr, setAddr] = useState('');
	const [picked, setPicked] = useState<Where | null>(null);
	const [seen, setSeen] = useState('');
	const input = useRef<HTMLInputElement>(null);
	useEffect(() => {
		asked = null;
		if (game) input.current?.focus();
	}, []);
	const url = readLink(addr);
	const file = url && programOf(url);
	const filled = !!url && !file && TOKEN_PATTERN.test(url);
	// a plain address is about one game (a manual, a map, its mod manager), one with a {word} fits them all
	const where: Where = picked ?? (game && !filled ? 'game' : file ? 'pick' : 'every');
	useEffect(() => {
		let dead = false;
		setSeen('');
		if (filled) void previewTemplate(url!, at.real, at.name).then((u) => !dead && setSeen(u ?? ''));
		return () => void (dead = true);
	}, [addr]);
	const type = (v: string) => (setAddr(v), say(null));
	const add = () => {
		if (!url) return input.current?.focus(), say({ text: 'That is no web address, and no file.', bad: true });
		const label = name.trim() || domain(url).replace(/\.(exe|com|bat|cmd|lnk|ahk|jar)$/i, '');
		if (getPresetCache().some((p) => p.name.toLowerCase() === label.toLowerCase() || presetLabel(p.name).toLowerCase() === label.toLowerCase())) return say({ text: `“${label}” is taken. Give it another name.`, bad: true });
		const done = where === 'game' && game ? addPreset(label, url, false, game.appid) : backend.save_preset(label, url, where === 'every').then(() => undefined);
		void done.then(reload).then(() => {
			setName('');
			setAddr('');
			setPicked(null);
			say({ text: `Added “${label}”${where === 'game' ? ` to ${game!.name}` : ''}.` });
		});
	};
	const enter = (e: React.KeyboardEvent) => e.key === 'Enter' && add();
	const line = note?.text ?? (seen ? `${at.name}: ${seen}` : filled ? 'Looking it up…' : file ? `Opens ${fileName(file)}. Words after the path are passed on to it.` : 'Click one to add each game’s own name, spelled that way.');
	return (
		<section className="gw-grp gwl-fix">
			<h2>
				<span>Add A Link</span>
				<span className="gw-tl">
					<i className="gs-sp" />
					<Seg label="Show on" opts={[...(game ? [{ v: 'game', l: 'This Game' }] : []), { v: 'every', l: 'Every Game' }, { v: 'pick', l: 'Games I Pick' }]} value={where} onChange={(v) => setPicked(v as Where)} />
				</span>
			</h2>
			<div className="gw-sf gwl-new">
				<div className="gwl-add">
					<input ref={input} className="gs-inp" aria-label="Address" placeholder="Paste a web address, or pick a program" spellCheck={false} value={addr} onChange={(e) => type(e.target.value)} onKeyDown={enter} />
					<button type="button" className="gs-btn gwl-pick" aria-label="Pick a program or file" data-tip="Pick A Program" onClick={() => void pickProgram().then((p) => p && type(readLink(p) ?? p))}>
						<Sym name="folder" />
					</button>
					<input className="gs-inp" aria-label="Name" placeholder="Name" value={name} onChange={(e) => (setName(e.target.value), say(null))} onKeyDown={enter} />
					<button type="button" className="gs-btn pri" onClick={add}>
						Add
					</button>
				</div>
				<Tokens input={input} value={addr} set={type} />
				<p className={`gwl-see ${note?.bad ? 'bad' : ''}`} role="status">
					<span>{line}</span>
					{note?.undo && (
						<button type="button" className="gwl-undo" onClick={note.undo}>
							Undo
						</button>
					)}
				</p>
			</div>
		</section>
	);
}

const START = 5; // px the mouse travels before a press is a drag

export function MyLinks() {
	const ui = useUi();
	const [list, setList] = useState<Preset[]>(() => getPresetCache().slice());
	const [open, setOpen] = useState('');
	const [held, setHeld] = useState('');
	const [live, setLive] = useState('');
	const [note, say] = useState<Note>(null);
	const order = useRef<Preset[]>(list);
	const box = useRef<HTMLDivElement | null>(null);
	const pickTitle = useRef<HTMLHeadingElement | null>(null);
	const rows = useRef(new Map<string, HTMLElement>());
	const grips = useRef(new Map<string, HTMLElement>());
	const hand = useRef<{ name: string; y: number; dy: number; at?: Animation } | null>(null);
	const off = useRef<(() => void) | null>(null);
	const dragged = useRef(false); // the click that ends a drag opens nothing
	const mark = useGlide(box);

	const show = (next: Preset[]) => {
		mark();
		order.current = next;
		setList(next);
	};
	const reload = () =>
		refreshPresetCache().then(() => {
			show(getPresetCache().slice());
			refreshCurrentPage();
		});
	useEffect(() => share(list), [list]);
	useEffect(() => {
		let dead = false;
		void refreshPresetCache().then(() => !dead && !hand.current && show(getPresetCache().slice()));
		return () => {
			dead = true;
			off.current?.(); // a drag still going when the window closes
			share(null);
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
		ui.saved();
	};

	/** Hangs the held line under the mouse, wherever its place in the list is now. */
	const hang = () => {
		const h = hand.current;
		const e = h && rows.current.get(h.name);
		const b = box.current;
		if (!h || !e || !b) return;
		const y = Math.max(0, Math.min(b.scrollHeight - e.offsetHeight, h.y - h.dy - b.getBoundingClientRect().top + b.scrollTop));
		const next = e.animate([{ translate: `0 ${y - e.offsetTop}px` }, { translate: `0 ${y - e.offsetTop}px` }], { duration: 1, fill: 'forwards' });
		h.at?.cancel();
		h.at = next;
	};
	useLayoutEffect(hang);

	/** Puts the held line where its middle is: which list, and before which line. */
	const place = () => {
		const h = hand.current;
		const b = box.current;
		const e = h && rows.current.get(h.name);
		if (!h || !b || !e || breaks.linkdrag) return;
		const mid = h.y - h.dy - b.getBoundingClientRect().top + b.scrollTop + e.offsetHeight / 2;
		const cur = order.current;
		const it = cur.find((p) => p.name === h.name)!;
		const t = pickTitle.current!;
		const flag = mid < t.offsetTop + t.offsetHeight / 2;
		const above = (p: Preset) => ((r) => !!r && r.offsetTop + r.offsetHeight / 2 < mid)(rows.current.get(p.name));
		const others = cur.filter((p) => p !== it);
		const mine = others.filter((p) => every(p) === flag);
		mine.splice(mine.filter(above).length, 0, every(it) === flag ? it : { ...it, enabled_by_default: flag });
		const rest = others.filter((p) => every(p) !== flag);
		const next = flag ? [...mine, ...rest] : [...rest, ...mine];
		if (next.some((p, i) => p.name !== cur[i].name || every(p) !== every(cur[i]))) show(next);
	};

	const down = (name: string) => (e: React.PointerEvent<HTMLElement>) => {
		dragged.current = false;
		if (e.button !== 0 || (e.target as HTMLElement).closest('.gwl-ib, input')) return;
		const doc = e.currentTarget.ownerDocument; // listen on the document: another order moves the line's DOM node
		const top = rows.current.get(name)!.getBoundingClientRect().top;
		const y0 = e.clientY;
		const id = e.pointerId;
		const before = order.current.map((p) => ({ ...p }));
		let roll = 0;
		const near = () => {
			const b = box.current;
			const h = hand.current;
			if (!b || !h) return;
			const r = b.getBoundingClientRect();
			const by = h.y < r.top + 30 ? h.y - r.top - 30 : h.y > r.bottom - 30 ? h.y - r.bottom + 30 : 0;
			if (by) ((b.scrollTop += Math.max(-12, Math.min(12, by / 3))), place(), hang());
			roll = doc.defaultView!.requestAnimationFrame(near);
		};
		const move = (ev: PointerEvent) => {
			if (ev.pointerId !== id) return;
			if (!hand.current) {
				if (Math.abs(ev.clientY - y0) < START) return;
				dragged.current = true;
				hand.current = { name, y: ev.clientY, dy: y0 - top };
				setOpen('');
				setHeld(name);
				near();
			}
			hand.current.y = ev.clientY;
			place();
			hang();
		};
		const end = (ev?: PointerEvent) => {
			if (ev && ev.pointerId !== id) return;
			doc.removeEventListener('pointermove', move);
			doc.removeEventListener('pointerup', end);
			doc.removeEventListener('pointercancel', end);
			doc.defaultView?.cancelAnimationFrame(roll);
			off.current = null;
			const h = hand.current;
			hand.current = null;
			if (!h) return;
			// from the hand into its place
			const el = rows.current.get(name);
			const was = el && getComputedStyle(el).translate;
			h.at?.cancel();
			if (el && was && was !== 'none') el.animate([{ translate: was }, { translate: '0 0' }], { duration: 200, easing: 'cubic-bezier(.2, 0, 0, 1)' });
			setHeld('');
			if (order.current.some((p, i) => p.name !== before[i].name || every(p) !== every(before[i]))) void save(order.current, before);
		};
		doc.addEventListener('pointermove', move);
		doc.addEventListener('pointerup', end);
		doc.addEventListener('pointercancel', end);
		off.current = () => end();
	};

	/** Arrow keys on the grip: up and down within a list, over the edge into the other list. */
	const keys = (p: Preset) => (e: React.KeyboardEvent) => {
		const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
		if (!d) return;
		e.preventDefault();
		const before = order.current.map((x) => ({ ...x }));
		const lists = [before.filter(every), before.filter((x) => !every(x))];
		const at = every(p) ? 0 : 1;
		const i = lists[at].findIndex((x) => x.name === p.name);
		const to = i + d;
		if (to >= 0 && to < lists[at].length) lists[at].splice(to, 0, ...lists[at].splice(i, 1));
		else if (at + d === 0 || at + d === 1) lists[at + d].splice(d > 0 ? 0 : lists[at + d].length, 0, { ...lists[at].splice(i, 1)[0], enabled_by_default: at + d === 0 });
		else return;
		const next = lists.flat();
		show(next);
		const now = next.find((x) => x.name === p.name)!;
		setLive(`${presetLabel(p.name)}: ${every(now) ? 'On Every Game' : 'On Games I Pick'}, number ${lists[every(now) ? 0 : 1].indexOf(now) + 1}`);
		const focus = () => (grips.current.get(p.name)?.focus({ preventScroll: true }), rows.current.get(p.name)?.scrollIntoView({ block: 'nearest' }));
		requestAnimationFrame(focus);
		void save(next, before).then(() => requestAnimationFrame(focus));
	};

	/** True: saved, or nothing to save. */
	const edit = async (p: Preset, url: string): Promise<boolean> => {
		const t = readLink(url);
		if (!t) return say({ text: 'That is no web address, and no file. The old one is back.', bad: true }), false;
		if (t === p.url_template) return true;
		await backend.save_preset(p.name, t, every(p));
		await reload();
		ui.saved();
		return true;
	};
	const remove = async (p: Preset) => {
		const names = order.current.map((x) => x.name);
		await backend.delete_preset(p.name);
		await reload();
		say({
			text: `Removed “${presetLabel(p.name)}”.`,
			undo: () =>
				void backend
					.save_preset(p.name, p.url_template, every(p))
					.then(() => backend.reorder_presets(JSON.stringify(names)))
					.then(reload)
					.then(() => say({ text: `“${presetLabel(p.name)}” is back.` })),
		});
	};

	const group = (title: string, items: Preset[], tip?: string) => (
		<section className="gw-grp">
			<h2 data-s={title} ref={tip ? pickTitle : undefined}>
				<span>{title}</span>
				<InfoDot tip={tip} />
			</h2>
			<div className="gw-sf">
				{items.map((p) => (
					<Line
						key={p.name}
						p={p}
						open={open === p.name}
						held={held === p.name}
						toggle={() => !dragged.current && setOpen((o) => (o === p.name ? '' : p.name))}
						down={down(p.name)}
						keys={keys(p)}
						reg={(el) => void (el ? rows.current.set(p.name, el) : rows.current.delete(p.name))}
						regGrip={(el) => void (el ? grips.current.set(p.name, el) : grips.current.delete(p.name))}
						edit={(u) => edit(p, u)}
						setEvery={(v) => void backend.save_preset(p.name, p.url_template, v).then(reload).then(() => ui.saved())}
						remove={() => void remove(p)}
					/>
				))}
				{!items.length && <p className="gwl-empty">Drag A Link Here</p>}
			</div>
		</section>
	);

	return (
		<div className={`gwl ${held ? 'gwl-hold' : ''}`}>
			<AddLink reload={reload} note={note} say={say} />
			<div className={`gwl-lists ${breaks.ownbar ? 'gwl-ownbar' : ''}`} ref={box}>
				{group('On Every Game', list.filter(every))}
				{group('On Games I Pick', list.filter((p) => !every(p)), 'Switch them on in a game’s own menu.')}
			</div>
			<span className="gwl-live" aria-live="polite">
				{live}
			</span>
		</div>
	);
}

type LineProps = { p: Preset; open: boolean; held: boolean; toggle: () => void; down: (e: React.PointerEvent<HTMLElement>) => void; keys: (e: React.KeyboardEvent) => void; reg: (el: HTMLElement | null) => void; regGrip: (el: HTMLElement | null) => void; edit: (u: string) => Promise<boolean>; setEvery: (v: boolean) => void; remove: () => void };
function Line({ p, open, held, toggle, down, keys, reg, regGrip, edit, setEvery, remove }: LineProps) {
	const label = presetLabel(p.name);
	const own = !p.default;
	const [url, setUrl] = useState(p.url_template);
	const input = useRef<HTMLInputElement>(null);
	const root = useRef<HTMLDivElement | null>(null);
	useEffect(() => setUrl(p.url_template), [p.url_template]);
	useEffect(() => {
		if (!open) return undefined;
		const t = setTimeout(() => root.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 320);
		return () => clearTimeout(t);
	}, [open]);
	return (
		<div className={`gw-line gwl-row ${open ? 'open' : ''}`} data-r={linkMark(p.name)} data-s={p.name} data-held={held || undefined} ref={(el) => ((root.current = el), reg(el))}>
			<div className="gw-lh has" onPointerDown={down} onClick={(e) => !(e.target as HTMLElement).closest('button') && toggle()}>
				<button type="button" className="gw-arr" aria-expanded={open} aria-label={`Address of ${label}`} onClick={toggle}>
					{CHEV}
				</button>
				<div className="gs-row">
					<div className="gs-lab">
						<b className="t">
							<LinkIcon link={p} />
							{label}
						</b>
						<small>{domain(p.url_template)}</small>
					</div>
					<div className="gs-ctl">
						{own && (
							<button type="button" className="gwl-ib dn" aria-label={`Remove ${label}`} data-tip="Remove" onClick={remove}>
								<Sym name="trash" />
							</button>
						)}
						<button type="button" className="gwl-ib" aria-label={programOf(p.url_template) ? `Open ${label}` : `Open ${label} for ${SAMPLE_GAME}`} data-tip="Try It" onClick={(e) => programOf(p.url_template) ? void openFile(p) : ((u) => u && openInBrowser(e, u))(applyTemplate(p.url_template, SAMPLE_APPID, SAMPLE_GAME))}>
							<Sym name="external" />
						</button>
						<button type="button" className="gwl-grip" ref={regGrip} aria-label={`Move ${label}: drag, or press Up or Down`} onKeyDown={keys}>
							<svg viewBox="0 0 8 14" width="8" height="14" aria-hidden="true" fill="currentColor">
								{[2, 7, 12].flatMap((y) => [2, 6].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.2" />))}
							</svg>
						</button>
					</div>
				</div>
			</div>
			<Collapse open={open}>
				<div className="gw-kids">
					<div className="gs-row">
						<div className="gs-lab">
							<b className="t">Show on</b>
						</div>
						<div className="gs-ctl">
							<Seg label="Show on" opts={[{ v: 'every', l: 'Every Game' }, { v: 'pick', l: 'Games I Pick' }]} value={every(p) ? 'every' : 'pick'} onChange={(v) => setEvery(v === 'every')} />
						</div>
					</div>
					<div className="gs-row gwl-ad">
						<div className="gs-lab">
							<b className="t">Address</b>
						</div>
						<div className="gs-ctl">
							{own ? (
								<input ref={input} className="gs-inp" aria-label={`${label} address`} spellCheck={false} value={url} onChange={(e) => setUrl(e.target.value)} onBlur={() => void edit(url).then((ok) => ok || setUrl(p.url_template))} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
							) : (
								<span className="gwl-url">{p.url_template}</span>
							)}
						</div>
					</div>
					{own && !programOf(p.url_template) && <Tokens input={input} value={url} set={setUrl} />}
				</div>
			</Collapse>
		</div>
	);
}
