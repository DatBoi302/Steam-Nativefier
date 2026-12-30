import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { breaks } from './diag/breaks';
import { useSlider } from './motion';
import { resetRow, rowChanged, type Act, type Bind, type Card, type Confirm, type Kind, type Opt, type Row, type ScopeSel } from './settingsModel';
import { Fold, usePresence } from './ui';
import { SYMBOLS, type SymbolName } from './symbols';
import { smallLogo } from './storeGlyphs';

/**
 * The controls of the settings window. They draw the SAME markup the approved mock-up (Docs/mockups/settings-v1/v3.html) draws, so the generated
 * stylesheet (settingsWindowCss.ts) applies as is. Nothing here knows a pref: a control gets a value and a callback.
 */

// ---- shared context: confirm dialog, "Saved" flash, the Steam / Non-Steam / All choices ---------------------------------------------

export interface Ui {
	/** Asks first. Resolves true on OK. */
	ask: (c: Confirm) => Promise<boolean>;
	/** Shows the small "Saved" note (or this message instead). */
	/** The note at the bottom. `answer`: it answers a button, so it stays long enough to read; 'bad' = it did not work. */
	saved: (msg?: string, answer?: 'ok' | 'bad') => void;
	/** The Steam / Non-Steam / All choice of a card or a row (kept only while the window is open). */
	scope: (id: string, dflt?: ScopeSel) => ScopeSel;
	setScope: (id: string, s: ScopeSel) => void;
	/** The element the tooltip and dropdowns live in (beside the window, so the window's own transform cannot clip them). */
	layer: HTMLElement | null;
}
export const UiCtx = createContext<Ui>(null as unknown as Ui);
export const useUi = () => useContext(UiCtx);

/** Jumps to a page and (optionally) lights up a row or a card by its id / title. `flash` is the target currently lit. */
export interface NavApi {
	go: (area: string, target?: string) => void;
	/** Opens the emulator profile page, or the games that differ from it / need a fix. */
	profile: (tab: 'profile' | 'diff' | 'check') => void;
	flash: string | null;
}
export const NavCtx = createContext<NavApi>({ go: () => {}, profile: () => {}, flash: null });
export const useNav = () => useContext(NavCtx);

// ---- icons ---------------------------------------------------------------------------------------------------------------------------

export const CHEV = (
	<svg className="gs-chev" viewBox="0 0 24 24">
		<path d={SYMBOLS.fold} />
	</svg>
);

export function Svg({ d, className }: { d: string; className?: string }) {
	return <svg className={className} viewBox="0 0 24 24" dangerouslySetInnerHTML={{ __html: d }} />;
}

// ---- info dot, reset arrow --------------------------------------------------------------------------------------------------------

export function InfoDot({ tip }: { tip?: string }) {
	if (!tip) return null;
	return (
		<button className="gs-info" type="button" data-tip={tip} aria-label="More info">
			i
		</button>
	);
}

/** Always in the row, unseen while the setting is at its default: nothing moves when it shows up. */
export function ResetBtn({ on, onClick }: { on: boolean; onClick: () => void }) {
	return (
		<button className={on ? 'gs-rst' : 'gs-rst off'} disabled={!on} type="button" aria-label="Back to default" data-tip="Back to default" onClick={onClick}>
			<svg viewBox="0 0 24 24">
				<path d="M4 12a8 8 0 1 0 2.3-5.7L4 8.6" />
				<path d="M4 4v4.6h4.6" />
			</svg>
		</button>
	);
}

// ---- buttons ------------------------------------------------------------------------------------------------------------------------

/** What a button's work has to say: a text, or { ok, message } like every "Test" button. null = nothing. Pure. */
export function answerOf(res: unknown): { text: string; how: 'ok' | 'bad' } | null {
	if (typeof res === 'string') return res ? { text: res, how: 'ok' } : null;
	const r = res as { ok?: unknown; message?: unknown } | null | undefined;
	return !breaks.answers && r && typeof r.ok === 'boolean' && typeof r.message === 'string' && r.message ? { text: r.message, how: r.ok ? 'ok' : 'bad' } : null;
}

/** A button that is a symbol everyone knows; its name is the tooltip. */
export function IcBtn({ icon, label, onClick, disabled, on, cls = 'sm' }: { icon: SymbolName; label: string; onClick: () => void; disabled?: boolean; on?: boolean; cls?: string }) {
	return (
		<button type="button" className={`gs-btn gs-ic ${cls} ${icon === 'play' ? 'gs-solid' : ''}`} aria-label={label} aria-pressed={on} data-tip={label} disabled={disabled} onClick={onClick}>
			<svg viewBox="0 0 24 24" aria-hidden="true">
				<path d={SYMBOLS[icon]} />
			</svg>
		</button>
	);
}

export function ActBtn({ a, cls = 'sm' }: { a: Act; cls?: string }) {
	const ui = useUi();
	const [busy, setBusy] = useState(false);
	const [how, setHow] = useState(''); // the button keeps the answer (a mark, its colour, the words in its tooltip) until it is pressed again
	const [words, setWords] = useState('');
	const turn = useRef(0);
	const click = async (e: React.MouseEvent<HTMLButtonElement>) => {
		if (a.off || busy) return;
		const win = e.currentTarget.ownerDocument.defaultView;
		if (a.confirm && !(await ui.ask(a.confirm))) return;
		const mine = ++turn.current;
		// Steam's folder window does not always say that it was closed. Being back in this window says it too; a late answer still counts
		const back = () => mine === turn.current && setBusy(false);
		const signs = a.asks && !breaks.pickspin ? ['focus', 'pointerdown'] : [];
		try {
			setBusy(true);
			signs.forEach((s) => win?.addEventListener(s, back));
			setHow('');
			const res = await a.run?.();
			const said = answerOf(res);
			if (said) ui.saved(said.text, said.how);
			if (said && typeof res === 'object') (setHow(said.how), setWords(said.text));
		} finally {
			signs.forEach((s) => win?.removeEventListener(s, back));
			back();
		}
	};
	return (
		<button type="button" className={`gs-btn ${cls} ${a.primary ? 'pri' : ''} ${a.ghost ? 'gh' : ''} ${a.danger ? 'dn' : ''} ${a.icon ? 'gs-ic' : ''} ${a.icon === 'play' ? 'gs-solid' : ''} ${how && `said-${how}`}`} disabled={!!a.off} data-tip={a.off || (how && words) || (a.icon && a.label) || undefined} aria-label={a.icon && a.label} aria-busy={busy || undefined} onClick={click}>
			{a.icon ? (
				<svg viewBox="0 0 24 24" aria-hidden="true">
					<path d={SYMBOLS[a.icon]} />
				</svg>
			) : (
				a.label
			)}
		</button>
	);
}

// ---- switch -----------------------------------------------------------------------------------------------------------------------

export function Sw({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
	return <button type="button" className="gs-sw" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />;
}

// ---- segmented control with the jelly pill ----------------------------------------------------------------------------------------

/** `view`: the choice only says what is on screen (which games are listed, which page the picture shows). It is not a setting, so it stays grey. */
export function Seg({ opts, value, onChange, label, cls = '', scopeAttr, view }: { opts: Opt[]; value: string | number; onChange: (v: string | number) => void; label: string; cls?: string; scopeAttr?: boolean; view?: boolean }) {
	const { box, bar } = useSlider(undefined, false, true);
	const key = (e: React.KeyboardEvent) => {
		if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
		const i = opts.findIndex((o) => o.v === value);
		const n = opts[Math.max(0, Math.min(opts.length - 1, i + (e.key === 'ArrowRight' ? 1 : -1)))];
		if (n && n.v !== value) onChange(n.v);
		e.preventDefault();
	};
	// what is set has the theme's colour, like a switch. Off, "leave it as it is" and a mere view are grey
	const now = opts.find((o) => o.v === value);
	const lit = !view && !!now && now.l !== 'Off' && now.v !== 'keep' && !breaks.segcolour;
	return (
		<span ref={box} className={`gs-seg ${cls} ${lit ? 'lit' : ''}`} role="radiogroup" aria-label={label} data-scope={scopeAttr ? '1' : undefined} data-view={view || undefined} onKeyDown={key}>
			<i ref={bar} className="gs-pill" />
			{opts.map((o, i) => (
				<button key={String(o.v)} type="button" role="radio" aria-checked={o.v === value} className={o.v === value ? 'on' : ''} tabIndex={o.v === value || (!i && !opts.some((x) => x.v === value)) ? 0 : -1} data-tip={o.tip} aria-label={o.tip} onClick={() => onChange(o.v)}>
					{o.sym ? (
						<svg viewBox="0 0 24 24" aria-hidden="true">
							<path d={SYMBOLS[o.sym]} />
						</svg>
					) : (
						o.l
					)}
					{o.n !== undefined && <em className="gs-n">{o.n}</em>}
				</button>
			))}
		</span>
	);
}

/** A choice drawn as small pictures (how many columns, which side): same keys and roles as the segmented control. */
export function Pick({ opts, value, onChange, label, kind }: { opts: Opt[]; value: string | number; onChange: (v: string | number) => void; label: string; kind: 'cols' | 'side' }) {
	const key = (e: React.KeyboardEvent) => {
		if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
		const i = opts.findIndex((o) => o.v === value);
		const n = opts[Math.max(0, Math.min(opts.length - 1, i + (e.key === 'ArrowRight' ? 1 : -1)))];
		if (n && n.v !== value) onChange(n.v);
		e.preventDefault();
	};
	return (
		<span className={`gs-pk ${kind}`} role="radiogroup" aria-label={label} onKeyDown={key}>
			{opts.map((o) => (
				<button key={String(o.v)} type="button" role="radio" aria-checked={o.v === value} tabIndex={o.v === value ? 0 : -1} className={o.v === value ? 'on' : ''} aria-label={o.l} data-tip={kind === 'side' ? o.l : undefined} onClick={() => onChange(o.v)}>
					<span className={`gs-th ${kind === 'cols' ? 'c' + o.v : o.v}`} aria-hidden="true">
						{kind === 'cols' ? Array.from({ length: +o.v * 2 }, (_, i) => <i key={i} className="a" />) : [<i key="l" className={o.v === 'left' ? 'a' : ''}>{o.v === 'left' && o.l[0]}</i>, <i key="r" className={o.v === 'right' ? 'a' : ''}>{o.v === 'right' && o.l[0]}</i>]}
					</span>
					{kind === 'cols' && o.l}
				</button>
			))}
		</span>
	);
}

const SCOPE3: Opt[] = [
	{ v: 'steam', l: 'Steam' },
	{ v: 'ns', l: 'Non-Steam' },
	{ v: 'all', l: 'All' },
];
const SCOPE2: Opt[] = SCOPE3.slice(0, 2);

/** The one Steam / Non-Steam / All control (a row, a card header, beside a value). */
export function ScopeCtl({ value, onChange, two, view }: { value: ScopeSel; onChange: (s: ScopeSel) => void; two?: boolean; view?: boolean }) {
	return <Seg opts={two ? SCOPE2 : SCOPE3} value={value} onChange={(v) => onChange(v as ScopeSel)} label="Applies to" cls="gs-scope sm" scopeAttr view={view} />;
}

// ---- dropdown ---------------------------------------------------------------------------------------------------------------------------

export function Sel({ opts, value, onChange, label }: { opts: Opt[]; value: string | number; onChange: (v: string | number) => void; label: string }) {
	const ui = useUi();
	const btn = useRef<HTMLButtonElement>(null);
	const [open, setOpen] = useState(false);
	const { mounted, leaving } = usePresence(open, 130);
	const cur = opts.find((o) => o.v === value);
	return (
		<>
			<button ref={btn} type="button" className="gs-sel" aria-haspopup="listbox" aria-expanded={open} aria-label={label} onClick={() => setOpen((o) => !o)}>
				<span>{cur?.l ?? String(value)}</span>
				{CHEV}
			</button>
			{mounted && ui.layer && (
				<Menu
					leaving={leaving}
					anchor={btn.current!}
					layer={ui.layer}
					opts={opts}
					value={value}
					onPick={(v) => {
						setOpen(false);
						onChange(v);
						btn.current?.focus();
					}}
					onClose={() => {
						setOpen(false);
						btn.current?.focus();
					}}
				/>
			)}
		</>
	);
}

function Menu({ leaving, anchor, layer, opts, value, onPick, onClose }: { leaving?: boolean; anchor: HTMLElement; layer: HTMLElement; opts: Opt[]; value: string | number; onPick: (v: string | number) => void; onClose: () => void }) {
	const el = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		const m = el.current;
		if (!m) return;
		const q = anchor.getBoundingClientRect();
		const w = layer.ownerDocument.defaultView!;
		m.style.minWidth = q.width + 'px';
		// a long list (the languages) is capped to the room on the roomier side and scrolls, instead of running off the window
			const room = { below: w.innerHeight - q.bottom - 16, above: q.top - 16 };
			const up = m.scrollHeight > room.below && room.above > room.below;
			m.style.maxHeight = Math.max(160, up ? room.above : room.below) + 'px';
			m.style.overflowY = 'auto';
			const h = m.offsetHeight;
		m.classList.toggle('up', up); // it unfolds from the side the button is on
		m.style.left = Math.min(q.left, w.innerWidth - m.offsetWidth - 10) + 'px';
		m.style.top = (up ? q.top - h - 6 : q.bottom + 6) + 'px';
		m.querySelector<HTMLElement>('button.on, button')?.focus();
	}, [anchor, layer]);
	useEffect(() => {
		if (leaving) return undefined;
		const d = layer.ownerDocument;
		const down = (e: PointerEvent) => {
			const t = e.target as Node;
			if (!el.current?.contains(t) && !anchor.contains(t)) onClose();
		};
		d.addEventListener('pointerdown', down, true);
		return () => d.removeEventListener('pointerdown', down, true);
	}, [anchor, layer, onClose, leaving]);
	const key = (e: React.KeyboardEvent) => {
		const bs = [...(el.current?.querySelectorAll<HTMLElement>('button') ?? [])];
		const i = bs.indexOf(layer.ownerDocument.activeElement as HTMLElement);
		if (e.key === 'ArrowDown') bs[Math.min(i + 1, bs.length - 1)]?.focus();
		else if (e.key === 'ArrowUp') bs[Math.max(i - 1, 0)]?.focus();
		else if (e.key === 'Escape') onClose();
		else return;
		e.preventDefault();
		e.stopPropagation();
	};
	return createPortal(
		<div ref={el} className={`gs-menu ${leaving ? 'leaving' : ''}`} role="listbox" onKeyDown={key}>
			{opts.map((o) => (
				<button key={String(o.v)} type="button" role="option" aria-selected={o.v === value} className={o.v === value ? 'on' : ''} onClick={() => !leaving && onPick(o.v)}>
					{o.l}
				</button>
			))}
		</div>,
		layer,
	);
}

// ---- slider, text -----------------------------------------------------------------------------------------------------------------------

export function Rng({ value, min, max, step, fmt, onChange, label }: { value: number; min: number; max: number; step?: number; fmt?: (v: number) => string; onChange: (v: number) => void; label: string }) {
	const [live, setLive] = useState(value);
	const drag = useRef(false);
	useEffect(() => {
		if (!drag.current) setLive(value);
	}, [value]);
	return (
		<span className="gs-rngw">
			<input
				type="range"
				className="gs-rng"
				min={min}
				max={max}
				step={step ?? 1}
				value={live}
				aria-label={label}
				style={{ ['--p' as string]: ((live - min) / (max - min)) * 100 + '%' }}
				onChange={(e) => {
					drag.current = true;
					setLive(+e.target.value);
					onChange(+e.target.value);
				}}
				onPointerUp={() => (drag.current = false)}
				onBlur={() => (drag.current = false)}
			/>
			<b className="gs-rv">{(fmt ?? String)(live)}</b>
		</span>
	);
}

/** A text box that writes when you leave it or press Enter (a key typed half-way is never saved). */
export function Inp({ value, onCommit, onType, onEnter, ph, pw, wide, label, mono }: { value: string; onCommit: (v: string) => void; onType?: (v: string) => void; onEnter?: () => void; ph?: string; pw?: boolean; wide?: boolean; label: string; mono?: boolean }) {
	const [v, setV] = useState(value);
	const [show, setShow] = useState(false);
	useEffect(() => setV(value), [value]);
	const commit = () => v !== value && onCommit(v);
	const box = (
			<input
				className={`gs-inp ${wide ? 'wide' : ''} ${mono ? 'mono' : ''}`}
				type={pw && !show ? 'password' : 'text'}
				value={v}
				placeholder={ph}
				spellCheck={false}
				aria-label={label}
				onChange={(e) => (setV(e.target.value), onType?.(e.target.value))}
				onBlur={commit}
				onKeyDown={(e) => e.key === 'Enter' && (commit(), onEnter?.(), (e.target as HTMLElement).blur())}
			/>
	);
	if (!pw) return box;
	return (
		<div className="gs-combo gs-key">
			{box}
			<button type="button" className="gs-cbtn" aria-label={show ? 'Hide' : 'Show'} data-tip={show ? 'Hide' : 'Show'} onClick={() => setShow((s) => !s)}>
				<svg viewBox="0 0 24 24">
					<path d={SYMBOLS[show ? 'eyeoff' : 'eye']} />
				</svg>
			</button>
		</div>
	);
}

/**
 * A text box with its helpers inside it, so every row's box has the same width and nothing shifts: a ▾ menu of ready-made values (the box
 * still takes anything), a Browse button and a clear ✕ that shows once there is a value.
 */
export function Combo({ value, onCommit, ph, label, mono, sugg, browse }: { value: string; onCommit: (v: string) => void; ph?: string; label: string; mono?: boolean; sugg?: Opt[]; browse?: () => void | Promise<void> }) {
	const ui = useUi();
	const [v, setV] = useState(value);
	const [open, setOpen] = useState(false);
	const { mounted, leaving } = usePresence(open, 130);
	const box = useRef<HTMLDivElement>(null);
	useEffect(() => setV(value), [value]);
	const commit = () => v !== value && onCommit(v);
	return (
		<div ref={box} className={`gs-combo ${mono ? 'mono' : ''}`}>
			<input
				className="gs-inp"
				type="text"
				value={v}
				placeholder={ph}
				spellCheck={false}
				aria-label={label}
				onChange={(e) => setV(e.target.value)}
				onBlur={commit}
				onKeyDown={(e) => e.key === 'Enter' && (commit(), (e.target as HTMLElement).blur())}
			/>
			{value && (
				<button type="button" className="gs-cbtn" aria-label="Clear" data-tip="Clear" onClick={() => onCommit('')}>
					<svg viewBox="0 0 24 24">
						<path d={SYMBOLS.x} />
					</svg>
				</button>
			)}
			{browse && (
				<button type="button" className="gs-cbtn" aria-label="Browse" data-tip="Browse…" onClick={() => void browse()}>
					<svg viewBox="0 0 24 24">
						<path d={SYMBOLS.folder} />
					</svg>
				</button>
			)}
			{sugg?.length ? (
				<button type="button" className="gs-cbtn" aria-haspopup="listbox" aria-expanded={open} aria-label="Ready-made values" data-tip="Ready-made values" onClick={() => setOpen((o) => !o)}>
					{CHEV}
				</button>
			) : null}
			{mounted && ui.layer && box.current && (
				<Menu
					leaving={leaving}
					anchor={box.current}
					layer={ui.layer}
					opts={sugg ?? []}
					value={value}
					onPick={(x) => {
						setOpen(false);
						onCommit(String(x));
					}}
					onClose={() => setOpen(false)}
				/>
			)}
		</div>
	);
}

// ---- one row ------------------------------------------------------------------------------------------------------------------------

/** The value a per-kind control shows and the kinds a write goes to, for the current Steam / Non-Steam / All choice. */
function useKinds(b: Bind<any> | undefined, scopeId: string | null, dflt: ScopeSel = 'all') {
	const ui = useUi();
	const sel: ScopeSel = b?.perKind && scopeId ? ui.scope(scopeId, dflt) : 'all';
	const shown: Kind = sel === 'ns' ? 'ns' : 'steam';
	const write = (v: any) => {
		if (!b) return;
		if (!b.perKind) return b.set(v, 'steam');
		if (sel === 'all' || sel === 'steam') b.set(v, 'steam');
		if (sel === 'all' || sel === 'ns') b.set(v, 'ns');
	};
	const differ = !!b?.perKind && sel === 'all' && JSON.stringify(b.get('steam')) !== JSON.stringify(b.get('ns'));
	return { sel, shown, write, differ };
}

/** `also`: settings drawn beside this one (chips): its reset arrow puts them back too. */
/** A tick on Steam's own button = on, an outline = off. `children`: what stands at the right (a grip). */
export function Chip({ id, label, on, off, flash, onClick, children, ...more }: { id: string; label: string; on: boolean; off?: boolean; flash?: boolean; onClick: () => void; children?: ReactNode } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'id' | 'children'>) {
	return (
		<button type="button" {...more} className={`gw-chip ${on ? 'on' : ''} ${flash ? 'gs-flash' : ''} ${more.className ?? ''}`} data-r={id} aria-pressed={on} disabled={off} onClick={onClick}>
			<em>
				<svg viewBox="0 0 24 24" aria-hidden="true">
					<path d={SYMBOLS.check} />
				</svg>
			</em>
			<span>{label}</span>
			{children}
		</button>
	);
}

export function SettingRow({ r, card, flash, also }: { r: Row; card: Card; flash?: boolean; also?: Row[] }) {
	const ui = useUi();
	const nav = useNav();
	const isPerKind = 'bind' in r && !!(r.bind as Bind<any>).perKind;
	const ownScope = isPerKind && !card.scope; // a per-kind row outside a scoped card carries its own control
	const scopeId = isPerKind ? (card.scope ? card.id : 'r:' + r.id) : null;
	const { sel, shown, write, differ } = useKinds('bind' in r ? (r.bind as Bind<any>) : undefined, scopeId, card.scopeDef);
	const changed = rowChanged(r) || !!also?.some(rowChanged);
	const off = r.enabled ? !r.enabled() : false;
	const val = 'bind' in r ? (r.bind as Bind<any>).get(shown) : undefined;
	const sub = typeof r.sub === 'function' ? r.sub() : r.sub;
	const [open, setOpen] = useState(false);
	const act = () => ui.saved();
	const put = (v: any) => {
		write(v);
		act();
	};
	let control: ReactNode = null;
	switch (r.t) {
		case 'sw':
			control = (
				<>
					{r.applies && <ScopeCtl value={r.applies.get()} onChange={(s) => (r.applies!.set(s), act())} />}
					{r.acts?.map((a) => <ActBtn key={a.label} a={a} />)}
					<Sw on={!!val} onChange={put} label={r.label} />
				</>
			);
			break;
		case 'scopeonly':
			control = r.applies ? <ScopeCtl value={r.applies.get()} onChange={(s) => (r.applies!.set(s), act())} /> : null;
			break;
		case 'seg':
			control = (
				<>
					{((ownScope && !r.stack) || breaks.twochoice) && <ScopeCtl view value={sel} onChange={(s) => ui.setScope('r:' + r.id, s)} />}
					{r.pick ? <Pick opts={r.opts} value={val} onChange={put} label={r.label} kind={r.pick} /> : <Seg opts={r.opts} value={val} onChange={put} label={r.label} />}
				</>
			);
			break;
		case 'sel':
			control = (
				<>
					{r.play && (
						<button type="button" className="gs-btn sm gh gs-play" aria-label="Play sound" onClick={() => r.play!(val, shown)}>
							<svg viewBox="0 0 24 24">
								<path d={SYMBOLS.play} />
							</svg>
						</button>
					)}
					<Sel opts={typeof r.opts === 'function' ? r.opts(shown, val) : r.opts} value={val} onChange={put} label={r.label} />
				</>
			);
			break;
		case 'rng':
			control = (
				<>
					{ownScope && <ScopeCtl view value={sel} onChange={(s) => ui.setScope('r:' + r.id, s)} />}
					<Rng value={val} min={r.min} max={r.max} step={r.step} fmt={r.fmt} onChange={put} label={r.label} />
				</>
			);
			break;
		case 'inp':
			control = (
				<>
					<Inp value={val ?? ''} onCommit={put} ph={r.ph} pw={r.pw} wide={r.wide || !!r.browse} label={r.label} />
					{r.browse && <ActBtn a={{ label: 'Browse…', run: r.browse }} />}
					{r.open && <ActBtn a={{ label: 'Open', run: r.open, ghost: true }} />}
					{r.acts?.map((a) => <ActBtn key={a.label} a={a} />)}
				</>
			);
			break;
		case 'btns':
			control = r.acts?.map((a) => <ActBtn key={a.label} a={a} />);
			break;
		case 'area':
			control = (
				<button type="button" className="gs-btn sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
					{r.btn()} {CHEV}
				</button>
			);
			break;
		case 'go':
			control = (
				<button type="button" className="gs-btn sm" onClick={() => nav.go(r.go)}>
					{r.goLabel ?? 'Open'}
				</button>
			);
			break;
		case 'custom': {
			const C = r.render;
			control = <C />;
			break;
		}
	}
	if (r.t === 'chips' && r.inline)
		control = (
			<div className="gw-cks" role="group" aria-label={r.label}>
				{r.chips.map((c) => c.logo ? (
					<button key={c.l} type="button" className="gw-sfb" data-r={r.id} data-s={c.logo} aria-pressed={!!c.bind.get('ns')} aria-label={c.l} data-tip={c.l} onClick={() => (c.bind.set(!c.bind.get('ns'), 'ns'), act())}>
						<img src={smallLogo(c.logo)} alt="" />
					</button>
				) : (
					<Chip key={c.l} id={r.id} label={c.l} on={!!c.bind.get('ns')} data-tip={c.tip} onClick={() => (c.bind.set(!c.bind.get('ns'), 'ns'), act())} />
				))}
			</div>
		);
	else if (r.t === 'chips') {
		return (
			<div className={`gs-row ${changed ? 'is-chg' : ''} ${off ? 'gs-off' : ''} ${flash ? 'gs-flash' : ''}`} data-r={r.id} style={{ flexWrap: 'wrap' }}>
				<div className="gs-lab">
					<span className="t">{r.label}</span>
					<InfoDot tip={r.tip} />
				</div>
				<div className="gs-ctl"><ResetBtn on={changed} onClick={() => (r.chips.forEach((c) => c.bind.set(c.bind.def, 'steam')), act())} /></div>
				<div className="gs-chips" style={{ flexBasis: '100%', padding: '0 0 6px' }}>
					{r.chips.map((c) => (
						<button key={c.l} type="button" className="gs-chip" aria-pressed={!!c.bind.get('steam')} onClick={() => (c.bind.set(!c.bind.get('steam'), 'steam'), act())}>
							{c.l}
						</button>
					))}
				</div>
			</div>
		);
	}
	const stacked = isPerKind && 'stack' in r && r.stack;
	return (
		<>
			<div className={`gs-row ${r.child ? 'gs-child' : ''} ${changed ? 'is-chg' : ''} ${off ? 'gs-off' : ''} ${flash ? 'gs-flash' : ''} ${r.t === 'inp' && !r.pw && (r.wide || r.browse) ? 'gs-rowwrap' : ''}`} data-r={r.id}>
				<div className={`gs-lab ${stacked ? 'gs-stack' : ''}`}>
					<div className="gs-lab-l">
						<span className="t">{r.label}</span>
						{r.badge && <span className="gs-badge">{r.badge}</span>}
						<InfoDot tip={r.tip && r.tip !== r.d ? r.tip : undefined} />
						{differ && (
							<span className="gs-diff" data-tip="Steam and non-Steam games differ here. Changing it sets both.">
								≠
							</span>
						)}
					</div>
					{(r.d || sub) && (
							<p className="gs-dd">
								{r.d}
								{r.d && sub ? ' ' : ''}
								{sub}
							</p>
						)}
					{stacked && (
						<div className="gs-lab-sc">
							<ScopeCtl view value={sel} onChange={(s) => ui.setScope('r:' + r.id, s)} />
						</div>
					)}
				</div>
				<div className="gs-ctl">
					{r.t !== 'custom' && <ResetBtn on={changed} onClick={() => ([r, ...(also ?? [])].forEach(resetRow), act())} />}
					{control}
				</div>
			</div>
			<Fold>
				{r.t === 'area' && open && (
					<AreaBox
						value={val ?? ''}
						label={r.saveLabel ?? 'Save'}
						onSave={(v) => {
							put(v);
							setOpen(false);
						}}
					/>
				)}
			</Fold>
		</>
	);
}

function AreaBox({ value, label, onSave }: { value: string; label: string; onSave: (v: string) => void }) {
	const [v, setV] = useState(value);
	return (
		<div className="gs-expand">
			<textarea className="gs-txt" spellCheck={false} value={v} onChange={(e) => setV(e.target.value)} />
			<button type="button" className="gs-btn sm" onClick={() => onSave(v)}>
				{label}
			</button>
		</div>
	);
}

