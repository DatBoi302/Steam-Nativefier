import { asJson } from './bridge';
import { downloadRelease, steamlessDownload } from './emulators';
import { OWN_TOAST_KEY } from './fullscreenToasts';
import { installStart, installState } from './stylizer';

/**
 * First run after the Windows installer (installer/ in the repo). The installer leaves `install_request.json` in the data
 * folder naming the modules the user ticked; this installs them with the same code the Modules card uses and reports through
 * Steam's own toasts. Modules that fail (offline, no release yet) stay in the request for the next start (backend/firstrun.lua
 * gives up after a few tries). No request = nothing happens, so an ordinary start costs one backend call.
 */

type Id = 'stylizer' | 'gbe' | 'steamless';
const NAMES: Record<Id, string> = { stylizer: 'Stylizer', gbe: 'Goldberg emulator', steamless: 'Steamless' };
type Toaster = { toast: (data: Record<string, unknown>) => unknown };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const getToaster = (): Toaster | undefined => (globalThis as any).__TOASTER_INSTANCE;

async function toast(title: string, body: string, duration = 8000) {
	for (let i = 0; i < 30 && !getToaster(); i++) await sleep(2000); // Steam's toaster appears a little after start
	getToaster()?.toast({ title, body, duration, showNewIndicator: false, [OWN_TOAST_KEY]: true });
}

/** Installs the Stylizer through the same worker the settings card uses and waits for it to end. */
async function installStylizer(): Promise<string | null> {
	const s = await installStart('url');
	if (!s.ok) return s.error ?? 'Could not start the download.';
	const end = Date.now() + 40 * 60_000;
	while (Date.now() < end) {
		await sleep(3000);
		const st = await installState();
		if (st.phase === 'done') return null;
		if (st.phase === 'error') return st.error ?? 'The installation failed.';
		if (st.phase === 'idle') return 'The installation did not start.';
	}
	return 'The installation took too long.';
}

async function installOne(id: Id): Promise<string | null> {
	if (id === 'stylizer') return installStylizer();
	const r = id === 'gbe' ? await downloadRelease() : await steamlessDownload();
	return r.ok ? null : r.error ?? 'Download failed.';
}

let started = false;

export function startFirstRun() {
	if (started) return;
	started = true;
	setTimeout((): void => {
		runFirstRun().catch((e) => console.warn('[GamePageEnhancer] first run', e));
	}, 20_000); // after the library is up
}

async function runFirstRun() {
	const pending = asJson<{ ok: boolean; modules: Id[] }>(await (backend as any).firstrun_pending());
	if (!pending.ok || !pending.modules.length) return;

	// skip what is already there (a reinstall over an existing setup)
	const have = new Set<string>();
	try {
		const l = asJson<{ modules?: { id: string; installed: boolean }[] }>(await backend.modules_list());
		for (const m of l.modules ?? []) if (m.installed) have.add(m.id);
	} catch {
		/* unknown: try them all */
	}
	const todo = pending.modules.filter((id) => !have.has(id));

	const failed: Id[] = [];
	if (todo.length) {
		await toast('Steam Nativefier', `Installing ${todo.map((i) => NAMES[i]).join(', ')}. This runs in the background; you can keep using Steam.`);
		for (const id of todo) {
			let err: string | null;
			try {
				err = await installOne(id);
			} catch (e) {
				err = String(e);
			}
			if (err) {
				failed.push(id);
				await toast(`${NAMES[id]} was not installed`, `${err} It will be tried again next time Steam starts, or install it from Settings → Modules.`, 12000);
			} else {
				await toast(`${NAMES[id]} installed`, 'Ready to use.');
			}
		}
	}
	await (backend as any).firstrun_finish(JSON.stringify(failed));
}
