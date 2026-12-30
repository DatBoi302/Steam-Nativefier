import type { ComponentType } from 'react';
import type { SymbolName } from './symbols';

/**
 * The settings window's data model. Every setting is declared ONCE (settingsSchema.tsx) as a row that knows how to read and write its real pref;
 * the layout, the search, the tooltips, the "changed from default" marks and the Steam / Non-Steam / All control are all derived from that.
 * A row never keeps a copy of its value: it reads and writes the pref itself (prefs.ts announces every write, see prefBus.ts), so the old
 * Millennium page and this window can never disagree.
 */

/** Games Steam sells, or shortcuts the user added. */
export type Kind = 'steam' | 'ns';
/** What a Steam / Non-Steam / All control selects. */
export type ScopeSel = 'steam' | 'ns' | 'all';

export interface Opt<T extends string | number = string | number> {
	v: T;
	l: string;
	/** A count behind the name. It has a fixed room: a new number moves nothing. */
	n?: string;
	/** A symbol instead of the name (`tip` says what it means). */
	sym?: SymbolName;
	/** A tooltip for the option (a segmented control that shows a short symbol instead of a long word). */
	tip?: string;
}

/** How a row reads and writes its pref. `perKind` rows keep a separate value for each kind of game. */
export interface Bind<T> {
	get(kind: Kind): T;
	set(v: T, kind: Kind): void;
	/** The shipped default. */
	def: T;
	/** Shipped default for Non-Steam games, when it differs from `def`. */
	defNs?: T;
	perKind?: boolean;
}

/** Where a feature applies (Steam / Non-Steam / both): the existing scope prefs, whose names do not follow one pattern. */
export interface Applies {
	get: () => ScopeSel;
	set: (s: ScopeSel) => void;
	def: ScopeSel;
}

/** A button that asks first: the dialog text. */
export interface Confirm {
	title: string;
	text: string;
	ok: string;
	danger?: boolean;
}

export interface Act {
	label: string;
	/** A string result is shown in the small note at the bottom right (in place of "Saved"). */
	run?: () => unknown;
	confirm?: Confirm;
	danger?: boolean;
	primary?: boolean;
	ghost?: boolean;
	/** Opens one of Steam's windows: the button spins until it answers, or until the user is back here (that window may never answer). */
	asks?: boolean;
	/** greyed out, with this tooltip */
	off?: string;
	/** Drawn as this symbol; `label` is then its tooltip. For what everyone knows: look again, open the folder, throw away. */
	icon?: SymbolName;
}

interface RowBase {
	/** Stable id: search results, "Changed From Default" and the Overview jumps all point at it. */
	id: string;
	label: string;
	tip?: string;
	badge?: string;
	/** A second line under the label (may be live). */
	sub?: string | (() => string);
	/** Greyed out while this returns false (usually "the master switch is off"). */
	enabled?: () => boolean;
	/** Indented one level under its parent switch. */
	child?: boolean;
	applies?: Applies;
	/** Extra words the search should match. */
	keywords?: string;
	/** True: another line of the same fold stands in its place now (they never apply together). */
	hidden?: () => boolean;
	/** The one short visible line under the label (the long `tip` stays in the info dot). */
	d?: string;
	/** A key, folder or other thing a "Reset all" must never touch (also left out of the changed list). */
	keep?: boolean;
	/** Buttons beside the control. */
	acts?: Act[];
}

export type Row =
	| (RowBase & { t: 'sw'; bind: Bind<boolean> })
	| (RowBase & { t: 'seg'; bind: Bind<string | number>; opts: Opt[]; stack?: boolean; pick?: 'cols' | 'side' })
	| (RowBase & { t: 'sel'; bind: Bind<string | number>; opts: Opt[] | ((kind: Kind, current: string | number) => Opt[]); play?: (v: string | number, kind: Kind) => void })
	| (RowBase & { t: 'rng'; bind: Bind<number>; min: number; max: number; step?: number; fmt?: (v: number) => string })
	| (RowBase & { t: 'inp'; bind: Bind<string>; ph?: string; pw?: boolean; wide?: boolean; browse?: () => void | Promise<unknown>; open?: () => void })
	| (RowBase & { t: 'btns' })
	| (RowBase & { t: 'scopeonly' })
	| (RowBase & { t: 'info' })
	| (RowBase & { t: 'area'; bind: Bind<string>; btn: () => string; saveLabel?: string })
	| (RowBase & { t: 'chips'; chips: Array<{ l: string; bind: Bind<boolean>; tip?: string; /** a store: its badge is the button */ logo?: string }>; /** Few and short: they stand where other settings have their control. */ inline?: boolean })
	| (RowBase & { t: 'go'; go: string; goLabel?: string })
	| (RowBase & { t: 'custom'; render: ComponentType });

export type RowType = Row['t'];

export interface Card {
	id: string;
	title: string;
	rows?: Row[];
	/** A card that is not made of rows (play bar list, link list, library tiles...). */
	custom?: ComponentType<{ card: Card }>;
	/** A switch in the card header that turns the whole card on or off. */
	master?: { id: string; bind: Bind<boolean>; tip?: string };
	/** Buttons in the header. */
	acts?: Act[];
	/** The card's per-kind rows follow one Steam / Non-Steam / All control in the header (number = how many options: 2 hides "All"). */
	scope?: 2 | 3;
	/** Which kind the card's control starts on (default: All). */
	scopeDef?: ScopeSel;
	/** Only "Advanced" folds. */
	fold?: boolean;
	/** Takes the whole width on a two-column tab. */
	full?: boolean;
	/** On a two-column tab: the column it stands in (left when not said). */
	col?: 2;
	shut?: boolean;
	/** The page is as tall as the window and this card scrolls inside itself. */
	fill?: boolean;
	/** Left out of the search: it only repeats other pages. */
	nosearch?: boolean;
	/** Hides the card header (a custom card draws its own). */
	headless?: boolean;
	/** Stands on the title line, for the whole group. */
	titleRow?: Row;
	/** An info dot on the title line. */
	tip?: string;
	/** Built by lineCard: the check `ui.lines` measures its edges. */
	lines?: boolean;
	/** What the search matches on a custom card (rows are searched by their own text). */
	keywords?: string;
}

/** One tab of a page: its cards are drawn as titled groups on a surface. */
export interface Tab {
	id: string;
	title: string;
	/** A count shown in a pill beside the title (live; undefined hides it). */
	n?: () => number | undefined;
	cards: Card[];
	/** Reserved: the live picture beside the settings (round 3 of the redesign). */
	pv?: string;
	/** A picture column beside the cards (the live preview of round 3 lands here); the cards keep the left column. */
	aside?: ComponentType<{ tab?: string }>;
	/** Pages behind a line (settingsGroup.tsx openSub): one takes the place of the cards, the picture stays. */
	subs?: Record<string, ComponentType>;
	/** Looks like the tab beside it: the page does not slide, it turns into the other one (glide.ts useHandover). */
	morph?: boolean;
	/** Lay the cards out in two columns (a `full` card spans both). */
	cols?: 2;
}

export interface Area {
	id: string;
	title: string;
	icon: string;
	/** Sidebar heading above it (the first page of a heading starts it). */
	group?: string;
	/** A separator line goes above this entry. */
	sep?: boolean;
	/** The line under the page title. */
	tabs: Tab[];
}

// ---- helpers -----------------------------------------------------------------------------------------------------------------------

export const isRowWithBind = (r: Row): r is Extract<Row, { bind: Bind<any> }> => 'bind' in r;

export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The default for one kind. */
export const defFor = <T,>(b: Bind<T>, kind: Kind): T => (kind === 'ns' && b.defNs !== undefined ? b.defNs : b.def);

/** True when the row (any kind, for a per-kind row) differs from what the plugin ships with, or its "applies to" choice does. */
export function rowChanged(r: Row): boolean {
	if (r.applies && r.applies.get() !== r.applies.def) return true;
	if (r.t === 'chips') return r.chips.some((c) => !same(c.bind.get('steam'), c.bind.def));
	if (!isRowWithBind(r)) return false;
	const b = r.bind as Bind<unknown>;
	if (!same(b.get('steam'), defFor(b, 'steam'))) return true;
	return !!b.perKind && !same(b.get('ns'), defFor(b, 'ns'));
}

export function resetRow(r: Row) {
	if (r.applies) r.applies.set(r.applies.def);
	if (r.t === 'chips') {
		r.chips.forEach((c) => c.bind.set(c.bind.def, 'steam'));
		return;
	}
	if (!isRowWithBind(r)) return;
	const b = r.bind as Bind<unknown>;
	b.set(defFor(b, 'steam'), 'steam');
	if (b.perKind) b.set(defFor(b, 'ns'), 'ns');
}

export function masterChanged(c: Card): boolean {
	return !!c.master && !same(c.master.bind.get('steam'), c.master.bind.def);
}

/** Everything a row can be found by in the search box. */
export function searchText(r: Row, card: Card): string {
	const sub = typeof r.sub === 'function' ? r.sub() : r.sub ?? '';
	return `${r.label} ${r.d ?? ''} ${r.tip ?? ''} ${sub} ${r.keywords ?? ''} ${r.badge ?? ''} ${card.title}`.toLowerCase();
}
