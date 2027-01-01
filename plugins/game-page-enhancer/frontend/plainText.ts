/**
 * Titles made comparable / fit for an address without losing accented letters: "Civil\u00edzame" is "civilizame", not "civilzame".
 * (backend/text.lua `fold` and `letters` do the same for the backend.)
 */
const SPECIAL: Record<string, string> = { '\u00df': 'ss', '\u00e6': 'ae', '\u0153': 'oe', '\u00f8': 'o', '\u0142': 'l', '\u0111': 'd', '\u00f0': 'd', '\u0127': 'h', '\u0131': 'i', '\u0167': 't' };

/** Lower case, accents taken off. Other alphabets stay. */
export const foldAccents = (s: string): string =>
	s
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[\u00df\u00e6\u0153\u00f8\u0142\u0111\u00f0\u0127\u0131\u0167]/g, (c) => SPECIAL[c])
		.normalize('NFC');

/** Is this the game somebody types? Every word of it has to be in the name, in any order: "halo master chief" finds "Halo: The Master Chief Collection". */
export function nameHas(name: string, typed: string): boolean {
	const plain = (s: string): string => foldAccents(s).replace(/['\u2019\u2122\u00ae\u00a9]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
	const n = plain(name);
	const q = plain(typed);
	return q.split(' ').every((w) => n.includes(w)) || n.replace(/ /g, '').includes(q.replace(/ /g, ''));
}

/** `foldAccents`, then letters and digits only, of any alphabet. */
export const lettersOf = (s: string): string => foldAccents(s).replace(/[^\p{L}\p{N}]/gu, '');
