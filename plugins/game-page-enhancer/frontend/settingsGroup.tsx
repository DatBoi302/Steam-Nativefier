import { useEffect, useRef, useState, type ComponentType, type MouseEvent, type ReactNode } from 'react';
import { breaks } from './diag/breaks';
import { reveal } from './motion';
import { CHEV, InfoDot, ResetBtn, Seg, SettingRow, Sw, useNav, useUi } from './settingsKit';
import { notifyPrefChanged, usePrefTick } from './prefBus';
import { resetRow, rowChanged, type Card, type Opt, type Row, type ScopeSel } from './settingsModel';
import { Sym, SYMBOLS } from './symbols';
import { Collapse } from './ui';

/**
 * A group of settings as every page gets it (Docs/Settings-Style.md): a title, a box under it that is always open, one line per setting. All names start
 * on one edge and all controls end on one edge. A setting with options of its own has an arrow left of its name; the options fold out under it, one
 * setting at a time. "Which of these show?" is a line with chips under it.
 */
export interface Line {
	r: Row;
	/** Options that fold out. */
	under?: Row[];
	/** A list of its own that folds out. */
	fold?: ComponentType;
	/** The options that fold out are on/off and stand as chips in one row. */
	tight?: boolean;
	/** On/off settings drawn as chips under the line. */
	chips?: Array<Row & { t: 'sw' }>;
	/** Something of its own under the line (the play bar's chips); `holds`: which settings are in it, for links and the search. */
	panel?: () => ReactNode;
	holds?: (id: string) => boolean;
	/** Drawn instead of the usual line; `also`: the other settings in it. */
	draw?: ComponentType;
	also?: Row[];
	/** Greyed out (a drawn line; a usual one has `enabled`). */
	off?: () => boolean;
	/** Left out while this is false. */
	show?: () => boolean;
	/** The whole line opens this page (Tab.subs). */
	into?: string;
}

// a page behind a line ("Games: 46 marked"): it takes the place of the settings, the picture beside them stays
let sub = { sub: '', game: 0 };
export const openSub = (id: string, game = 0): void => {
	if (sub.sub === id && sub.game === game) return;
	sub = { sub: id, game };
	notifyPrefChanged();
};
export const subNow = () => sub;
export const useSub = () => (usePrefTick(), sub);
export function SubHead({ title, back }: { title: string; back: string }) {
	const btn = useRef<HTMLButtonElement>(null);
	useEffect(() => btn.current?.focus({ preventScroll: true }), []);
	return (
		<header className="gwo-head">
			<button type="button" className="gs-btn sm" ref={btn} onClick={() => openSub('')}>
				<Sym name="left" size={14} /> {back}
			</button>
			<h2>{title}</h2>
		</header>
	);
}

// one line is open at a time, in the whole window
let openId = '';
const subs = new Set<() => void>();
/** Opens a line from outside (something was just added to what folds out of it). */
export const openLine = (id: string): void => setOpen(id);
const setOpen = (id: string): void => {
	openId = id;
	subs.forEach((f) => f());
};
export function useOpen(): string {
	const [, tick] = useState(0);
	useEffect(() => {
		const f = () => tick((n) => n + 1);
		subs.add(f);
		return () => {
			subs.delete(f);
			if (!subs.size) openId = ''; // the page is left
		};
	}, []);
	return openId;
}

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

function OneLine({ card, line }: { card: Card; line: Line }) {
	const ui = useUi();
	const { flash } = useNav();
	usePrefTick(); // chips and drawn lines read their values here
	const { r, under, fold: List, chips, panel, holds, draw: Draw, off, into } = line;
	const folds = !!under || !!List;
	const open = useOpen() === r.id;
	const box = useRef<HTMLDivElement | null>(null);
	const [found, setFound] = useState(''); // came here from the search: shown although another line has its place now, until the fold is shut
	useEffect(() => {
		if (flash && (under?.some((u) => u.id === flash) || (List && flash === r.id))) {
			setOpen(r.id);
			setFound(flash);
		}
	}, [flash]); // eslint-disable-line react-hooks/exhaustive-deps
	useEffect(() => {
		if (!open) return setFound('');
		// options that open under the lower edge come into view once they are there
		const t = setTimeout(() => reveal(box.current, 'nearest', true), 320);
		return () => clearTimeout(t);
	}, [open]);
	const toggle = () => setOpen(open ? '' : r.id);
	const onLine = (e: MouseEvent) => {
		if ((e.target as HTMLElement).closest('button, input, [data-tip]')) return;
		if (into && r.enabled?.() !== false) openSub(into);
		else if (folds) toggle();
	};
	if (line.show && !line.show()) return null;
	return (
		<div className={`gw-line ${open ? 'open' : ''}`} ref={box}>
			{Draw ? (
				<div className={`gw-draw ${off?.() ? 'off' : ''}`} ref={(e) => void (e && ((e as any).inert = !!off?.()))}>
					<Draw />
				</div>
			) : (
			<div className={`gw-lh ${folds || into ? 'has' : ''}`} onClick={onLine} {...(into && r.enabled?.() !== false ? { role: 'button', tabIndex: 0, 'aria-label': r.label, onKeyDown: (e: React.KeyboardEvent) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), openSub(into)) } : {})}>
				{folds && (
					<button type="button" className="gw-arr" aria-expanded={open} aria-label={`Options of ${r.label}`} onClick={toggle}>
						{CHEV}
					</button>
				)}
				<SettingRow r={r} card={card} flash={flash === r.id || (!!flash && !!holds?.(flash))} also={chips} />
			</div>
			)}
			{chips && (
				<div className="gw-chips">
					{chips.map((c) => (
						<Chip key={c.id} id={c.id} label={c.label} on={!!c.bind.get('ns')} off={c.enabled ? !c.enabled() : false} flash={flash === c.id} onClick={() => (c.bind.set(!c.bind.get('ns'), 'ns'), ui.saved())} />
					))}
				</div>
			)}
			{panel?.()}
			{(under || List) && (
				<Collapse open={open}>
					{!under ? null : line.tight ? (
						<div className="gw-chips three">
							{(under as Array<Row & { t: 'sw' }>).map((c) => (
								<Chip key={c.id} id={c.id} label={c.label} on={!!c.bind.get('ns')} flash={flash === c.id} onClick={() => (c.bind.set(!c.bind.get('ns'), 'ns'), ui.saved())} />
							))}
						</div>
					) : (
						<div className="gw-kids">
							{under.filter((u) => !u.asChip && (!u.hidden?.() || flash === u.id || found === u.id)).map((u) => (
								<SettingRow key={u.id} r={u} card={card} flash={flash === u.id} />
							))}
							{under.some((u) => u.asChip) && (
								<div className="gw-chips">
									{(under.filter((u) => u.asChip) as Array<Row & { t: 'sw' }>).map((c) => (
										<Chip key={c.id} id={c.id} label={c.label} on={!!c.bind.get('ns')} off={c.enabled ? !c.enabled() : false} flash={flash === c.id} onClick={() => (c.bind.set(!c.bind.get('ns'), 'ns'), ui.saved())} />
									))}
								</div>
							)}
						</div>
					)}
					{List && <List />}
				</Collapse>
			)}
		</div>
	);
}

export const gamesText = (n: number): string => (n === 1 ? '1 game' : `${n || 'No'} games`);

/** One thing in a list (a folder, a program), on the same edges as the settings. `lead`: what stands where a setting has its arrow. */
export function ListLine({ lead, name, badge, note, quiet: q, children, below }: { lead?: ReactNode; name: string; badge?: ReactNode; note?: string; quiet?: boolean; children?: ReactNode; below?: ReactNode }) {
	return (
		<div className={`gw-line gw-item ${q ? 'quiet' : ''}`}>
			<div className="gw-lh">
				{lead && <em className="gw-lead">{lead}</em>}
				<div className="gs-row">
					<div className="gs-lab">
						<div className="gs-lab-l">
							<span className="t" title={name}>
								{name}
							</span>
							{badge}
						</div>
						{note && (
							<p className="gs-dd" title={note}>
								{note}
							</p>
						)}
					</div>
					{children && <div className="gs-ctl">{children}</div>}
				</div>
			</div>
			{below}
		</div>
	);
}

/** On the title line: what stands for the whole group, ending where every other control ends. */
export function TitleRow({ r }: { r: Row }) {
	const ui = useUi();
	const { flash } = useNav();
	if (r.t !== 'seg' && r.t !== 'sw') return null;
	return (
		<span className={`gw-tl ${flash === r.id ? 'gs-flash' : ''}`} data-r={r.id}>
			<InfoDot tip={r.tip} />
			<i className="gs-sp" />
			<ResetBtn on={rowChanged(r)} onClick={() => (resetRow(r), ui.saved())} />
			{r.t === 'sw' ? <Sw on={r.bind.get('steam')} onChange={(v) => (r.bind.set(v, 'steam'), ui.saved())} label={r.label} /> : <Seg opts={r.opts} value={r.bind.get('steam')} onChange={(v) => (r.bind.set(v, 'steam'), ui.saved())} label={r.label} />}
		</span>
	);
}

/**
 * The only explanations on these pages: what neither the name nor the picture beside it can tell. At most TIP_MAX characters, one sentence. A row that is
 * not here has no info dot, and the buttons for "which ones" never have a tooltip. The long texts stay findable in the search.
 */
export const TIP_MAX = 48;
const TIPS: Record<string, string> = {
	logoSizeOn: 'Only logos you have not placed yourself.',
	logoOurs: 'Off: Steam’s own logo positioner.',
	tidy: 'Extra buttons move into Manage.',
	ptTrack: 'Steam keeps none for non-Steam games.',
	newsNew: 'For posts from the last 14 days.',
	statusBox: 'All your friends see what you post.',
	linkHandling: 'A right click shows every choice.',
	foldAnim: 'Fade can flash black on some PCs.',
	bhKeep: 'The 20 newest pages.',
	steamFs: 'Borderless only. Some games minimize.',
	fs: 'Toasts can minimize some fullscreen games.',
	sndRare: 'Under 10 % of players.',
	sndUltra: 'Under 2 % of players.',
	vol: 'Not for Steam’s own sounds.',
	ptImp: 'Safe to run again.',
	loAccept: 'Steam asks when a game starts with options.',
	storeLookup: 'Asks GOG and PCGamingWiki, once per game.',
	tags: 'Steam’s filters then find these games.',
	missing: 'Their files are gone.',
	instPlaces: 'You pick one each time you install a game.',
	lookFolders: 'Add Games lists what it finds in these.',
	updLook: 'When Steam starts, and every six hours.',
	updAuto: 'Not GOG, and only while no game is running.',
	gogDirect: 'Achievements may not count then.',
	xbLayer: 'From the next start of a game.',
	artMatch: 'Only for newly matched games.',
	artFill: 'Off: what your source lacks stays empty.',
	artRep: 'A copy of custom and stylized ones is kept.',
	slimArt: 'Files over 8 MB. They look the same.',
	keepArt: 'Checked when you open a game page.',
	ovlOn: 'Your image files are not changed.',
	ovlAuto: 'GOG, Epic, itch.io, Xbox and console games.',
	ovlOwn: 'Transparent PNG files.',
	styLooks: '“Edit Look” opens a cover as you made it.',
	achAutoLists: 'Once a game’s Steam page is certain.',
	achDirs: 'More places to look, for every game.',
	valve: 'Turning it off needs Reload UI.',
	devRestart: 'Developer tools on F12.',
};
const quiet = <R extends Row>(r: R): R => ({
	...r,
	d: undefined,
	keywords: [r.keywords, r.d, r.tip].filter(Boolean).join(' '),
	get tip() {
		return breaks.longtip ? r.d || r.tip : TIPS[r.id];
	},
});

const WHO: Opt[] = [{ v: 'off', l: 'Off' }, { v: 'steam', l: 'Steam' }, { v: 'ns', l: 'Non-Steam' }, { v: 'all', l: 'All' }];
/** A switch that also asks "for which games" is one choice: Off / Steam / Non-Steam / All, the same everywhere. The two values behind it stay as they are. */
export const oneChoice = (r: Row): Row => {
	if (r.t !== 'sw' || !r.applies) return r;
	const { bind, applies, ...rest } = r;
	return {
		...rest,
		t: 'seg',
		opts: WHO,
		bind: {
			get: () => (bind.get('ns') ? applies.get() : 'off'),
			set: (v: string | number) => {
				if (v !== 'off') applies.set(v as ScopeSel);
				bind.set(v !== 'off', 'ns');
			},
			def: bind.def ? applies.def : 'off',
		},
	} as Row;
};

export const lineCard = (id: string, title: string, all: Line[], titleRow?: Row, more?: Partial<Card>): Card => {
	const lines = all.map((l) => ({ ...l, r: quiet(oneChoice(l.r)), under: l.under?.map(quiet), chips: l.chips?.map(quiet) }));
	return {
		id,
		title,
		titleRow: titleRow && quiet(titleRow),
		lines: true,
		custom: ({ card }) => (
			<>
				{lines.map((l) => (
					<OneLine key={l.r.id} card={card} line={l} />
				))}
			</>
		),
		rows: [...(titleRow ? [titleRow] : []), ...lines.flatMap((l) => [l.r, ...(l.also ?? []), ...(l.chips ?? []), ...(l.under ?? [])])],
		...more,
	};
};
