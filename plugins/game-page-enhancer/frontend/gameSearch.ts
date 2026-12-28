/**
 * The search field of Games and Add Games: a word is looked for in the game's name, and also names its store or console ("xbox", "gamecube").
 * Every word has to fit, so "gamecube godzilla" works. Pure.
 */

/** What people type for a console besides its name. */
const ALSO: Record<string, string> = {
	'Mega Drive': 'genesis sega', 'Master System': 'sega', 'Game Gear': 'sega', Dreamcast: 'sega dc', 'Nintendo 64': 'n64', 'Super Nintendo': 'snes', NES: 'nintendo', 'Game Boy': 'gb nintendo gameboy', 'Game Boy Advance': 'gba nintendo gameboy',
	'Game Boy Color': 'gbc nintendo gameboy', PlayStation: 'ps1 psx sony', 'PlayStation 2': 'ps2 sony', PSP: 'playstation portable sony', GameCube: 'gc ngc game cube nintendo', 'Nintendo DS': 'nds', Wii: 'nintendo', 'Nintendo 3DS': '3ds',
};

export function fitsSearch(text: string, title: string, store: string, console = ''): boolean {
	const name = title.toLowerCase();
	const tags = `${store} ${console && `${console} ${ALSO[console] ?? ''} console emulator`}`.toLowerCase().split(/\s+/);
	return text.toLowerCase().split(/\s+/).every((w) => name.includes(w) || (w.length > 1 && tags.some((t) => t.startsWith(w))));
}
