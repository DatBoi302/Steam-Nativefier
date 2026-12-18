import { asJson } from './bridge';

/** Install locations: where a drive stands (free space, size), shared by Settings > Add games and the install dialog. Store-neutral. */
export type Place = { path: string; present: boolean; free?: number; total?: number };

export const bytesText = (n: number) => (n >= 1 << 30 ? `${(n / (1 << 30)).toFixed(n >= 100 * (1 << 30) ? 0 : 1)} GB` : n >= 1 << 20 ? `${Math.round(n / (1 << 20))} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** "123 GB free of 931 GB", or why there is no such figure. */
export const spaceText = (p?: Place) => (!p ? '' : !p.present ? 'Drive not connected' : p.free === undefined ? '' : `${bytesText(p.free)} free${p.total ? ' of ' + bytesText(p.total) : ''}`);

/** An installer needs room for its download and for the installed game: the download helper refuses a drive with less than twice the size. */
/** `factor`: 2 for a download that is unpacked or installed afterwards; legendary writes the game straight into its folder (a little over its size). */
export const roomNeeded = (size: number, factor = 2) => size * factor;

export const lacksRoom = (p: Place | undefined, size: number, factor = 2) => !!p && p.present && p.free !== undefined && size > 0 && p.free < roomNeeded(size, factor);

export const samePlace = (a: string, b: string) => a.replace(/[\\/]+$/, '').toLowerCase() === b.replace(/[\\/]+$/, '').toLowerCase();

/** Reads the drives of `roots` (and, for a GOG game, the folder it had before an uninstall: `hint`, or found by its title). */
export async function readPlaces(roots: string[], game?: { title: string; id: string; store: string; hint: string }): Promise<{ places: Place[]; kept?: Place }> {
	try {
		const r = asJson<{ ok: boolean; places?: Place[]; kept?: Place }>(
			await (game ? backend.install_places(JSON.stringify(roots), game.title, game.id, game.hint, game.store) : backend.disk_places(JSON.stringify(roots))),
		);
		if (r.ok && Array.isArray(r.places)) return { places: r.places, kept: r.kept };
	} catch {
		/* shown without figures */
	}
	return { places: roots.map((path) => ({ path, present: true })) };
}
