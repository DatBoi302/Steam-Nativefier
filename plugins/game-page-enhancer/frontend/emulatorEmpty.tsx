import { useEffect, useState } from 'react';
import { asJson } from './bridge';
import { cachedRelease, checkRelease, downloadRelease, replaceDll, scanGame } from './emulators';
import { getOverride } from './matchStore';
import { snapshotAll, snapshotRestoreAll } from './emulatorSnapshot';
import { Btn, Muted } from './ui';

/**
 * The Emulator widget of a non-Steam game that has no emulator set up (the folder shown in Page Settings): says WHY nothing is tracked and offers the
 * one step that is possible, in the order a game can be brought to tracking:
 *   gbe_fork's DLL without settings  -> "Create settings" (steam_settings + steam_appid.txt; the Set up panel finishes the job)
 *   Steam's own steam_api DLL         -> "Replace with gbe_fork" (backup kept as .gpe-bak, Undo restores it), then the same
 * A GOG / Epic / Ubisoft / Xbox build never calls the Steam API, so there is nothing to hook: the card says so instead of showing a bare "none".
 */

type Dll = { path: string; rel: string; kind?: 'gbe' | 'steam' | 'other'; variant?: string; bits?: number; settings: boolean; backup: boolean };
type Probe = { dlls: Dll[]; marks: { gog?: boolean; galaxy?: boolean; epic?: boolean; ubisoft?: boolean; xbox?: boolean } };

async function probeFolder(dir: string): Promise<Probe | null> {
	try {
		const r = asJson<{ ok: boolean; probe?: Probe }>(await backend.emu_probe(dir));
		return r.ok && r.probe ? { dlls: r.probe.dlls ?? [], marks: r.probe.marks ?? {} } : null;
	} catch {
		return null;
	}
}

export async function createSettings(dllPath: string, appid: number): Promise<{ ok: boolean; error?: string }> {
	try {
		return asJson<{ ok: boolean; error?: string }>(await backend.emu_create_settings(dllPath, appid));
	} catch (e) {
		return { ok: false, error: String(e) };
	}
}

type Case = 'gbe' | 'valve' | 'other' | 'store' | 'none';

function classify(p: Probe): { kind: Case; title: string; text: string } {
	const bare = p.dlls.filter((d) => d.kind === 'gbe' && !d.settings);
	const valve = p.dlls.filter((d) => d.kind === 'steam');
	if (bare.length) return { kind: 'gbe', title: 'The emulator is in this game, but not set up', text: 'This game has the emulator’s DLL but no steam_settings folder, so no achievements are tracked. One click creates the folder, then Set up fills it.' };
	if (valve.length) return { kind: 'valve', title: 'Steam’s own steam_api DLL, no emulator', text: 'Steam records nothing for this game. Replacing its DLL with an emulator’s lets achievements be tracked (original backed up, Undo restores it). Games with Steam DRM or anti-cheat may refuse to start.' };
	if (p.dlls.length) return { kind: 'other', title: 'Another emulator’s DLL', text: 'This steam_api DLL belongs to another emulator and has no config file beside it, so there’s nothing to read or write.' };
	const m = p.marks;
	if (m.gog || m.galaxy) return { kind: 'store', title: 'A GOG build: no Steam API', text: 'This build talks to GOG Galaxy, never to Steam, so there is no Steam achievement system in it to hook. Its achievements live on GOG’s servers.' };
	if (m.epic) return { kind: 'store', title: 'Epic Online Services, no Steam API', text: 'This build uses Epic’s services and no Steam DLL, so there is no Steam achievement system in it to hook.' };
	if (m.ubisoft) return { kind: 'store', title: 'A Ubisoft build: no Steam API', text: 'This build uses Ubisoft’s services and no Steam DLL, so there is no Steam achievement system in it to hook.' };
	if (m.xbox) return { kind: 'store', title: 'An Xbox / Microsoft Store build: no Steam API', text: 'This build uses Microsoft’s services and no Steam DLL, so there is no Steam achievement system in it to hook.' };
	return { kind: 'none', title: 'No Steam API DLL in this folder', text: 'No steam_api DLL and no store SDK was found under the folder this shortcut points to. If the game has Steam achievements, its DLL may live outside that folder.' };
}

export function EmptyEmulator({ appid, dir }: { appid: number; dir: string }) {
	const [probe, setProbe] = useState<Probe | null | undefined>(undefined);
	const [busy, setBusy] = useState(false);
	const [msg, setMsg] = useState('');
	const [armed, setArmed] = useState<'' | 'restore' | 'fresh'>(''); // which Replace button waits for its second click (only that one says so)
	const [snap, setSnap] = useState<Awaited<ReturnType<typeof snapshotAll>> | null>(null); // every copy's snapshot
	const realId = getOverride(appid) ?? undefined;
	useEffect(() => {
		let dead = false;
		setProbe(undefined);
		void probeFolder(dir).then((p) => !dead && setProbe(p));
		void snapshotAll(appid, dir).then((s) => !dead && setSnap(s));
		return () => {
			dead = true;
		};
	}, [dir, appid]);
	if (probe === undefined) return <Muted>Looking at the game folder…</Muted>;
	if (!probe) return <Muted>Could not read the game folder.</Muted>;
	const c = classify(probe);
	const hasSnap = !!snap?.keys.length;
	const bare = probe.dlls.filter((d) => d.kind === 'gbe' && !d.settings);
	const valve = probe.dlls.filter((d) => d.kind === 'steam');
	const done = async (text: string) => {
		setMsg(text);
		setBusy(false);
		setArmed('');
		await scanGame(appid); // the widget now finds the install and shows its full card
	};
	const create = async (fresh = false): Promise<void> => {
		if (!realId || !bare.length) return;
		setBusy(true);
		// a snapshot holds the whole folder (steam_appid.txt included): it is put back instead of a fresh, empty steam_settings (unless a fresh one is asked for)
		if (hasSnap && !fresh) {
			const back = await snapshotRestoreAll(snap!.keys, dir);
			return void (await done(back.ok ? `Brought ${back.restored} file(s) back from the snapshot.${back.error ? ` Not everything: ${back.error}.` : ''}` : back.error ?? 'Could not restore the snapshot.'));
		}
		const r = await createSettings(bare[0].path, realId);
		await done(r.ok ? 'Created steam_settings. The Set up card that appears finishes the job.' : r.error ?? 'Could not create the folder.');
	};
	const swap = async (fresh = false): Promise<void> => {
		if (!realId || !valve.length) return;
		const which = fresh ? 'fresh' : 'restore';
		if (armed !== which) {
			setArmed(which);
			setTimeout((): void => setArmed((a) => (a === which ? '' : a)), 4000);
			return;
		}
		setBusy(true);
		setMsg('Getting the emulator…');
		let rel = cachedRelease();
		if (!rel?.downloaded) {
			await checkRelease();
			const d = await downloadRelease();
			if (!d.ok) return void (await done(d.error ?? 'Could not download the emulator.'));
			rel = cachedRelease();
		}
		if (!rel?.tag || !rel.downloaded) return void (await done('The emulator is not downloaded yet.'));
		for (const d of valve) {
			const r = await replaceDll(d.path, rel.tag);
			if (!r.ok) return void (await done(r.error ?? 'Could not replace the DLL.'));
		}
		const back = hasSnap && !fresh ? await snapshotRestoreAll(snap!.keys, dir) : null;
		const r = back?.ok ? { ok: true as boolean, error: undefined as string | undefined } : await createSettings(valve[0].path, realId);
		await done(r.ok ? `Replaced the DLL with the emulator ${rel.tag} (the original is kept as .gpe-bak)${back?.ok ? ` and brought ${back.restored} file(s) back from the snapshot${back.error ? ` (not everything: ${back.error})` : ''}` : ''}. The Set up card that appears finishes the job.` : r.error ?? 'Replaced the DLL, but could not create steam_settings.');
	};
	return (
		<div className="gpe-emu-card gpe-emu-empty">
			<div className="gpe-emu-head">
				<span className="gpe-emu-family">{c.title}</span>
			</div>
			<Muted>{c.text}</Muted>
			{probe.dlls.length > 0 && (
				<div className="gpe-emu-dlls">
					{probe.dlls.map((d) => (
						<span key={d.path} className={`gpe-emu-dll ${d.kind}`} title={d.path}>
							<b>{`${d.rel === '.' ? '' : d.rel + '/'}${d.path.split('/').pop()}`}</b>
							<i>{`${d.kind === 'gbe' ? 'the plugin’s emulator' : d.kind === 'steam' ? 'Steam’s original' : 'other'}${d.bits ? ' · ' + d.bits + '-bit' : ''}`}</i>
						</span>
					))}
				</div>
			)}
			{(c.kind === 'gbe' || c.kind === 'valve') && (
				<div className="gpe-emu-empty-acts">
					{c.kind === 'gbe' ? (
						<Btn variant="primary" tone="accent" disabled={busy || !realId} onClick={() => void create()} title={realId ? undefined : 'Match this game to its Steam page first'}>
							{hasSnap ? 'Restore from snapshot' : 'Create settings'}
						</Btn>
					) : (
						<Btn variant="primary" tone="accent" disabled={busy || !realId} onClick={() => void swap()} title={realId ? 'Keeps the original as a backup. Undo restores it' : 'Match this game to its Steam page first'}>
							{armed === 'restore' ? 'Replace? Click again' : hasSnap ? 'Replace the DLL and restore' : 'Replace the DLL'}
						</Btn>
					)}
					{hasSnap && (
						<Btn disabled={busy || !realId} onClick={() => void (c.kind === 'gbe' ? create(true) : swap(true))} title="Start empty, not from the snapshot (it is kept)">
							{c.kind === 'gbe' ? 'Create fresh settings' : armed === 'fresh' ? 'Replace? Click again' : 'Replace, start fresh'}
						</Btn>
					)}
					{!realId && <Muted>Match the game to its Steam page first (Game Info, above).</Muted>}
				</div>
			)}
			{hasSnap && (c.kind === 'gbe' || c.kind === 'valve') && <Muted style={{ marginTop: 8 }}>A snapshot of this game’s steam_settings from {snap!.at ? new Date(snap!.at * 1000).toLocaleDateString() : 'earlier'} is kept ({snap!.count} files). “Restore” puts it back; the other button starts fresh and leaves it alone.</Muted>}
			{msg && <Muted style={{ marginTop: 8 }}>{msg}</Muted>}
		</div>
	);
}
