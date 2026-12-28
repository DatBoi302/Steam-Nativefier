/**
 * Strokes that only play in the act of a sidebar icon (extra.css, .gw-ni.act): not seen at rest, so the icon itself stays the plain one of symbols.tsx.
 * By page. They come after the icon's own strokes, which the style sheet counts.
 */
const x = (cls: string, d: string): string => `<path class="x ${cls}" d="${d}"/>`;
export const EXTRAS: Record<string, string> = {
	home: x('chim', 'M15.800 7.300V3.600h2.600v6') + x('smoke', 'M17.100 0.200a1.100 1.100 0 1 0 .01 0z') + x('smoke b', 'M17.100 0.200a1.100 1.100 0 1 0 .01 0z'),
	notif: x('ding', 'M2.200 9.500a10 10 0 0 1 2.600-5.200') + x('ding b', 'M21.800 9.500a10 10 0 0 0-2.600-5.200'),
	stores: x('coin', 'M12 3.500a2.300 2.300 0 1 0 .01 0z'),
	inst: x('arr', 'M12-3.500v6.500M9.300.500 12 3.200 14.700.500'),
	art: x('brush', 'M1.500-1.500 7-7') + x('brush tip', 'M0 0 1.200-1.200'),
	emu: x('fiend', 'M7.900 8.300l3.300 2.500q-2.400 1.100-3.300-2.500zM16.100 8.300l-3.300 2.500q2.400 1.100 3.300-2.500zM7.900 12.900q4.100 1.700 8.200 0-1 3.500-4.100 3.500t-4.100-3.500z'),
	data: x('glint', 'M18 1.200Q18.500 5.500 22.800 6 18.500 6.500 18 10.800 17.500 6.500 13.200 6 17.500 5.500 18 1.200z'),
};
/** The longest act, in ms. */
export const ACT_MS = 2400;
