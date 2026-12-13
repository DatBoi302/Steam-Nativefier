import { asJson } from './bridge';
import { downloadRelease, steamlessDownload } from './emulators';
import { OWN_TOAST_KEY } from './fullscreenToasts';
import { MODULE_NAMES, type ModuleId } from './moduleNames';
import { installStart, installState } from './stylizer';

/**
 * First run after the Windows installer (installer/ in the repo). The installer leaves `install_request.json` in the data
 * folder naming the modules the user ticked; this installs them with the same code the Modules card uses and reports through
 * Steam's own toasts. Modules that fail (offline, no release yet) stay in the request for the next start (backend/firstrun.lua
 * gives up after a few tries). No request = nothing happens, so an ordinary start costs one backend call.
 */

type Id = ModuleId;
const NAMES = MODULE_NAMES;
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
	// a late answer (the backend was busy) may still have started the worker: only a worker that is not running is a failure
	if (!s.ok && !RUNNING.has((await installState()).phase)) return s.error ?? 'Could not start the download.';
	const end = Date.now() + 120 * 60_000; // the package is ~400 MB (all models ship with it): slow connections need time
	let idle = 0;
	while (Date.now() < end) {
		await sleep(3000);
		const st = await installState();
		if (st.phase === 'done') return null;
		if (st.phase === 'error') return st.error ?? 'The installation failed.';
		// 'idle' is also what an unanswered poll reports (busy backend): give it a few minutes before calling it a failure
		if (st.phase === 'idle' && ++idle > 20) return 'The installation did not start.';
		if (st.phase !== 'idle') idle = 0;
	}
	return 'The installation took too long.';
}

const RUNNING = new Set(['download', 'verify', 'unpack', 'install', 'done']);
/** Errors that mean "the backend did not answer in time" (it runs one call at a time, and the first start after installing keeps it busy). */
const BUSY = /did not answer|timed? ?out|time ?limit|rpc|ipc/i;

async function installedNow(id: Id): Promise<boolean> {
	try {
		const l = asJson<{ modules?: { id: string; installed: boolean }[] }>(await backend.modules_list());
		return !!l.modules?.some((m) => m.id === id && m.installed);
	} catch {
		return false;
	}
}

async function installOnce(id: Id): Promise<string | null> {
	if (id === 'stylizer') return installStylizer();
	const r = id === 'gbe' ? await downloadRelease() : await steamlessDownload();
	return r.ok ? null : r.error ?? 'Download failed.';
}

/** Installs one module. A call answered too late is checked (it may have finished anyway) and tried again twice, a minute apart, before it counts as failed. */
async function installOne(id: Id): Promise<string | null> {
	for (let attempt = 1; ; attempt++) {
		let err: string | null;
		try {
			err = await installOnce(id);
		} catch (e) {
			err = String((e as Error)?.message ?? e);
		}
		if (!err) return null;
		await sleep(5000);
		if (await installedNow(id)) return null;
		if (!BUSY.test(err) || attempt >= 3) return err;
		console.warn(`[GamePageEnhancer] first run: ${id} got no answer in time (try ${attempt}), trying again in a minute`);
		await sleep(60_000);
	}
}

let started = false;
let active = false;

/**
 * True from Steam's start until the first run is over (or found nothing to do). The backend answers one call at a time, so the update check waits
 * for this: its manifest look-ups landing in the middle of the module downloads made both installs time out on a fresh PC (2026-12-12).
 */
export const firstRunActive = () => active;

/** Runs `fn` once the first run is over (at once when it is): for the start-up background work that would compete with it for the backend. */
export function afterFirstRun(fn: () => void) {
	if (!active) return fn();
	setTimeout(() => afterFirstRun(fn), 30_000);
}

export function startFirstRun() {
	if (started) return;
	started = true;
	active = true;
	setTimeout((): void => {
		runFirstRun()
			.catch((e) => console.warn('[GamePageEnhancer] first run', e))
			.finally(() => (active = false));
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
