import type { Install } from './emulators';

/**
 * One card per emulator kind: a game can carry the same emulator in several folders (Unreal ships a copy under Engine/Binaries/ThirdParty
 * beside the one in <Game>/Binaries/Win64). The first install of a group is the primary one (its values are shown); every action of the card
 * runs on all of them, so the copies cannot drift apart.
 */

const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

/** Best first. `exeDir` is the folder of the exe the shortcut starts (null: unknown). Always gives a full order. */
function compare(exeDir: string | null): (a: Install, b: Install) => number {
	const exe = exeDir ? norm(exeDir) : null;
	const score = (i: Install): number[] => {
		const d = norm(i.dir);
		const rel = norm(i.rel);
		return [
			i.live === false ? 0 : 1,
			// the folder of the exe itself, else the closest folder above it (that is where Windows finds the DLL)
			exe && (exe === d || exe.startsWith(d + '/')) ? d.length : 0,
			// the engine's own redistributable copy comes after the game's folder
			/(^|\/)(engine\/binaries|thirdparty)(\/|$)/.test(rel) ? 0 : 1,
			/(^|\/)binaries\/(win64|win32|wingdk)$/.test(rel) ? 1 : 0,
			i.dll?.built ?? 0,
			-d.length,
		];
	};
	return (a, b) => {
		const x = score(a);
		const y = score(b);
		for (let k = 0; k < x.length; k++) if (x[k] !== y[k]) return y[k] - x[k];
		return norm(a.dir).localeCompare(norm(b.dir));
	};
}

/** The installs grouped by emulator kind, primary first in each group; the group holding the best install comes first. */
export function groupInstalls(installs: Install[], exeDir: string | null): Install[][] {
	const groups = new Map<Install['family'], Install[]>();
	for (const inst of [...installs].sort(compare(exeDir))) {
		const g = groups.get(inst.family);
		if (g) g.push(inst);
		else groups.set(inst.family, [inst]);
	}
	return [...groups.values()];
}

export const folderName = (inst: Install) => (inst.rel === '.' ? 'game folder' : inst.rel);
