import { useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { breaks } from './diag/breaks';
import { getNativeHeaderClass, getSectionClasses } from './dom';
import { applyMenuLook, nc } from './nativeClasses';
import { NativeSection, NativeSectionBoundary, useNativeSectionParts } from './nativeSection';
import { steamClass } from './steamSelectors';
import { applyTemplate, previewTemplate, TOKEN_PATTERN } from './presetStore';

/** Keeps something mounted for `ms` after `open` turns false so it can play an exit animation (`mounted` = render it, `leaving` = style it out). */
export function usePresence(open: boolean, ms = 110) {
	const [mounted, setMounted] = useState(open);
	useEffect(() => {
		if (open) {
			setMounted(true);
			return undefined;
		}
		const t = setTimeout(() => setMounted(false), ms);
		return () => clearTimeout(t);
	}, [open, ms]);
	return { mounted: open || mounted, leaving: !open && mounted };
}

/**
 * Small building blocks for what this plugin injects into the library page and
 * its settings. Titled sections copy the native markup (`h2.SectionHeader >
 * div.Label > div.LabelText` above `AppDetailsSectionContainer.
 * AppDetailsSectionHasLabel > Body`, from real DOM dumps) -- the header's
 * classes are copied from a live native header so weight/size/colour match
 * exactly and follow the theme. Buttons are Steam's own `DialogButton`, so
 * hover/press/focus feedback comes from the skin like every other button.
 */

type SectionProps = {
	title: ReactNode;
	headerRight?: ReactNode;
	/** add the right-column variant class native right-column sections carry */
	rightColumn?: boolean;
	/** a list of posts: carries the classes of Steam's own Activity feed, so the news of a non-Steam game stands and looks like a Steam game's Activity in every theme */
	feed?: boolean;
	children: ReactNode;
};

/**
 * A titled game-page section. Drawn by Steam's own section component when it can be found (nativeSection.tsx), so Steam redesigns and themes
 * apply by themselves; the copied markup below is the fallback (component missing, throws, renders nothing, or `__gpeNativeSection.force('off')`).
 */
export function Section(props: SectionProps) {
	const parts = useNativeSectionParts();
	if (!parts || props.feed) return <CopiedSection {...props} />;
	const { title, headerRight, rightColumn, children } = props;
	// Steam wraps only a plain-string label in `.LabelText`; a richer title (News' NEW chip) gets the same class from us (fold keys + header CSS read it)
	const label = typeof title === 'string' ? title : <div className={getSectionClasses().LabelText}>{title}</div>;
	return (
		<NativeSectionBoundary fallback={<CopiedSection {...props} />}>
			<NativeSection parts={parts} label={label} rightColumn={rightColumn} headerRight={headerRight}>
				{children}
			</NativeSection>
		</NativeSectionBoundary>
	);
}

/** Room under a title that floats over the box it belongs to. */
export function feedRoom(b: HTMLElement | null): void {
	const h = b?.parentElement?.previousElementSibling;
	if (!b || !h || breaks.floatroom) return;
	const over = getComputedStyle(h).position === 'absolute' ? h.getBoundingClientRect().bottom - b.getBoundingClientRect().top : 0;
	if (over > 8) b.style.setProperty('padding-top', `${Math.round(over)}px`, 'important');
	else b.style.removeProperty('padding-top');
}

function CopiedSection({ title, headerRight, rightColumn, feed, children }: SectionProps) {
	const c = getSectionClasses();
	const f = (name: string): string => (feed && !breaks.feed ? steamClass('feed', name) : '');
	// Steam's Activity starts with a box to write in; a theme that lets the title float counts on it. Ours starts with the news, so it leaves that room itself
	const body = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!feed) return undefined;
		feedRoom(body.current);
		const t = window.setTimeout(() => feedRoom(body.current), 700);
		return () => window.clearTimeout(t);
	}, [feed]);
	const headerClass = getNativeHeaderClass() ?? `${c.Reset} ${c.SectionHeader} ${c.PadLeft}`;
	return (
		<div className={`${c.AppDetailsSection} ${f('ActivityFeedContainer')} Panel`} data-gpe-feed={feed ? '' : undefined}>
			<h2 className={headerClass} style={headerRight ? { display: 'flex', alignItems: 'center', justifyContent: 'space-between' } : undefined}>
				<div className={c.Label}>
					<div className={c.LabelText}>{title}</div>
				</div>
				{headerRight}
			</h2>
			<div className={`${c.AppDetailsSectionContainer} ${c.AppDetailsSectionHasLabel} ${rightColumn ? c.RightColumnSection : ''} Panel`}>
				<div ref={body} className={`${c.Body} ${f('InnerContainer')}`} style={{ display: 'block' }}>
					{children}
				</div>
			</div>
		</div>
	);
}

/** Compact button; hover/press feedback and accent colour come from the injected `.gpe-btn` CSS (accent follows the theme when it defines one). */
export function Btn({ variant, tone, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost'; tone?: 'green' | 'red' | 'amber' | 'blue' | 'accent' }) {
	return <button type="button" {...rest} className={`gpe-btn ${variant ?? ''} ${tone ? `tone-${tone}` : ''} ${className ?? ''}`} />;
}

/**
 * Plain text input. The placeholder is drawn by us (a span over the empty box)
 * because some skins blank out `::placeholder`. With `onClear` a small x appears
 * inside the box while it has text. The x is a plain `span` drawn with two CSS
 * bars (no <button>, no SVG: skins restyle those and the old version showed up as
 * two overlapping circles); it reacts on mouse-DOWN (default prevented) so the
 * input keeps focus and the field's own blur handling never runs because of the click.
 */
export function TextInput({ onClear, placeholder, ...props }: InputHTMLAttributes<HTMLInputElement> & { onClear?: () => void }) {
	const filled = String(props.value ?? '') !== '';
	return (
		<div className="gpe-input-wrap">
			<input type="text" spellCheck={false} {...props} className={`gpe-input ${filled && onClear ? 'has-clear' : ''}`} />
			{!filled && placeholder && <span className="gpe-ph">{placeholder}</span>}
			{filled && onClear && (
				<span
					role="button"
					className="gpe-clear"
					aria-label="Clear"
					onMouseDown={(e) => {
						e.preventDefault();
						onClear();
					}}
				/>
			)}
		</div>
	);
}

/**
 * Drop-down. An in-window list (opens instantly, closes on an outside click,
 * Esc, the window losing focus or picking something; arrow keys + Enter work)
 * built from Steam's own context-menu classes, so it takes the user's skin.
 * Earlier attempts: Millennium's `Dropdown` stayed open until a pick; a
 * hard-coded dark list ignored the theme; `showContextMenu` inherits the theme
 * but spawns a popup window (slow to appear, can't be positioned or sped up).
 */
export function Select<T extends string | number>({
	options,
	value,
	onChange,
	disabled,
	label,
	className,
	align = 'left',
	native,
	display,
}: {
	options: Array<{ data: T; label: string }>;
	value: T;
	onChange: (v: T) => void;
	disabled?: boolean;
	label?: string;
	className?: string;
	align?: 'left' | 'right';
	/** Steam's own DialogDropDown button markup (for places that copy a native page, e.g. "Compare to...") */
	native?: boolean;
	/** text for the button instead of the selected option's label */
	display?: string;
}) {
	const [open, setOpen] = useState(false);
	const [hi, setHi] = useState(-1);
	const [up, setUp] = useState(false);
	const root = useRef<HTMLDivElement | null>(null);
	const menuRef = useRef<HTMLDivElement | null>(null);
	const current = options.find((o) => o.data === value);
	const { mounted, leaving } = usePresence(open);

	useLayoutEffect(() => {
		if (mounted && menuRef.current) applyMenuLook(menuRef.current);
	}, [mounted]);

	useEffect(() => {
		if (!open) return undefined;
		const doc = root.current?.ownerDocument ?? document;
		const win = doc.defaultView;
		const away = (e: Event) => {
			if (!root.current?.contains(e.target as Node)) setOpen(false);
		};
		const close = () => setOpen(false);
		doc.addEventListener('mousedown', away, true);
		win?.addEventListener('blur', close);
		return () => {
			doc.removeEventListener('mousedown', away, true);
			win?.removeEventListener('blur', close);
		};
	}, [open]);

	const toggle = () => {
		if (!open) {
			const rect = root.current?.getBoundingClientRect();
			const view = root.current?.ownerDocument?.defaultView;
			if (rect && view) {
				const need = Math.min(270, options.length * 34 + 12);
				setUp(view.innerHeight - rect.bottom < need && rect.top > view.innerHeight - rect.bottom);
			}
			setHi(Math.max(0, options.findIndex((o) => o.data === value)));
		}
		setOpen((o) => !o);
	};

	const choose = (o: { data: T }) => {
		setOpen(false);
		if (o.data !== value) onChange(o.data);
	};

	const onKeyDown = (e: React.KeyboardEvent) => {
		if (e.key === 'Escape' && open) {
			e.preventDefault();
			e.stopPropagation();
			setOpen(false);
		} else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			if (!open) toggle();
			else setHi((h) => (h + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
		} else if ((e.key === 'Enter' || e.key === ' ') && open && hi >= 0) {
			e.preventDefault();
			choose(options[hi]);
		}
	};

	return (
		<div className={`gpe-select ${open ? 'open' : ''} ${className ?? ''}`} ref={root} onKeyDown={onKeyDown}>
			{native ? (
				<button type="button" className="DialogDropDown _DialogInputContainer  Focusable" role="combobox" aria-expanded={open} aria-label={label} disabled={disabled} onClick={toggle}>
					<div className="DialogDropDown_CurrentDisplay">{display ?? current?.label ?? ''}</div>
					<div className="DialogDropDown_Arrow">
						<svg viewBox="0 0 10 6" width="10" height="6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
							<path d="M1 1l4 4 4-4" />
						</svg>
					</div>
				</button>
			) : (
				<button type="button" className="gpe-select-btn" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} aria-label={label} onClick={toggle}>
					<span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{display ?? current?.label ?? ''}</span>
					<svg viewBox="0 0 10 6" width="10" height="6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
						<path d="M1 1l4 4 4-4" />
					</svg>
				</button>
			)}
			{mounted && (
				<div className={`gpe-select-list ${up ? 'up' : ''} ${align === 'right' ? 'right' : ''} ${leaving ? 'leaving' : ''}`} role="listbox">
					<div ref={menuRef} className={`${nc('menu', 'contextMenuContents')} gpe-select-menu`}>
						{options.map((o, i) => (
							<div
								key={String(o.data)}
								role="option"
								aria-selected={o.data === value}
								className={`${nc('menu', 'contextMenuItem')} gpe-select-item ${o.data === value ? 'sel' : ''} ${i === hi ? 'hi' : ''}`}
								onMouseEnter={() => setHi(i)}
								onMouseDown={(e) => {
									e.preventDefault();
									choose(o);
								}}
							>
								<span>{o.label}</span>
								{o.data === value && (
									<svg viewBox="0 0 12 10" width="11" height="9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
										<path d="M1 5.2l3.2 3.2L11 1.6" fill="none" style={{ fill: 'none' }} />
									</svg>
								)}
							</div>
						))}
					</div>
				</div>
			)}
		</div>
	);
}

/**
 * Animates an absolutely positioned highlight from its old box to a new one
 * with a jelly feel: it stretches toward the target, overshoots a little and
 * settles (Web Animations API; boxes are left/width in px inside the container).
 */
export function jellyMove(el: HTMLElement, from: { left: number; width: number } | null, to: { left: number; width: number }) {
	el.style.left = `${to.left}px`;
	el.style.width = `${to.width}px`;
	if (!from || (from.left === to.left && from.width === to.width) || typeof el.animate !== 'function') return;
	const dir = to.left >= from.left ? 1 : -1;
	const spanLeft = Math.min(from.left, to.left);
	const spanRight = Math.max(from.left + from.width, to.left + to.width);
	const overshoot = Math.min(10, Math.abs(to.left - from.left) * 0.06 + 3) * dir;
	el.animate(
		[
			{ left: `${from.left}px`, width: `${from.width}px`, transform: 'scale(1,1)', offset: 0 },
			{ left: `${spanLeft}px`, width: `${spanRight - spanLeft}px`, transform: 'scale(1,.86)', offset: 0.42 },
			{ left: `${to.left + overshoot}px`, width: `${to.width}px`, transform: 'scale(.97,1.06)', offset: 0.75 },
			{ left: `${to.left}px`, width: `${to.width}px`, transform: 'scale(1,1)', offset: 1 },
		],
		{ duration: 430, easing: 'cubic-bezier(.3,.9,.4,1)' },
	);
}

/**
 * Two-or-more-sided toggle button (e.g. Left | Right): the chosen side is
 * highlighted by a thumb that slides across with a jelly squish.
 */
export function Segmented<T extends string | number>({
	options,
	value,
	onChange,
	label,
}: {
	options: Array<{ data: T; label: string }>;
	value: T;
	onChange: (v: T) => void;
	label?: string;
}) {
	const root = useRef<HTMLDivElement | null>(null);
	const thumb = useRef<HTMLSpanElement | null>(null);
	const prev = useRef<{ left: number; width: number } | null>(null);
	const idx = Math.max(
		0,
		options.findIndex((o) => o.data === value),
	);

	useLayoutEffect(() => {
		const r = root.current;
		const t = thumb.current;
		if (!r || !t) return undefined;
		const btn = r.querySelectorAll<HTMLElement>('.gpe-seg-btn')[idx];
		if (!btn) return undefined;
		const place = (from: { left: number; width: number } | null) => {
			const to = { left: btn.offsetLeft, width: btn.offsetWidth };
			if (from && from.left === to.left && from.width === to.width) return;
			jellyMove(t, from, to);
			prev.current = to;
		};
		place(prev.current);
		// a theme's font can arrive after the first paint: put in place again, without the move
		const RO = (r.ownerDocument.defaultView as any)?.ResizeObserver;
		if (!RO) return undefined;
		const ro = new RO(() => {
			const now = prev.current;
			if (!now || now.left !== btn.offsetLeft || now.width !== btn.offsetWidth) place(null);
		});
		r.querySelectorAll('.gpe-seg-btn').forEach((b) => ro.observe(b));
		return () => ro.disconnect();
	}, [idx, options.length]);

	return (
		<span className="gpe-seg" ref={root} role="radiogroup" aria-label={label}>
			<span className="gpe-seg-thumb" ref={thumb} />
			{options.map((o) => (
				<button key={String(o.data)} type="button" role="radio" aria-checked={o.data === value} className={`gpe-seg-btn ${o.data === value ? 'on' : ''}`} onClick={() => o.data !== value && onChange(o.data)}>
					{o.label}
				</button>
			))}
		</span>
	);
}


/**
 * Range slider in the plugin's look (Millennium's own SliderField renders as a collapsed box under some skins):
 * a thin track filled with the accent colour, a round thumb that grows when grabbed, the value on the right.
 */
export function Slider({ value, min, max, step = 1, onChange, format, disabled, label }: { value: number; min: number; max: number; step?: number; onChange: (v: number) => void; format?: (v: number) => string; disabled?: boolean; label?: string }) {
	const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
	return (
		<div className={`gpe-slider ${disabled ? 'disabled' : ''}`}>
			<input type="range" min={min} max={max} step={step} value={value} disabled={disabled} aria-label={label} style={{ ['--pct' as string]: `${pct}%` }} onChange={(e) => onChange(Number(e.target.value))} />
			<span className="gpe-slider-val">{format ? format(value) : String(value)}</span>
		</div>
	);
}

export function Muted({ children, style }: { children: ReactNode; style?: React.CSSProperties }) {
	return (
		<div className="gpe-muted" style={{ fontSize: 12, lineHeight: 1.4, ...style }}>
			{children}
		</div>
	);
}

/**
 * On/off switch. Replaces Millennium's `Toggle`/`ToggleField`, whose "Off | On"
 * rendering was hard to read under the user's skin. Inline-styled only (it is
 * used both on the game page and in the settings window), accent colour from
 * Steam's `--SystemAccentColor` when present.
 */
export function Switch({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
	const knob = useRef<HTMLSpanElement | null>(null);
	const first = useRef(true);
	// the knob stretches while it travels and settles with a little overshoot (same jelly feel as the Left | Right switch)
	useLayoutEffect(() => {
		if (first.current) {
			first.current = false;
			return;
		}
		const k = knob.current;
		if (!k || typeof k.animate !== 'function') return;
		const from = checked ? 2 : 20;
		const to = checked ? 20 : 2;
		const dir = checked ? 1 : -1;
		k.animate(
			[
				{ left: `${from}px`, width: '16px', transform: 'scale(1,1)', offset: 0 },
				{ left: `${checked ? from : to}px`, width: '24px', transform: 'scale(1,.9)', offset: 0.45 },
				{ left: `${to + 2 * dir}px`, width: '16px', transform: 'scale(.94,1.06)', offset: 0.78 },
				{ left: `${to}px`, width: '16px', transform: 'scale(1,1)', offset: 1 },
			],
			{ duration: 300, easing: 'cubic-bezier(.3,.9,.4,1)' },
		);
	}, [checked]);
	return (
		<button
			type="button"
			role="switch"
			aria-checked={checked}
			aria-label={label}
			disabled={disabled}
			onClick={() => onChange(!checked)}
			style={{
				flex: 'none',
				position: 'relative',
				width: 40,
				height: 22,
				padding: 0,
				borderRadius: 11,
				border: '1px solid color-mix(in srgb, var(--gpe-ink, #fff) 25%, transparent)',
				background: checked ? 'var(--gpe-accent, #1a9fff)' : 'color-mix(in srgb, var(--gpe-ink, #fff) 22%, transparent)',
				cursor: disabled ? 'default' : 'pointer',
				opacity: disabled ? 0.45 : 1,
				transition: 'background 0.15s',
			}}
		>
			<span
				ref={knob}
				style={{
					position: 'absolute',
					top: 2,
					left: checked ? 20 : 2,
					width: 16,
					height: 16,
					borderRadius: 8,
					background: '#fff',
				}}
			/>
		</button>
	);
}


/** Animated expand/collapse (grid-template-rows 0fr <-> 1fr; see `.gpe-collapse` CSS). Children stay mounted, so state survives closing. */
export function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
	// Mounted already open (the gear panel is built the first time it is opened): there is nothing to transition from, so the
	// first paint is closed and the open class lands two frames later -- that is what makes the very first opening animate too.
	const [armed, setArmed] = useState(!open);
	const ref = useRef<HTMLDivElement | null>(null);
	useEffect(() => {
		if (armed) return undefined;
		const raf = ref.current?.ownerDocument.defaultView?.requestAnimationFrame;
		const win = ref.current?.ownerDocument.defaultView;
		if (!raf || !win) return setArmed(true) as undefined;
		let b = 0;
		const a = raf.call(win, () => (b = raf.call(win, () => setArmed(true))));
		return () => {
			win.cancelAnimationFrame(a);
			win.cancelAnimationFrame(b);
		};
	}, [armed]);
	const shown = open && armed;
	return (
		<div ref={ref} className={`gpe-collapse ${shown ? 'open' : ''}`} aria-hidden={!shown} {...(shown ? {} : { inert: true })}>
			<div>{children}</div>
		</div>
	);
}

/**
 * A part that comes and goes: `<Fold>{open && (...)}</Fold>` slides it open and, when the content goes, keeps the old content until it has slid shut.
 * Use it for everything that opens under a button, so nothing ever jumps into place.
 */
export function Fold({ children }: { children: ReactNode }) {
	const open = !!children;
	const last = useRef<ReactNode>(null);
	const [, drop] = useState(0);
	if (open) last.current = children;
	useEffect(() => {
		if (open) return undefined;
		const t = setTimeout(() => {
			last.current = null; // fresh the next time it opens
			drop((n) => n + 1);
		}, 320);
		return () => clearTimeout(t);
	}, [open]);
	return <Collapse open={open}>{last.current}</Collapse>;
}

export const URL_TOKENS: Array<[string, string]> = [
	['{query}', 'The game name, safe for a web address (spaces become %20). For search boxes: https://site.com/search?q={query}'],
	['{plus}', 'The game name with + for spaces. For sites that search with a + (WordPress style): https://site.com/?s={plus}'],
	['{slug}', 'Lowercase words joined by hyphens, symbols dropped. For wiki and store pages: https://site.com/wiki/{slug}'],
	['{underscore}', 'Words joined by _ with the capitals kept. For Wikipedia / Fandom pages: https://en.wikipedia.org/wiki/{underscore}'],
	['{compact}', 'Lowercase letters and digits only, no spaces or symbols. For sites that build the address from the bare name.'],
	['{nexus}', "This game's address on Nexus Mods, looked up for you (falls back to {compact}). The built-in Nexus Mods button uses it; use it for your own Nexus links: https://www.nexusmods.com/games/{nexus}/mods?sort=downloads"],
	['{appid}', "The game's Steam AppID (the matched Steam game for a non-Steam game). For ID-based sites: https://www.protondb.com/app/{appid}"],
];

/** Tooltip of a token chip: what it means, plus what it turns into for this game. */
export function tokenTip(token: string, text: string, gameName: string, appid: number): string {
	const example = applyTemplate(token, appid, gameName);
	return example ? `${text}
For ${gameName}: ${example}` : text;
}

/**
 * A URL input with clickable token chips under it: clicking a chip inserts that
 * token at the cursor (hover a chip for what it means).
 */
export function UrlTemplateField({ value, onChange, placeholder, gameName = 'Half-Life 2', appid = 220 }: { value: string; onChange: (v: string) => void; placeholder?: string; gameName?: string; appid?: number }) {
	const ref = useRef<HTMLInputElement | null>(null);
	const insert = (token: string) => {
		const el = ref.current;
		const start = el?.selectionStart ?? value.length;
		const end = el?.selectionEnd ?? value.length;
		onChange(value.slice(0, start) + token + value.slice(end));
		// restore focus/caret after React re-renders the controlled input
		setTimeout(() => {
			el?.focus();
			el?.setSelectionRange(start + token.length, start + token.length);
		}, 0);
	};
	return (
		<div>
			<div className="gpe-input-wrap">
					<input ref={ref} type="text" spellCheck={false} className="gpe-input" value={value} onChange={(e) => onChange(e.target.value)} />
					{!value && placeholder && <span className="gpe-ph">{placeholder}</span>}
				</div>
			<div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
				{URL_TOKENS.map(([token, text]) => (
					<span key={token} className="gpe-chip" title={tokenTip(token, text, gameName, appid)} onClick={() => insert(token)}>
						{token}
					</span>
				))}
			</div>
		</div>
	);
}

/** Live preview of a URL template filled in for a sample/current game, so it can be compared against a real link. Hidden until the template has a token. */
export function LinkPreview({ template, gameName, appid }: { template: string; gameName: string; appid: number }) {
	const [url, setUrl] = useState<string | null>(null);
	useEffect(() => {
		if (!TOKEN_PATTERN.test(template)) {
			setUrl(null);
			return undefined;
		}
		let cancelled = false;
		const timer = setTimeout(() => previewTemplate(template, appid, gameName).then((u) => !cancelled && setUrl(u)), 200);
		return () => {
			cancelled = true;
			clearTimeout(timer);
		};
	}, [template, gameName, appid]);
	if (!url) return null;
	return (
		<div style={{ marginTop: 6, fontSize: 12, lineHeight: 1.4 }}>
			<span style={{ opacity: 0.6 }}>Preview for “{gameName}”: </span>
			<code style={{ wordBreak: 'break-all', opacity: 0.9 }}>{url}</code>
		</div>
	);
}


/** A small (i): the long explanation behind a setting or a name sits in its tooltip, the row stays one line tall. */
export function InfoDot({ text }: { text: string }) {
	return (
		<span className="gpe-emu-info" title={text} aria-label={text} role="img">
			i
		</span>
	);
}

/** Outline icons on a 24 px grid (used by the icon buttons of the emulator widget). */
const ICON_PATHS = {
	folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
	undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
	eraser: 'M19 20h-10.5l-4.21-4.3a1 1 0 0 1 0-1.41l10-10a1 1 0 0 1 1.41 0l5 5a1 1 0 0 1 0 1.41l-9.2 9.3M18 13.3l-6.3-6.3',
	user: 'M12 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM6.2 18.3a6 6 0 0 1 11.6 0',
	external: 'M12 6H7a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-5M12 12l8-8M15 4h5v5',
	search: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-6-6',
	x: 'M6 6l12 12M18 6 6 18',
	check: 'M5 12.5l4.5 4.5L19 7.5',
	sliders: 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4',
	chevron: 'M9 6l6 6-6 6',
	refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
	reinject: 'M12 4v10M8 10l4 4 4-4M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4',
};

export function Icon({ name, size = 16 }: { name: keyof typeof ICON_PATHS; size?: number }) {
	return (
		<svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
			<path d={ICON_PATHS[name]} />
		</svg>
	);
}