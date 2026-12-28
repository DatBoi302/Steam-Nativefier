import { useEffect, useState } from 'react';
import { asJson } from './bridge';
import { gameKind, type GameKind } from './gameType';
import { copies, copyOf, loadImportRecords } from './importer';
import { readPlaces, type Place } from './installPlaces';
import { resolveSteamId3 } from './steamUser';
import { running } from './storeUpdates';

/**
 * What is on the drives with games: Steam's own games as Steam counts them, every other game by the size of its folder (backend/disksize.lua, kept
 * in folder_sizes.json). Folders are measured one after another, only while somebody looks (useDrives) and no game is running.
 */
export type Part = 'steam' | GameKind | 'other';
export const PARTS: Part[] = ['steam', 'standalone', 'gog', 'epic', 'itch', 'xbox', 'other'];
export type DiskGame = { id: number; name: string; part: Part; bytes: number };
export type Drive = { letter: string; label: string; total: number; free: number; by: Record<Part, { n: number; bytes: number }>; top: DiskGame[]; /** folders without a size yet */ waiting: number };

export type SteamFolder = { strFolderPath: string; strUserLabel?: string; nCapacity: number; nFreeSpace: number; nUsedSize: number; bIsMounted?: boolean; vecApps?: { nAppID: number; strAppName: string; nUsedSize?: number; nDLCSize?: number; nWorkshopSize?: number }[] };
export type Folder = { appid: number; folder: string; bytes?: number; fresh: boolean; failed?: boolean };

const letterOf = (path: string): string => (/^[a-z]:/i.test(path) ? path[0].toUpperCase() : '');

/** Pure. `space`: free and total of drives Steam has no folder on. */
export function sumDrives(steam: SteamFolder[], folders: Folder[], space: Place[], nameOf: (id: number) => string, partOf: (id: number) => Part): Drive[] {
	const all = new Map<string, Drive>();
	const at = (letter: string): Drive => {
		let d = all.get(letter);
		if (!d) all.set(letter, (d = { letter, label: '', total: 0, free: 0, by: Object.fromEntries(PARTS.map((p) => [p, { n: 0, bytes: 0 }])) as Drive['by'], top: [], waiting: 0 }));
		return d;
	};
	for (const f of steam) {
		const l = letterOf(f.strFolderPath);
		if (!l || f.bIsMounted === false) continue;
		const d = at(l);
		d.total = f.nCapacity;
		d.free = f.nFreeSpace;
		d.label ||= f.strUserLabel ?? '';
		d.by.steam.bytes += f.nUsedSize;
		for (const a of f.vecApps ?? []) {
			if (a.nAppID === 228980) continue; // Steam's shared runtimes: no game
			d.by.steam.n++;
			d.top.push({ id: a.nAppID, name: a.strAppName, part: 'steam', bytes: (a.nUsedSize ?? 0) + (a.nDLCSize ?? 0) + (a.nWorkshopSize ?? 0) });
		}
	}
	for (const p of space) {
		const l = letterOf(p.path);
		if (!l || !p.present || !p.total) continue;
		const d = at(l);
		if (!d.total) Object.assign(d, { total: p.total, free: p.free ?? 0 });
	}
	for (const g of folders) {
		const d = all.get(letterOf(g.folder));
		if (!d || g.bytes === 0) continue; // an empty folder is what an uninstall left behind
		const part = partOf(g.appid);
		d.by[part].n++;
		if (g.bytes === undefined) {
			if (!g.failed) d.waiting++;
			continue;
		}
		d.by[part].bytes += g.bytes;
		d.top.push({ id: g.appid, name: nameOf(g.appid), part, bytes: g.bytes });
	}
	for (const d of all.values()) {
		// a folder measured before something was deleted can add up to more than the drive holds
		d.by.other.bytes = Math.max(0, d.total - d.free - PARTS.reduce((n, p) => n + d.by[p].bytes, 0));
		d.top = d.top.sort((a, b) => b.bytes - a.bytes).slice(0, 6);
	}
	return [...all.values()].filter((d) => d.total > 0).sort((a, b) => b.total - b.by.other.bytes - b.free - (a.total - a.by.other.bytes - a.free));
}

const G = globalThis as any;
let steam: SteamFolder[] = [];
let folders: Folder[] = [];
let space: Place[] = [];
let drives: Drive[] | undefined;
let lookers = 0;
let busy = false;
const subs = new Set<() => void>();
const sum = (): void => {
	drives = sumDrives(steam, folders, space, (id) => String(G.appStore?.GetAppOverviewByAppID?.(id)?.display_name ?? ''), gameKind);
	subs.forEach((f) => f());
};

/** Reads everything again (cheap: nothing is measured). `also`: folders whose drives belong in the picture too. */
async function read(also: string[]): Promise<void> {
	await loadImportRecords();
	const id3 = await resolveSteamId3();
	const known = Object.fromEntries(copies().flatMap((c) => (copyOf(c.id)?.folder ? [[String(c.id), copyOf(c.id)!.folder]] : [])));
	const [s, r] = await Promise.all([
		G.SteamClient?.InstallFolder?.GetInstallFolders?.().catch((): SteamFolder[] => []),
		id3 ? backend.disk_games(id3, JSON.stringify(known)).then((x: string) => asJson<{ ok: boolean; games?: any }>(x)) : undefined,
	]);
	steam = Array.isArray(s) ? s : [];
	folders = (Array.isArray(r?.games) ? r!.games : []).map((g: any) => ({ appid: Number(g.appid) >>> 0, folder: String(g.folder), bytes: g.bytes === undefined || g.bytes === null ? undefined : Number(g.bytes), fresh: !!g.fresh }));
	const has = new Set(steam.map((f) => letterOf(f.strFolderPath)));
	const rest = new Map<string, string>();
	for (const p of [...also, ...folders.map((f) => f.folder)]) if (letterOf(p) && !has.has(letterOf(p)) && !rest.has(letterOf(p))) rest.set(letterOf(p), p);
	space = rest.size ? (await readPlaces([...rest.values()])).places : [];
	sum();
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function measure(): Promise<void> {
	if (busy) return;
	busy = true;
	try {
		for (let f = folders.find((x) => !x.fresh && !x.failed); f && lookers; f = folders.find((x) => !x.fresh && !x.failed)) {
			let first = true;
			while (lookers) {
				if (running()) {
					await pause(3000);
					continue;
				}
				const r = asJson<{ ok: boolean; done?: boolean; bytes?: number }>(await backend.disk_measure(f.folder, first));
				first = false;
				if (!r?.ok) f.failed = true;
				else if (r.done) Object.assign(f, { bytes: r.bytes ?? 0, fresh: true });
				if (!r?.ok || r.done) break;
				await pause(40); // the backend has other things to do as well
			}
			if (lookers) sum();
		}
	} catch (e) {
		console.warn('[GamePageEnhancer] measuring folders: ' + String(e));
	} finally {
		busy = false;
	}
}

export function useDrives(also: string[]): Drive[] | undefined {
	const [, tick] = useState(0);
	const key = also.join('|');
	useEffect(() => {
		const f = () => tick((n) => n + 1);
		subs.add(f);
		lookers++;
		void read(also).then(measure);
		return () => {
			subs.delete(f);
			lookers--;
		};
	}, [key]); // eslint-disable-line react-hooks/exhaustive-deps
	return drives;
}
