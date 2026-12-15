import { useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { pickFolder } from './backupFolder';
import { asJson } from './bridge';
import { ensureStyles, getLibraryDocument } from './dom';
import { setStoreDownloads } from './libraryList';
import { openInBrowser } from './openLink';
import { onNavigate } from './pageWatcher';
import { getDownloadFolder, getImportFolders } from './prefs';
import { resolveSteamId3 } from './steamUser';
import { Btn } from './ui';

/**
 * Install for an itch.io game that is not on this PC: which file, into which folder, then the download (backend itch.lua runs it in a
 * helper of its own). While it runs, the game shows Steam's own "Downloading" state; its button opens this dialog again (to cancel).
 */

export type ItchGame = { appid: number; game: string; title: string; page?: string };
export type ItchResult = { state: 'done' | 'error' | 'cancelled'; folder?: string; exe?: string; error?: string };
type Upload = { id: string; name: string; size: number; demo: boolean };
type Job = { state: string; done: number; total: number; title?: string; game?: string; folder?: string; exe?: string; error?: string };

const jobs = new Map<number, Job>();
const listeners = new Set<() => void>();
let onResult: (appid: number, r: ItchResult) => Promise<void> = async (): Promise<void> => {};
let timer: ReturnType<typeof setInterval> | undefined;

export const downloadOf = (appid?: number) => (appid ? jobs.get(appid >>> 0) : undefined);
export const downloadText = (j: Job) =>
	j.state === 'unpacking' ? 'Unpacking…' : j.total ? `Downloading ${Math.floor((j.done / j.total) * 100)}%` : 'Downloading…';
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
			if (j.state === 'downloading' || j.state === 'unpacking') jobs.set(id, j);
			else finished.push([id, j]);
		}
		setStoreDownloads(new Map([...jobs].map(([id, j]) => [id, j.total ? Math.floor((j.done / j.total) * 100) : 0])));
		for (const [id, j] of finished) {
			await backend.itch_clear(id);
			await onResult(id, { state: j.state as ItchResult['state'], folder: j.folder, exe: j.exe, error: j.error });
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
const WHY: Record<string, string> = {
	signedOut: 'Sign in to itch.io under Settings > Add games first.',
	notOwned: 'This itch.io account does not own the game.',
	offline: 'itch.io could not be reached.',
};

/** The folder a download goes to, as the backend makes it (itch.lua `start` and `safe_name`). */
function targetOf(root: string, title: string): string {
	const r = root.replace(/[\\/]+$/, '');
	const name = title.replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s.]+/, '').slice(0, 80).replace(/[\s.]+$/, '');
	return `${/\\itch\.io$/i.test(r) ? r : r + '\\Itch.io'}\\${name}`;
}

function Dialog({ g }: { g: ItchGame }) {
	const [uploads, setUploads] = useState<Upload[] | null>(null);
	const [why, setWhy] = useState('');
	const [pick, setPick] = useState('');
	// preselected from Settings > Add games; a change here is for this install only
	const [folder, setFolder] = useState(getDownloadFolder);
	const [busy, setBusy] = useState(false);
	const [, tick] = useState(0);
	const job = downloadOf(g.appid);

	useEffect(() => onDownloads(() => tick((n) => n + 1)), []);
	useEffect(() => {
		void (async () => {
			const r = asJson<{ ok: boolean; reason?: string; uploads?: Upload[] }>(await backend.itch_uploads(g.game));
			const list = Array.isArray(r.uploads) ? r.uploads : [];
			setUploads(list);
			setPick(list[0]?.id ?? '');
			if (!r.ok) setWhy(WHY[r.reason ?? ''] ?? 'itch.io did not list the files.');
			else if (!list.length) setWhy('itch.io offers no Windows download for this game here (browser game, other systems, or hosted elsewhere).');
		})();
		if (!getDownloadFolder()) void autoDownloadFolder().then((p) => setFolder((f) => f || p));
	}, []);

	const download = async () => {
		setBusy(true);
		setWhy('');
		const r = asJson<{ ok: boolean; error?: string }>(await backend.itch_download(g.appid, g.game, pick, g.title, folder));
		setBusy(false);
		if (!r.ok) return setWhy(r.error ? (WHY[r.error] ?? r.error) : 'The download did not start.');
		watch();
		closeItchInstall();
	};
	const change = async () => {
		const p = await pickFolder('Where this game is downloaded', folder);
		if (p) setFolder(p.replace(/[\\/]+$/, ''));
	};
	const ready = !job && !!uploads?.length;

	return (
		<div className="gpe-signin fit" role="dialog" aria-label={`Install ${g.title}`}>
			<div className="gpe-signin-top">
				<div className="gpe-signin-title">
					<b>{g.title}</b>
					<span>Download from itch.io</span>
				</div>
				<Btn variant="ghost" onClick={closeItchInstall}>
					✕
				</Btn>
			</div>
			<div className="gpe-signin-body">
				{job ? (
					<>
						<div>{downloadText(job)}</div>
						<Btn onClick={() => void cancelDownload(g.appid).then(closeItchInstall)}>Cancel download</Btn>
					</>
				) : !uploads ? (
					<>
						<div className="gpe-signin-ring" />
						<div>Asking itch.io…</div>
					</>
				) : (
					<>
						{uploads.map((u) => (
							<label key={u.id} className="gpe-itch-file">
								<input type="radio" name="gpe-itch-file" checked={pick === u.id} onChange={() => setPick(u.id)} />
								<span>{u.name}</span>
								<small>
									{u.demo ? 'demo · ' : ''}
									{size(u.size)}
								</small>
							</label>
						))}
						{ready && (
							<div className="gpe-itch-folder">
								<span title={folder && targetOf(folder, g.title)}>{folder ? `Into ${targetOf(folder, g.title)}` : 'No folder chosen'}</span>
								<Btn variant="ghost" onClick={() => void change()}>
									Change…
								</Btn>
							</div>
						)}
						{why && <div role="alert">{why}</div>}
						<div className="gpe-signin-row">
							{ready && (
								<Btn variant="primary" disabled={!folder || !pick || busy} onClick={() => void download()}>
									{busy ? 'Starting…' : 'Download'}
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

export type ItchRemoval = { title: string; folder: string; run: () => Promise<string | undefined> };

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
					<span>Downloaded from itch.io</span>
				</div>
				<Btn variant="ghost" onClick={closeItchInstall}>
					✕
				</Btn>
			</div>
			<div className="gpe-signin-body">
				<div>This folder goes to the Recycle Bin, along with any saves in it:</div>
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
