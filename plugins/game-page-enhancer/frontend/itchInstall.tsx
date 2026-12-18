import { useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { pickFailed, pickFolder } from './backupFolder';
import { asJson } from './bridge';
import { ensureStyles, getLibraryDocument } from './dom';
import { setStoreDownloads } from './libraryList';
import { openInBrowser } from './openLink';
import { onNavigate } from './pageWatcher';
import { lacksRoom, readPlaces, roomNeeded, samePlace, spaceText, type Place } from './installPlaces';
import { addInstallLocation, getDownloadFolder, getImportFolders, getInstallLocations, getKeptFolder, setKeptFolder } from './prefs';
import { resolveSteamId3 } from './steamUser';
import { Btn } from './ui';
import { bytesText } from './installPlaces';
import { downloadLegendary, epicInfo, epicModule, type EpicModule } from './epicModule';

/**
 * Install for an itch.io game that is not on this PC: which file, into which folder, then the download (backend itch.lua runs it in a
 * helper of its own). A GOG game installs the same way from GOG's own installer, or through its launcher: the dialog asks which and says
 * what the difference is. While it runs, the game shows Steam's own "Downloading" state; its button opens this dialog again (to cancel).
 */

export type ItchGame = { appid: number; game: string; title: string; page?: string; store?: 'itch' | 'gog' | 'epic'; launcher?: { name: string; run: () => void } };
export type ItchResult = { state: 'done' | 'error' | 'cancelled'; store?: string; folder?: string; exe?: string; error?: string };
type Upload = { id: string; name: string; size: number; demo: boolean };
type Job = { state: string; store?: string; done: number; total: number; title?: string; game?: string; folder?: string; exe?: string; error?: string };

const jobs = new Map<number, Job>();
const listeners = new Set<() => void>();
let onResult: (appid: number, r: ItchResult) => Promise<void> = async (): Promise<void> => {};
let timer: ReturnType<typeof setInterval> | undefined;

export const downloadOf = (appid?: number) => (appid ? jobs.get(appid >>> 0) : undefined);
export const downloadText = (j: Job) =>
	j.state === 'installing' ? 'Installing… Windows may ask for permission' : j.state === 'unpacking' ? 'Unpacking…' : j.total ? `Downloading ${Math.floor((j.done / j.total) * 100)}%` : 'Downloading…';
export function onDownloads(f: () => void) {
	listeners.add(f);
	return (): void => void listeners.delete(f);
}

export async function cancelDownload(appid: number) {
	await backend.itch_cancel(appid >>> 0);
}

let polling = false;
async function poll() {
	if (polling) return;
	polling = true;
	try {
		const all = asJson<Record<string, Job>>(await backend.itch_status()) ?? {};
		jobs.clear();
		const finished: [number, Job][] = [];
		for (const [k, j] of Object.entries(all)) {
			if (!j || typeof j !== 'object') continue;
			const id = Number(k) >>> 0;
			if (j.state === 'downloading' || j.state === 'unpacking' || j.state === 'installing') jobs.set(id, j);
			else finished.push([id, j]);
		}
		setStoreDownloads(new Map([...jobs].map(([id, j]) => [id, j.total ? Math.floor((j.done / j.total) * 100) : 0])));
		for (const [id, j] of finished) {
			await backend.itch_clear(id);
			await onResult(id, { state: j.state as ItchResult['state'], store: j.store, folder: j.folder, exe: j.exe, error: j.error });
		}
		listeners.forEach((f) => f());
		if (!jobs.size && timer !== undefined) {
			clearInterval(timer);
			timer = undefined;
		}
	} catch (e) {
		console.warn('[GamePageEnhancer] itch download: ' + String(e));
	} finally {
		polling = false;
	}
}

function watch() {
	timer ??= setInterval((): void => void poll(), 1000);
	void poll();
}

/** At start-up: what happens when a download ends, and picking up downloads that ran on while Steam was reloading. */
export function startItchDownloads(result: typeof onResult) {
	onResult = result;
	watch();
}

/** Where downloads go when the user chose no folder: the game folder that holds most of their games. */
export async function autoDownloadFolder(): Promise<string> {
	try {
		const sid = await resolveSteamId3();
		const r = sid ? asJson<{ ok: boolean; roots?: { path: string }[] }>(await backend.import_roots(sid)) : undefined;
		return r?.roots?.[0]?.path || getImportFolders()[0] || '';
	} catch {
		return getImportFolders()[0] ?? '';
	}
}

// ---- the dialog ----------------------------------------------------------------------------------------------------------------------

const size = (n: number) => (n >= 1 << 30 ? `${(n / (1 << 30)).toFixed(1)} GB` : n >= 1 << 20 ? `${Math.round(n / (1 << 20))} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const why_ = (store: string): Record<string, string> => ({
	signedOut: `Sign in to ${store} under Settings > Add games first.`,
	refused: `${store} did not accept the sign-in. Sign in again under Settings > Add games.`,
	notOwned: `This ${store} account does not own the game.`,
	offline: `${store} could not be reached.`,
});

/** The folder a download goes to, as the backend makes it (itch.lua `start`, `gog_start` and `safe_name`). */
function targetOf(root: string, title: string, store: string): string {
	const r = root.replace(/[\\/]+$/, '');
	const name = title.replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s.]+/, '').slice(0, 80).replace(/[\s.]+$/, '');
	if (store === 'gog') return `${/\\gog$/i.test(r) ? r : r + '\\GOG'}\\${name}`;
	if (store === 'epic') return `${/\\epic games$/i.test(r) ? r : r + '\\Epic Games'}\\${name}`;
	return `${/\\itch\.io$/i.test(r) ? r : r + '\\Itch.io'}\\${name}`;
}

/** Through the store's launcher, or without it: what each means. */
function How({ g, direct, set }: { g: ItchGame; direct: boolean; set: (v: boolean) => void }) {
	const name = g.launcher!.name;
	const epic = g.store === 'epic';
	const row = (v: boolean, title: string, text: string) => (
		<label className="gpe-itch-file" style={{ alignItems: 'flex-start' }}>
			<input type="radio" name="gpe-how" checked={direct === v} onChange={() => set(v)} />
			<span style={{ whiteSpace: 'normal' }}>
				<b>{title}</b>
				<br />
				{text}
			</span>
		</label>
	);
	return (
		<>
			{row(false, `With ${name}`, 'It installs the game and keeps it updated, with cloud saves and achievements.')}
			{row(true, `Without ${name}`, epic ? 'Installed from here by legendary, a separate program. No updates by itself, no cloud saves.' : 'GOG’s own installer, downloaded and run from here. No updates by itself, no cloud saves, no GOG achievements.')}
		</>
	);
}

function Dialog({ g }: { g: ItchGame }) {
	const gog = g.store === 'gog';
	const epic = g.store === 'epic';
	const from = gog ? 'GOG' : epic ? 'Epic Games' : 'itch.io';
	const WHY = why_(from);
	const [direct, setDirect] = useState(!g.launcher || epic);
	const [mod, setMod] = useState<EpicModule | null>(null); // Epic: legendary, the program that does the installing
	const [modPct, setModPct] = useState<number | null>(null);
	const [uploads, setUploads] = useState<Upload[] | null>(null);
	const [why, setWhy] = useState('');
	const [pick, setPick] = useState('');
	// the default location of Settings > Add games is preselected; the others are one click away. KEPT = the folder this game had before an
	// uninstall (its saved games are there, GOG's installer goes back into it), also when that is in another location than the default.
	const KEPT = '\0kept';
	const [places, setPlaces] = useState<Place[] | null>(null);
	const [kept, setKept] = useState<Place | undefined>();
	const [dflt, setDflt] = useState('');
	const [sel, setSel] = useState('');
	const [once, setOnce] = useState<Place | undefined>(); // a folder browsed for this install only
	const [keepOnce, setKeepOnce] = useState(false);
	const [problem, setProblem] = useState('');
	const [busy, setBusy] = useState(false);
	const [, tick] = useState(0);
	const job = downloadOf(g.appid);

	useEffect(() => onDownloads(() => tick((n) => n + 1)), []);
	// Epic: what the game needs (legendary asks Epic), once the program is there
	const loadEpic = async () => {
		const r = await epicInfo(g.game);
		const list: Upload[] = r.ok ? [{ id: g.game, name: g.title, size: r.disk ?? 0, demo: false }] : [];
		setUploads(list);
		setPick(list[0]?.id ?? '');
		if (!r.ok) setWhy(WHY[r.reason ?? ''] ?? 'Epic Games did not answer.');
	};
	const getModule = async () => {
		setBusy(true);
		setWhy('');
		setModPct(0);
		const r = await downloadLegendary(setModPct);
		setModPct(null);
		setBusy(false);
		if (!r.ok) return setWhy(`legendary was not downloaded: ${r.error ?? 'unknown reason'}`);
		setMod(await epicModule());
		setUploads(null);
		await loadEpic();
	};
	useEffect(() => {
		void (async () => {
			if (epic) {
				const m = await epicModule();
				setMod(m);
				setUploads([]);
				if (!m.signedIn) setWhy(WHY.signedOut);
				else if (m.present) {
					setUploads(null);
					await loadEpic();
				}
				return;
			}
			const r = asJson<{ ok: boolean; reason?: string; uploads?: Upload[] }>(await (gog ? backend.gog_installers(g.game) : backend.itch_uploads(g.game)));
			const list = Array.isArray(r.uploads) ? r.uploads : [];
			setUploads(list);
			setPick(list[0]?.id ?? '');
			if (!r.ok) setWhy(WHY[r.reason ?? ''] ?? `${from} did not list the files.`);
			else if (!list.length && gog) setWhy('GOG offers no Windows installer for this game.');
			else if (!list.length) setWhy('itch.io offers no Windows download for this game here (browser game, other systems, or hosted elsewhere).');
		})();
		void (async () => {
			const d = getDownloadFolder() || (await autoDownloadFolder()) || getInstallLocations()[0] || '';
			const uniq = (l: string[]) => l.filter((p, i, all) => !!p && all.findIndex((q) => samePlace(q, p)) === i);
			const roots = uniq([d, ...getInstallLocations()]);
			// the automatic folder and the game folders are only searched for the folder this game had (an uninstall before locations existed)
			const search = uniq([...roots, await autoDownloadFolder(), ...getImportFolders()]);
			const keptKey = (gog ? 'gog:' : 'epic:') + g.game;
				const r = await readPlaces(search, gog || epic ? { title: g.title, id: g.game, store: gog ? 'gog' : 'epic', hint: getKeptFolder(keptKey) } : undefined);
			setDflt(d);
			setPlaces(r.places.filter((p) => roots.some((q) => samePlace(q, p.path))));
			setKept(r.kept);
			setSel(r.kept ? KEPT : d);
		})();
	}, []);

	const shown = [...(places ?? []), ...(once && !(places ?? []).some((p) => samePlace(p.path, once.path)) ? [once] : [])];
	const target = sel === KEPT ? kept : shown.find((p) => samePlace(p.path, sel));
	const folder = target?.path ?? '';
	const want = uploads?.find((u) => u.id === pick)?.size ?? 0;
	const roomFactor = epic ? 1.2 : 2;
	const noRoom = lacksRoom(target, want, roomFactor);
	const gone = !!target && !target.present;

	const download = async () => {
		setBusy(true);
		setWhy('');
		const useKept = sel === KEPT && !!kept;
		const r = asJson<{ ok: boolean; error?: string }>(
			await (gog
					? backend.gog_download(g.appid, g.game, pick, g.title, folder, useKept ? kept!.path : '')
					: epic
						? backend.epic_download(g.appid, g.game, g.title, folder, useKept ? kept!.path : '')
						: backend.itch_download(g.appid, g.game, pick, g.title, folder)),
		);
		setBusy(false);
		if (!r.ok) return setWhy(r.error ? (WHY[r.error] ?? r.error) : 'The download did not start.');
		if (useKept) setKeptFolder((gog ? 'gog:' : 'epic:') + g.game, '');
		else if (once && keepOnce && samePlace(once.path, folder)) addInstallLocation(once.path);
		watch();
		closeItchInstall();
	};
	const change = async () => {
		const p = await pickFolder('Where this game is downloaded', folder || dflt);
		setProblem(p ? '' : pickFailed);
		if (!p) return;
		const path = p.replace(/[\\/]+$/, '');
		const known = (places ?? []).find((x) => samePlace(x.path, path));
		if (known) return setSel(known.path);
		const r = await readPlaces([path]);
		setOnce(r.places[0] ?? { path, present: true });
		setKeepOnce(false);
		setSel(path);
	};
	const ready = !job && !!uploads?.length;

	return (
		<div className="gpe-signin fit" role="dialog" aria-label={`Install ${g.title}`}>
			<div className="gpe-signin-top">
				<div className="gpe-signin-title">
					<b>{g.title}</b>
					<span>{gog ? 'Install from GOG' : epic ? 'Install from Epic Games' : 'Download from itch.io'}</span>
				</div>
				<Btn variant="ghost" onClick={closeItchInstall}>
					✕
				</Btn>
			</div>
			<div className="gpe-signin-body">
				{job ? (
					<>
						<div>{downloadText(job)}</div>
						{job.state !== 'installing' && <Btn onClick={() => void cancelDownload(g.appid).then(closeItchInstall)}>Cancel download</Btn>}
					</>
				) : g.launcher && !direct ? (
					<>
						<How g={g} direct={direct} set={setDirect} />
						<div className="gpe-signin-row">
							<Btn variant="primary" onClick={() => (closeItchInstall(), g.launcher!.run())}>
								Open {g.launcher.name}
							</Btn>
						</div>
					</>
				) : !uploads ? (
					<>
						<div className="gpe-signin-ring" />
						<div>Asking {from}…</div>
					</>
				) : (
					<>
						{g.launcher && <How g={g} direct={direct} set={setDirect} />}
						{!epic && (!gog || uploads.length > 1) && uploads.map((u) => (
							<label key={u.id} className="gpe-itch-file">
								<input type="radio" name="gpe-itch-file" checked={pick === u.id} onChange={() => setPick(u.id)} />
								<span>{u.name}</span>
								<small>
									{u.demo ? 'demo · ' : ''}
									{size(u.size)}
								</small>
							</label>
						))}
						{ready && places && (
							<>
								<b style={{ alignSelf: 'stretch', textAlign: 'left', marginTop: 6 }}>Install location</b>
								{kept && (
									<label className="gpe-itch-file" style={{ alignItems: 'flex-start' }}>
										<input type="radio" name="gpe-itch-where" checked={sel === KEPT} disabled={!kept.present} onChange={() => setSel(KEPT)} />
										<span style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
											<b>Its earlier folder</b> · keeps your saved games
											<br />
											{kept.path}
										</span>
										<small>{spaceText(kept)}</small>
									</label>
								)}
								{shown.map((p) => (
									<label key={p.path} className="gpe-itch-file" style={{ alignItems: 'flex-start' }}>
										<input type="radio" name="gpe-itch-where" checked={sel !== KEPT && samePlace(sel, p.path)} disabled={!p.present} onChange={() => setSel(p.path)} />
										<span style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
											{p.path}
											{samePlace(p.path, dflt) ? ' · default' : once && samePlace(p.path, once.path) && !places.some((x) => samePlace(x.path, p.path)) ? ' · this time only' : ''}
										</span>
										<small>{spaceText(p)}</small>
									</label>
								))}
								<div className="gpe-itch-folder">
									<span title={folder} style={{ overflowWrap: 'anywhere' }}>
										{folder ? `Into ${sel === KEPT ? folder : targetOf(folder, g.title, g.store ?? 'itch')}` : 'No folder yet: choose one, or add install locations under Settings > Add games.'}
									</span>
									<Btn variant="ghost" onClick={() => void change()}>
										Another folder…
									</Btn>
								</div>
								{once && sel === once.path && !places.some((x) => samePlace(x.path, once.path)) && (
									<label className="gpe-itch-file">
										<input type="checkbox" checked={keepOnce} onChange={(e) => setKeepOnce(e.target.checked)} />
										<span>Keep it as an install location</span>
									</label>
								)}
								{gone && <div role="alert">That drive is not connected. Connect it, or choose another folder.</div>}
								{!gone && noRoom && (
									<div role="alert">
										Not enough room here: about {size(roomNeeded(want, roomFactor))} is needed{epic ? '' : ' (the download and the installed game)'}, {size(target?.free ?? 0)} free. Choose another folder.
									</div>
								)}
								{problem && <div role="alert">{problem}</div>}
							</>
						)}
						{epic && mod && mod.signedIn && !mod.present && (
							<>
								<div>
									Downloads legendary ({bytesText(mod.size)}, {mod.license}) first
								</div>
								<small style={{ opacity: 0.8 }}>A separate free program that installs Epic games. It comes from its official release page and is checked before it is used.</small>
								<div className="gpe-signin-row">
									<Btn variant="primary" disabled={busy} onClick={() => void getModule()}>
										{modPct !== null ? `Downloading ${modPct}%` : 'Download and continue'}
									</Btn>
								</div>
							</>
						)}
						{why && <div role="alert">{why}</div>}
						<div className="gpe-signin-row">
							{ready && (
								<Btn variant="primary" disabled={!folder || !pick || busy || gone || noRoom || !places} onClick={() => void download()}>
									{busy ? 'Starting…' : gog || epic ? `Install (${size(uploads.find((u) => u.id === pick)?.size ?? 0)})` : 'Download'}
								</Btn>
							)}
							{g.page && (
								<Btn variant="ghost" onClick={(e) => openInBrowser(e, g.page!)}>
									Open game page
								</Btn>
							)}
						</div>
					</>
				)}
			</div>
		</div>
	);
}

export type ItchRemoval = { title: string; folder: string; gog?: boolean; epic?: boolean; run: () => Promise<string | undefined> };

function Remove({ r }: { r: ItchRemoval }) {
	const [busy, setBusy] = useState(false);
	const [why, setWhy] = useState('');
	const go = async () => {
		setBusy(true);
		setWhy('');
		const bad = await r.run().catch((e) => String(e));
		setBusy(false);
		if (bad) setWhy(`Not uninstalled: ${bad}.`);
		else closeItchInstall();
	};
	return (
		<div className="gpe-signin fit" role="dialog" aria-label={`Uninstall ${r.title}`}>
			<div className="gpe-signin-top">
				<div className="gpe-signin-title">
					<b>Uninstall {r.title}</b>
					<span>{r.gog ? 'Installed from GOG' : r.epic ? 'Installed from Epic Games' : 'Downloaded from itch.io'}</span>
				</div>
				<Btn variant="ghost" onClick={closeItchInstall}>
					✕
				</Btn>
			</div>
			<div className="gpe-signin-body">
				<div>{r.gog ? 'GOG’s own uninstaller deletes the game from this folder and keeps your saved games:' : r.epic ? 'The game’s own files are deleted from this folder. Anything else in it, such as saved games, stays:' : 'This folder goes to the Recycle Bin, along with any saves in it:'}</div>
				<div style={{ overflowWrap: 'anywhere', opacity: 0.8 }}>{r.folder}</div>
				<div>The game stays in your library, ready to install again.</div>
				{why && <div role="alert">{why}</div>}
				<div className="gpe-signin-row">
					<Btn variant="primary" disabled={busy} onClick={() => void go()}>
						{busy ? 'Uninstalling…' : 'Uninstall'}
					</Btn>
					<Btn variant="ghost" disabled={busy} onClick={closeItchInstall}>
						Cancel
					</Btn>
				</div>
			</div>
		</div>
	);
}

let host: HTMLElement | null = null;
let root: Root | null = null;
let keys: ((e: KeyboardEvent) => void) | null = null;

export function closeItchInstall() {
	const h = host;
	const r = root;
	if (!h) return;
	if (keys) h.ownerDocument.removeEventListener('keydown', keys, true);
	keys = null;
	host = null;
	root = null;
	try {
		r?.unmount();
	} catch {
		/* already gone */
	}
	h.remove();
}

export const openItchInstall = (g: ItchGame): void => open(<Dialog g={g} />);
export const openItchRemoval = (r: ItchRemoval): void => open(<Remove r={r} />);

function open(dialog: React.ReactElement) {
	closeItchInstall();
	const doc = getLibraryDocument();
	ensureStyles(doc);
	const h = doc.createElement('div');
	h.className = 'gpe-emu-page-host gpe-signin-host';
	// only a click on the dimmed page around the card: React handles its events on this same element, so stopPropagation cannot help
	h.addEventListener('click', (e) => {
		if (e.target === h) closeItchInstall();
	});
	doc.body.appendChild(h);
	host = h;
	keys = (e) => {
		if (e.key === 'Escape') {
			e.stopPropagation();
			closeItchInstall();
		}
	};
	doc.addEventListener('keydown', keys, true);
	root = createRoot(h);
	root.render(dialog);
}

// not on a replay of the open page: that happens by itself when the match of a game just added comes in
onNavigate((_appid, { refresh }) => {
	if (!refresh) closeItchInstall();
});

(globalThis as any).__gpeItch = { open: openItchInstall, close: closeItchInstall, jobs: () => [...jobs], poll };
