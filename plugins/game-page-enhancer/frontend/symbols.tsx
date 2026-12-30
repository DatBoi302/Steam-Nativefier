/**
 * Every symbol of the plugin, in one place: one symbol = one meaning (Docs/UI-Rules.md). 24 x 24, lines only, drawn in the colour of the text beside it.
 * Need one that is not here? Add it here, never in the file that shows it. `python Docs/tools/symbols.py` writes them all to a folder to look at.
 */
export const SYMBOLS = {
	// States
	/** Default, not set */
	dash: 'M5 12h14',
	/** On, worked */
	check: 'M5 12.5l4.5 4.5L19 7.5',
	/** Off, failed. In a corner: close */
	x: 'M6 6l12 12M18 6 6 18',
	/** Needs a look */
	warn: 'M12 4l9 16H3zM12 10v4M12 17v.1',
	/** Explanation on hover */
	info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 7.5v.1',
	/** Locked */
	lock: 'M8 11V8a4 4 0 0 1 8 0v3M7 11h10a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2z',
	// Actions
	/** Add */
	plus: 'M12 5v14M5 12h14',
	/** Delete, remove */
	trash: 'M4 7h16M9 7V4.5h6V7M6 7l1 13h10l1-13M10 11v5.5M14 11v5.5',
	/** Edit, rename */
	pencil: 'M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19zM13.5 7l3.5 3.5',
	/** Back to default */
	reset: 'M9 14 4 9l5-5M4 9h10a5.5 5.5 0 0 1 0 11h-3',
	/** Look again, sync */
	refresh: 'M20 11a8 8 0 0 0-14.5-3.5M4 4v4h4M4 13a8 8 0 0 0 14.5 3.5M20 20v-4h-4',
	/** Download, install */
	down: 'M12 4v11M7.5 11l4.5 4.5 4.5-4.5M5 20h14',
	/** Play, start */
	play: 'M8 5v14l11-7z',
	/** Pause */
	pause: 'M9 6v12M15 6v12',
	/** Search */
	heart: 'M12 20 4.6 12.6a4.6 4.6 0 0 1 6.5-6.5l.9.9.9-.9a4.6 4.6 0 0 1 6.5 6.5z',
	search: 'M16 16l4.5 4.5M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
	/** Filter */
	filter: 'M4 6h16M7 12h10M10 18h4',
	/** Adjust */
	sliders: 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4',
	/** Open the folder */
	folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
	/** Opens outside Steam */
	eye: 'M2.5 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
	eyeoff: 'M2.5 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM4 20L20 4',
	external: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
	/** Pin, keep */
	pin: 'M7 4h10a1 1 0 0 1 1 1v15l-6-4.2L6 20V5a1 1 0 0 1 1-1z',
	/** Do it for me */
	wand: 'M5 19L16 8M14 6l1-3 1 3 3 1-3 1-1 3-1-3-3-1zM19 14l.6 1.6L21 16l-1.4.4L19 18l-.6-1.6L17 16l1.4-.4z',
	// Moving around
	/** Overview */
	home: 'M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z',
	/** Menu */
	menu: 'M4 6h16M4 12h16M4 18h16',
	/** Back */
	left: 'M15 6l-6 6 6 6',
	/** Forward, open */
	right: 'M9 6l6 6-6 6',
	/** Folds open */
	fold: 'M6 9l6 6 6-6',
	/** Something else, by chance */
	dice: 'M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM7.6 8.5a.9.9 0 1 0 1.8 0a.9.9 0 1 0-1.8 0M14.6 8.5a.9.9 0 1 0 1.8 0a.9.9 0 1 0-1.8 0M11.1 12a.9.9 0 1 0 1.8 0a.9.9 0 1 0-1.8 0M7.6 15.5a.9.9 0 1 0 1.8 0a.9.9 0 1 0-1.8 0M14.6 15.5a.9.9 0 1 0 1.8 0a.9.9 0 1 0-1.8 0',
	/** Settings */
	cog: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-2.91 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.07.07a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 3.1 14H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.07-.07a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 10 3.1V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.07-.07a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 20.9 10H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
	// Things
	/** A game */
	game: 'M7.5 7h9a5 5 0 0 1 4.9 4l.9 4.7a2.6 2.6 0 0 1-4.6 2L16 16H8l-1.7 1.7a2.6 2.6 0 0 1-4.6-2L2.6 11a5 5 0 0 1 4.9-4zM8.2 9.7v3.6M6.4 11.5H10M15 12.8h.01M17.5 10.4h.01',
	/** Console games */
	console: 'M7 3h10a1.5 1.5 0 0 1 1.5 1.5v13a3.5 3.5 0 0 1-3.5 3.5H7a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 7 3zM8.5 6h7v5h-7zM9.8 14v3M8.3 15.5h3M15.3 14.6h.01M14 16.7h.01',
	/** Artwork */
	art: 'M6 5h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM4 16l5-5 4 4 3-3 4 4M15.5 8.5h.01',
	/** Achievements */
	trophy: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3',
	/** Steam emulator */
	emulator: 'M8 6h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM9 2.5V6M15 2.5V6M9 18v3.5M15 18v3.5M2.5 9H6M2.5 15H6M18 9h3.5M18 15h3.5',
	/** Page layout */
	page: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM3 9h18M15 9v11',
	/** Links */
	link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
	/** News */
	news: 'M5 4h11v14a2 2 0 0 0 2 2H6a2 2 0 0 1-2-2V5a1 1 0 0 1 1-1zM16 9h4v9a2 2 0 0 1-4 0M7.5 8h5M7.5 12h5M7.5 16h3',
	/** Library */
	/** Shown as covers */
	grid: 'M4 4h6v7H4zM14 4h6v7h-6zM4 15h6v5H4zM14 15h6v5h-6z',
	/** Shown as a list */
	rows: 'M9 6h11M9 12h11M9 18h11M4.5 6v.1M4.5 12v.1M4.5 18v.1',
	library: 'M4 4v16M9 4v16M14 5l5 14.5',
	/** Stores */
	store: 'M5 8h14l-1 12H6zM9 8a3 3 0 0 1 6 0',
	/** Free games */
	gift: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-2-3-5-3-5-1s3 1 5 1zM12 7c2-3 5-3 5-1s-3 1-5 1z',
	/** Notifications */
	bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
	/** Account */
	person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20c.8-3.6 3.8-5.5 7.5-5.5s6.7 1.9 7.5 5.5',
	/** Key, sign-in */
	key: 'M8 19a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM11 12l8-8M16 7l3 3',
	/** Safe, backup */
	shield: 'M12 3l7.5 2.8v5.4c0 4.6-3.1 8-7.5 9.8-4.4-1.8-7.5-5.2-7.5-9.8V5.8z',
	/** Play time */
	clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2',
	/** Earlier versions */
	past: 'M3.5 12a8.5 8.5 0 1 0 2.6-6.1M3.5 4.5v4h4M12 7.5V12l3 2',
	/** Size on disk */
	drive: 'M3.5 13.5 6 6.5h12l2.5 7M3.5 13.5h17v4h-17zM17 15.5h.01',
	/** Screen */
	monitor: 'M4 5h16v11H4zM9 20h6M12 16v4',
	/** Plugins */
	plug: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4',
	/** Themes, look */
	brush: 'M4 20c3 0 5-1 5-4a2.5 2.5 0 0 0-5 0c0 2-1 3-1 3zM9 14L19 4l1 1-9 11',
	/** Developer */
	code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14',
	// Cloud
	/** Cloud saves */
	cloud: 'M7 18a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 18 10.3a3.9 3.9 0 0 1-.6 7.7z',
	/** In the cloud */
	cloudok: 'M7 18a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 18 10.3a3.9 3.9 0 0 1-.6 7.7zM9.3 13l2 2 3.7-3.7',
	/** Cloud needs a look */
	cloudwarn: 'M7 18a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 18 10.3a3.9 3.9 0 0 1-.6 7.7zM12 10v3M12 15.5v.1',
	/** Cloud is off */
	cloudoff: 'M7 18a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 18 10.3a3.9 3.9 0 0 1-.6 7.7zM4 4l16 16',
} as const;
export type SymbolName = keyof typeof SYMBOLS;

/** The same as text, for boxes that are not drawn by React (the play bar: lines of 2, like Steam's). */
export const symbolText = (name: SymbolName): string =>
	`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${SYMBOLS[name]}"/></svg>`;

export function Sym({ name, size = 16, className }: { name: SymbolName; size?: number; className?: string }) {
	return (
		<svg viewBox="0 0 24 24" width={size} height={size} className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
			<path d={SYMBOLS[name]} />
		</svg>
	);
}
