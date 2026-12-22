import { asJson } from '../bridge';
import { goQuietly } from '../pageWatcher';

declare const backend: any;
const sc = (): any => (globalThis as any).SteamClient;
const g = (): any => globalThis as any;
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** The only shortcut a run ever makes: this name, never launched, removed at the end (and at the next start if the run did not finish). */
export const THROWAWAY = '__gpe_diag__';
let runActive = false;
export const setRunActive = (v: boolean): void => {
	runActive = v;
};
export const isRunActive = (): boolean => runActive;

const quote = (p: string): string => `"${p.replace(/\//g, '\\')}"`;

export async function makeThrowaway(runid: string, dir: string, exe: string): Promise<number | null> {
	try {
		const appid = Number(await sc().Apps.AddShortcut(`${THROWAWAY} ${runid}`, quote(exe), quote(dir), '')) >>> 0;
		if (!appid) return null;
		await backend.diag_mark(JSON.stringify([appid])); // before anything else: a crash from here on is cleaned up by the next start
		for (let i = 0; i < 20 && !overview(appid); i++) await wait(150);
		sc().Apps.SetShortcutName?.(appid, `${THROWAWAY} ${runid}`); // AddShortcut names it after the exe ("diag")
		return appid;
	} catch (e) {
		console.warn('[GamePageEnhancer] diagnostics: could not make the test shortcut: ' + String(e));
		return null;
	}
}

const overview = (appid: number): any => g().appStore?.GetAppOverviewByAppID?.(appid);

/** Removes the throwaway shortcut and what a visit may have left for it. Only ever touches an app whose name is ours. Resolves true when it is gone. */
export async function removeThrowaway(appid: number): Promise<boolean> {
	const o = overview(appid);
	if (!o) return true;
	if (!/^(__gpe_diag__|diag$)/.test(String(o.display_name ?? ''))) return false; // not ours (the id was reused): never touch it
	const forget = async (): Promise<void> => {
		try {
			await backend.set_override(appid, null as any, null as any);
			await backend.store_forget(String(appid));
			await backend.import_forget_traces(appid); // its date added, its measured size, its play time
		} catch {
			/* nothing was stored */
		}
	};
	await forget();
	try {
		sc().Apps.RemoveShortcut(appid);
	} catch (e) {
		console.warn('[GamePageEnhancer] diagnostics: RemoveShortcut threw: ' + String(e));
	}
	for (let i = 0; i < 30 && overview(appid); i++) await wait(200);
	await forget(); // what Steam's removal event wrote on the way out
	return !overview(appid);
}

/** Puts the page back where the run found it. */
export async function restorePage(path: string): Promise<void> {
	const now = String(g().MainWindowBrowserManager?.m_lastLocation?.pathname ?? '');
	if (path && now !== path) {
		try {
			goQuietly(path);
		} catch (e) {
			console.warn('[GamePageEnhancer] diagnostics: could not go back to the page: ' + String(e));
		}
		await wait(400);
	}
}

/** Start-up janitor: a run that did not finish (Steam closed, UI reloaded, crash) left a marker; this removes its shortcut and folder. */
export async function janitor(): Promise<string> {
	if (runActive) return 'a run is going';
	let a: any;
	try {
		a = asJson<any>(await backend.diag_stale());
	} catch {
		return 'backend not ready';
	}
	if (!a?.runid) return 'nothing to clean';
	// the library must be loaded, else "not found" would only mean "not loaded yet" and the shortcut would be forgotten
	for (let i = 0; i < 60 && !(g().appStore?.allApps?.length > 0); i++) await wait(1000);
	if (!(g().appStore?.allApps?.length > 0)) return 'library not loaded: tried again at the next start';
	let gone = true;
	for (const id of a.appids ?? []) gone = (await removeThrowaway(Number(id))) && gone;
	const r = asJson<any>(await backend.diag_cleanup(false));
	console.warn(`[GamePageEnhancer] diagnostics: cleaned up after a run that did not finish (shortcut ${gone ? 'removed' : 'NOT removed'}, folders ${r?.ok ? 'removed' : 'not all removed'})`);
	return gone && r?.ok ? 'cleaned' : 'left something';
}

export function startDiagJanitor(): void {
	setTimeout((): void => void janitor().catch(() => null), 12_000);
}
