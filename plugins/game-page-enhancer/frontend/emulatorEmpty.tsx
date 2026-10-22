import { useEffect, useState } from 'react';
import { asJson } from './bridge';
import { cachedRelease, checkRelease, downloadRelease, replaceDll, scanGame } from './emulators';
import { getOverride } from './matchStore';
import { snapshotRestore, snapshotStatus, type SnapStatus } from './emulatorSnapshot';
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

async function createSettings(dllPath: string, appid: number): Promise<{ ok: boolean; error?: string }> {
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
	if (bare.length) return { kind: 'gbe', title: 'gbe_fork is in this game, but not set up', text: 'The game carries gbe_fork’s DLL and no steam_settings folder, so no achievements are tracked yet. One click creates the folder; the Set up panel then fills it.' };
	if (valve.length) return { kind: 'valve', title: 'Steam’s own steam_api DLL, no emulator', text: 'Steam records nothing for this game, so there are no unlocks to show. Replacing the DLL with gbe_fork’s makes its achievements trackable. The original is kept as .gpe-bak and Undo puts it back. A game protected by Steam DRM or an anti-cheat may refuse to start with another DLL.' };
	if (p.dlls.length) return { kind: 'other', title: 'Another emulator’s DLL', text: 'The steam_api DLL here is not Valve’s and not gbe_fork’s, and no emulator config file was found beside it, so there is nothing this plugin can read or write.' };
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
	const [armed, setArmed] = useState(false);
	const [snap, setSnap] = useState<SnapStatus | null>(null);
	const realId = getOverride(appid) ?? undefined;
	useEffect(() => {
		let dead = false;
		setProbe(undefined);
		void probeFolder(dir).then((p) => !dead && setProbe(p));
		void snapshotStatus(appid, dir).then((s) => !dead && setSnap(s));
		return () => {
			dead = true;
		};
	}, [dir, appid]);
	if (probe === undefined) return <Muted>Looking at the game folder…</Muted>;
	if (!probe) return <Muted>Could not read the game folder.</Muted>;
	const c = classify(probe);
	const bare = probe.dlls.filter((d) => d.kind === 'gbe' && !d.settings);
	const valve = probe.dlls.filter((d) => d.kind === 'steam');
	const done = async (text: string) => {
		setMsg(text);
		setBusy(false);
		setArmed(false);
		await scanGame(appid); // the widget now finds the install and shows its full card
	};
	const create = async (fresh = false): Promise<void> => {
		if (!realId || !bare.length) return;
		setBusy(true);
		// a snapshot holds the whole folder (steam_appid.txt included): it is put back instead of a fresh, empty steam_settings (unless a fresh one is asked for)
		if (snap?.exists && !fresh) {
			const back = await snapshotRestore(appid, dir, 'missing');
			return void (await done(back.ok ? `Brought ${back.restored ?? 0} file(s) back from the snapshot.` : back.error ?? 'Could not restore the snapshot.'));
		}
		const r = await createSettings(bare[0].path, realId);
		await done(r.ok ? 'Created steam_settings. The Set up card that appears finishes the job.' : r.error ?? 'Could not create the folder.');
	};
	const swap = async (fresh = false): Promise<void> => {
		if (!realId || !valve.length) return;
		if (!armed) {
			setArmed(true);
			setTimeout((): void => setArmed(false), 4000);
			return;
		}
		setBusy(true);
		setMsg('Getting gbe_fork…');
		let rel = cachedRelease();
		if (!rel?.downloaded) {
			await checkRelease();
			const d = await downloadRelease();
			if (!d.ok) return void (await done(d.error ?? 'Could not download gbe_fork.'));
			rel = cachedRelease();
		}
		if (!rel?.tag || !rel.downloaded) return void (await done('gbe_fork is not downloaded yet.'));
		for (const d of valve) {
			const r = await replaceDll(d.path, rel.tag);
			if (!r.ok) return void (await done(r.error ?? 'Could not replace the DLL.'));
		}
		const back = snap?.exists && !fresh ? await snapshotRestore(appid, dir, 'missing') : null;
		const r = back?.ok ? { ok: true as boolean, error: undefined as string | undefined } : await createSettings(valve[0].path, realId);
		await done(r.ok ? `Replaced the DLL with gbe_fork ${rel.tag} (the original is kept as .gpe-bak)${back?.ok ? ` and brought ${back.restored ?? 0} file(s) back from the snapshot` : ''}. The Set up card that appears finishes the job.` : r.error ?? 'Replaced the DLL, but could not create steam_settings.');
	};
	return (
		<div className="gpe-card" style={{ padding: '12px 14px' }}>
			<div style={{ fontWeight: 600, marginBottom: 4 }}>{c.title}</div>
			<Muted>{c.text}</Muted>
			{probe.dlls.length > 0 && (
				<Muted style={{ marginTop: 6 }}>
					{probe.dlls.map((d) => `${d.rel === '.' ? '' : d.rel + '/'}${d.path.split('/').pop()} (${d.kind === 'gbe' ? 'gbe_fork' : d.kind === 'steam' ? 'Steam’s original' : 'other'}${d.bits ? ', ' + d.bits + '-bit' : ''})`).join(' · ')}
				</Muted>
			)}
			{(c.kind === 'gbe' || c.kind === 'valve') && (
				<div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10, flexWrap: 'wrap' }}>
					{c.kind === 'gbe' ? (
						<Btn variant="primary" tone="accent" disabled={busy || !realId} onClick={() => void create()} title={realId ? 'Creates steam_settings next to the DLL' : 'Match this game to its Steam page first'}>
							{snap?.exists ? 'Restore from snapshot' : 'Create settings'}
						</Btn>
					) : (
						<Btn variant="primary" tone="accent" disabled={busy || !realId} onClick={() => void swap()} title={realId ? 'Backs the original up as .gpe-bak, Undo restores it' : 'Match this game to its Steam page first'}>
							{armed ? 'Replace? Click again' : snap?.exists ? 'Replace with gbe_fork and restore' : 'Replace with gbe_fork'}
						</Btn>
					)}
					{snap?.exists && (
						<Btn disabled={busy || !realId} onClick={() => void (c.kind === 'gbe' ? create(true) : swap(true))} title="Ignores the snapshot and starts with a fresh, empty steam_settings (the snapshot stays)">
							{c.kind === 'gbe' ? 'Create Fresh Settings' : armed ? 'Replace? Click again' : 'Replace, Start Fresh'}
						</Btn>
					)}
					{!realId && <Muted>Match the game to its Steam page first (Game Info, above).</Muted>}
				</div>
			)}
			{snap?.exists && (c.kind === 'gbe' || c.kind === 'valve') && <Muted style={{ marginTop: 8 }}>A snapshot of this game’s steam_settings from {snap.at ? new Date(snap.at * 1000).toLocaleDateString() : 'earlier'} is kept ({snap.count} files). “Restore” puts it back; the other button starts fresh and leaves it alone.</Muted>}
			{msg && <Muted style={{ marginTop: 8 }}>{msg}</Muted>}
		</div>
	);
}
