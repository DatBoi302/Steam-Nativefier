import { PLUGIN_VERSION } from './appversion';
import { OWN_TOAST_KEY } from './fullscreenToasts';

/**
 * Two copies of the plugin file in the plugins folder: the release download ("dev.hudock.gamepageenhancer-0.3.9.star") put there by hand, then an
 * update or the installer beside it. The next Steam start then hangs before any window opens (reproduced 2026-12-20), so the repair has to happen
 * while Steam still runs: right after an update, when the plugin starts, and every minute for a file put there by hand. A lone copy under
 * another name gets the real name, so the next update replaces it. It must not need our backend, which may be the old copy's. It uses Millennium's own plugin list (real path and version of every copy) and
 * Steam's own MoveFile: the newest copy keeps the real name, the others go to the plugin's data folder. Nothing is deleted.
 */
const ID = 'dev.hudock.gamepageenhancer';
export type Copy = { path: string; version: string };

const isMain = (c: Copy): boolean => c.path.toLowerCase().endsWith(`/${ID}.star`);

function compare(a: string, b: string): number {
	const x = a.split('.').map(Number);
	const y = b.split('.').map(Number);
	for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
	return 0;
}

/** Which copy stays (the newest; of two equal ones the one with the real name) and which go. Null = one copy under the real name. */
export function planCopies(copies: Copy[]): { keep: Copy; away: Copy[] } | null {
	if (!copies.length || (copies.length === 1 && isMain(copies[0]))) return null;
	const keep = [...copies].sort((a, b) => compare(b.version, a.version) || Number(isMain(b)) - Number(isMain(a)))[0];
	return { keep, away: copies.filter((c) => c !== keep) };
}

async function findCopies(): Promise<Copy[]> {
	const raw = await (globalThis as any).Millennium.callServerMethod('core', 'Core_FindAllPlugins', {});
	const list = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { path?: string; data?: { name?: string; version?: string } }[];
	return list
		.filter((p) => p.data?.name === ID && /\.star$/i.test(p.path ?? ''))
		.map((p) => ({ path: String(p.path).replace(/\\/g, '/'), version: String(p.data?.version ?? '0') }));
}

export async function copyProblem(): Promise<string | null> {
	const c = await findCopies();
	return c.length > 1 ? c.map((x) => `${x.path.split('/').pop()} (${x.version})`).join(' and ') : null;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Moves the extra copies away. True = one copy is left, under the real name. */
export async function repairCopies(): Promise<boolean> {
	const plan = planCopies(await findCopies());
	if (!plan) return true;
	const dir = plan.keep.path.slice(0, plan.keep.path.lastIndexOf('/'));
	const move = (from: string, to: string): Promise<unknown> => Promise.resolve((SteamClient as any).System.MoveFile(from, to));
	for (const c of plan.away) await move(c.path, `${dir}/${ID}/${c.path.split('/').pop()}.${Date.now()}.old`);
	// only once the old file has left the real name: if that failed, the newest copy stays where it is
	if (!isMain(plan.keep) && !(await findCopies()).some(isMain)) await move(plan.keep.path, `${dir}/${ID}.star`);
	await wait(500);
	const left = await findCopies();
	return left.length === 1 && isMain(left[0]);
}

let busy = false;
const trace: string[] = [];
let timer: ReturnType<typeof setInterval> | undefined;
export function startCopyCheck(): void {
	clearInterval(timer);
	timer = setInterval((): void => void check(), 60_000);
	// Millennium does not answer while the plugins are still starting (a call then can stay open for good): asked a few times
	for (const ms of [2000, 8000, 20_000, 45_000]) setTimeout((): void => void check(), ms);
}

async function check(): Promise<void> {
	const why = await copyProblem().catch((e) => (trace.push(String(e)), null));
	trace.push(`check: ${why}`);
	if (!why) return void repairCopies().catch(() => false); // a lone copy under another name: renamed quietly
	if (busy) return;
	busy = true; // repaired and said once
	clearInterval(timer);
	console.warn(`[GamePageEnhancer] two copies of the plugin: ${why}; this window is ${PLUGIN_VERSION}`);
	let ok = false;
	// a copy Millennium is still loading cannot be moved yet
	for (let i = 0; i < 8 && !ok; i++) {
		if (i) await wait(5000);
		ok = await repairCopies().catch((e) => ((trace.push(String(e)), false)));
		trace.push(`try ${i}: ${ok}`);
	}
	for (let i = 0; i < 30 && !(globalThis as any).__TOASTER_INSTANCE; i++) await wait(2000);
	(globalThis as any).__TOASTER_INSTANCE?.toast({
		title: ok ? 'Steam Nativefier repaired itself' : 'Steam Nativefier is installed twice',
		body: ok ? 'Two copies were installed. The extra one is put away, your settings are safe.' : 'Before you restart Steam, run the newest installer from GitHub: it keeps one copy and all your settings.',
		duration: 20_000,
		showNewIndicator: false,
		[OWN_TOAST_KEY]: true,
	});
}

(globalThis as any).__gpeCopies = { find: findCopies, problem: copyProblem, repair: repairCopies, start: startCopyCheck, trace };
