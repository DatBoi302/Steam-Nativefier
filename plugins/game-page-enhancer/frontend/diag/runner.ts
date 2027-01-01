import { breaks } from './breaks';
import { asJson } from '../bridge';
import { PLUGIN_VERSION } from '../appversion';
import { getCurrentPath } from '../pageWatcher';
import { resolveSteamId3 } from '../steamUser';
import { callStats, PROBE, ringLines, ringSince, trailSteps } from './ring';
import { seenGames } from './trail';
import { keepRun } from './last';
import { fingerprint, issueUrl, reportJson, summary, count, type Meta } from './report';
import { THROWAWAY, janitor, makeThrowaway, removeThrowaway, restorePage, setRunActive, isRunActive } from './sandbox';
import type { Check, Ctx, LogLine, Out, Result } from './types';

declare const backend: any;
const g = (): any => globalThis as any;
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Every check is one small entry in `checks/*.ts`; adding a check never touches this file. */
export const CHECKS: Check[] = [];
export const register = (...c: Check[]): void => void CHECKS.push(...c);

export type Phase = 'ready' | 'running' | 'cleaning' | 'done';
export interface Progress {
	phase: Phase;
	done: number;
	total: number;
	group: string;
	last: Out[];
}
export interface RunResult {
	refused?: string;
	cancelled?: boolean;
	zip?: { path: string; name: string; bytes: number; folder?: boolean };
	error?: string;
	summaryText?: string;
	issue?: string;
	files?: string[];
	counts?: Record<string, number>;
	out?: Out[];
}
export const control = { cancel: false };
/** The results of the newest run in this session (the same array fills while a run goes on). */
export const lastRun: { out: Out[] } = { out: [] };

/** When this is over, the checks that did not run are listed as not run; the ones marked `always` still run. */
const BUDGET_MS = { user: 5 * 60_000, full: 8 * 60_000 };

/** Why a run must not start now, or null. */
export async function refuseReason(): Promise<string | null> {
	if (isRunActive()) return 'A run is already going.';
	// 2 = software (Wallpaper Engine runs all day), 4 = tool
	if (breaks.fake === 'game' || (g().SteamUIStore?.RunningApps ?? []).some((a: any) => a.app_type !== 2 && a.app_type !== 4)) return 'A game is running. Close it first: the run flips through game pages.';
	try {
		const dl = await new Promise<any>((res) => {
			let u: any;
			const t = setTimeout(() => (u?.unregister?.(), res(null)), 1200);
			u = g().SteamClient?.Downloads?.RegisterForDownloadOverview?.((ov: any) => (clearTimeout(t), u?.unregister?.(), res(ov)));
			if (!u) (clearTimeout(t), res(null));
		});
		if (breaks.fake === 'download') return 'Steam is downloading or updating. Try again when it is done.';
		if (dl && ((dl.update_state && dl.update_state !== 'None') || dl.update_network_bytes_per_second > 0)) return 'Steam is downloading or updating. Try again when it is done.';
	} catch {
		/* cannot tell: not a reason to refuse */
	}
	try {
		const r = asJson<any>(await backend.vhs_render_poll());
		if (breaks.fake === 'render' || (r && r.total > 0 && !r.finished)) return 'A cover render is going. Try again when it is done.';
	} catch {
		/* no Stylizer */
	}
	return null;
}

const rand8 = (): string => Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, '0')).join('');

async function runOne(c: Check, ctx: Ctx): Promise<Out> {
	const t0 = Date.now();
	let r: Result;
	try {
		r = await Promise.race([Promise.resolve(c.run(ctx)), wait(c.limitMs ?? 10_000).then((): Result => ({ status: 'F', detail: `no answer within ${(c.limitMs ?? 10_000) / 1000} s`, hint: `checks/ ${c.id}: the check hung or the feature it tests did not answer` }))]);
	} catch (e) {
		r = { status: 'F', detail: 'the check itself threw: ' + String((e as any)?.message ?? e), hint: `diag/checks, entry ${c.id}` };
	}
	return { id: c.id, group: c.group, title: c.title, at: t0, ms: Date.now() - t0, ...r };
}

/** Both halves' log lines since `t`, oldest first, without what the checks provoked. */
export async function logSince(t: number, provoked: Array<[number, number]> = []): Promise<LogLine[]> {
	if (breaks.deaf) return [];
	const back = (asJson<any>(await backend.diag_log_since(Math.floor(t / 1000), 600))?.lines ?? []) as Array<{ t: number; level: LogLine['level']; text: string }>;
	const all: LogLine[] = [
		...back.map((l) => ({ t: l.t * 1000, from: 'backend' as const, level: l.level, text: l.text })),
		...ringSince(t).filter((l) => l.kind !== 'other').map((l) => ({ t: l.t, from: 'window' as const, level: l.kind === 'uncaught' || l.kind === 'error' ? ('error' as const) : ('warn' as const), text: l.text })),
	];
	return all.filter((l) => !provoked.some(([a, b]) => (l.from === 'backend' ? l.t >= Math.floor(a / 1000) * 1000 : l.t >= a) && l.t <= b)).sort((x, y) => x.t - y.t);
}

/** What happened, in order: pages and buttons, then what went wrong between them. */
async function timeline(until: number): Promise<string[]> {
	const bad = (await logSince(0)).filter((l) => l.level !== 'info' && !l.text.includes(PROBE));
	const others = ringLines().filter((l) => l.kind === 'other');
	return [
		...trailSteps().map((s) => ({ t: s.t, text: `         ${s.text}` })),
		...bad.map((l) => ({ t: l.t, text: `${l.level === 'error' ? 'ERROR   ' : 'warning '} ${l.from}: ${l.text}` })),
		...others.map((l) => ({ t: l.t, text: `other    ${l.text}` })),
	]
		.filter((x) => x.t < until)
		.sort((x, y) => x.t - y.t)
		.map((x) => `${new Date(x.t).toISOString().slice(11, 19)}Z ${x.text}`);
}

/** The whole run. Never throws; every path out cleans up, then writes the report. `screen`: only the checks that open a real window, or only the others. */
export async function runDiagnostics(onProgress: (p: Progress) => void, full = false, screen?: boolean): Promise<RunResult> {
	const why = await refuseReason();
	if (why) return { refused: why };
	control.cancel = false;
	setRunActive(true);
	g().__gpeDiagRunning = true;
	const list = CHECKS.filter((c) => (full || !c.dev) && (screen === undefined || !!c.screen === screen));
	const notRun: string[] = [];
	const provoked: Array<[number, number]> = [];
	const runid = rand8();
	const startedAt = Date.now();
	const startPath = getCurrentPath() || String(g().MainWindowBrowserManager?.m_lastLocation?.pathname ?? '');
	const out: Out[] = [];
	lastRun.out = out; // the live picture beside Developer reads this while the run goes on
	const extra: Record<string, string> = {};
	let throwaway: number | null | undefined;
	let sandbox: any = null;
	let envCache: Promise<any> | undefined;
	let samples: Promise<Record<string, number | undefined>> | undefined;
	let id3: string | null = null;
	const prog = (phase: Phase, group = ''): void => onProgress({ phase, done: out.length, total: list.length, group, last: out.slice(-5) });
	try {
		id3 = await resolveSteamId3();
		let b = asJson<any>(await backend.diag_begin(runid, id3 ?? ''));
		if (b?.busy) {
			setRunActive(false);
			await janitor();
			setRunActive(true);
			b = asJson<any>(await backend.diag_begin(runid, id3 ?? ''));
		}
		if (!b?.ok) g().__gpeDiagRunning = false;
		if (!b?.ok) return setRunActive(false), { error: b?.error ?? 'Could not start (the plugin folder is not writable?).' };
		sandbox = b;
		const ctx: Ctx = {
			runid,
			// a PC where PowerShell hangs or is blocked: the checks say so once instead of each waiting for it
			env: () => (envCache ??= Promise.race([backend.diag_env().then((x: any) => asJson<any>(x)), wait(35_000).then(() => ({ ps: false, timed_out: true }))])),
			throwaway: async () => (throwaway === undefined ? (throwaway = await makeThrowaway(runid, sandbox.dir, sandbox.exe)) : throwaway),
			samples: () => (samples ??= pickSamples(ctx)),
			log: (t) => logSince(t, provoked),
			full,
			results: new Map(),
			shared: { runStartedAt: startedAt, startPath },
			cancelled: () => control.cancel,
		};
		for (const c of list) {
			if (control.cancel || (!c.always && (breaks.slow || Date.now() - startedAt > BUDGET_MS[full ? 'full' : 'user']))) {
				notRun.push(c.id);
				continue;
			}
			prog('running', c.group);
			const t0 = Date.now();
			const o = await runOne(c, ctx);
			if (c.provokes) provoked.push([t0, Date.now()]);
			if (o.files) Object.assign(extra, o.files);
			delete o.files;
			ctx.results.set(o.id, o);
			out.push(o);
		}
	} catch (e) {
		console.warn('[GamePageEnhancer] diagnostics run failed: ' + String(e));
		return await finish({ error: 'The run stopped: ' + String((e as any)?.message ?? e) });
	}
	return await finish({});

	async function finish(early: Partial<RunResult>): Promise<RunResult> {
		prog('cleaning');
		let left: string[] = [];
		if (throwaway) {
			if (!(await removeThrowaway(throwaway))) left.push(`the test shortcut “${THROWAWAY} ${runid}” (remove it from your library by hand)`);
		}
		for (const f of (g().__gpeDiagCleanup ?? []) as Array<() => void>) {
			try {
				f();
			} catch {
				/* a hook that cannot be undone twice */
			}
		}
		g().__gpeDiagCleanup = [];
		await restorePage(startPath);
		try {
			const r = asJson<any>(await backend.diag_cleanup(true));
			left = left.concat(r?.left ?? []);
		} catch (e) {
			left.push('backend cleanup did not answer: ' + String(e));
		}
		const env = await (envCache ?? Promise.resolve(null)).catch(() => null);
		const lang = String(g().LocalizationManager?.GetCurrentLanguage?.() ?? out.find((x) => x.id === 'env.lang')?.data?.steam ?? '?');
		const steam = String(out.find((x) => x.id === 'env.versions')?.data?.steam ?? '?');
		const windows = String(out.find((x) => x.id === 'env.versions')?.data?.windows ?? '?');
		const dpr = Math.round((g().devicePixelRatio ?? 1) * 100) / 100;
		const meta: Meta = { runid, plugin: PLUGIN_VERSION, steam, windows, lang, dpr, fingerprint: fingerprint(steam, windows, lang, Math.round(dpr * 4) / 4, PLUGIN_VERSION), startedAt, durationMs: Date.now() - startedAt, cancelled: control.cancel, notRun, full, cleanup: { ok: left.length === 0, left } };
		const files: Record<string, string> = { ...extra };
		const before = await timeline(startedAt).catch((e) => ['the timeline could not be read: ' + String(e)]);
		files['summary.md'] = summary(meta, out, before);
		files['report.json'] = reportJson(meta, out, null);
		files['log/run.log'] = out.map((x) => `${x.id}\t${x.status}\t${x.ms} ms\t${x.detail ?? ''}`).join('\n');
		files['log/timeline.log'] = before.join('\n') || 'none (nothing was done or went wrong in this session before the run)';
		const calls = Object.entries(callStats()).map(([name, c]) => ({ name, n: c.n, failed: c.failed, avg_ms: Math.round(c.total / c.n), max_ms: c.max }));
		files['data/calls.json'] = JSON.stringify(calls.sort((x, y) => y.failed - x.failed || y.max_ms - x.max_ms).slice(0, 25), null, 1);
		if (env?.health) files['data/data-folder.json'] = JSON.stringify(env.health, null, 1);
		if (!early.error && !control.cancel) keepRun(out, screen !== undefined);
		let res: RunResult = { ...early, cancelled: control.cancel, out, counts: count(out) };
		if (!early.error) {
			try {
				const w = asJson<any>(await backend.diag_write(JSON.stringify(files), PLUGIN_VERSION, JSON.stringify(gameNames())));
				if (w?.path) res.zip = { path: w.path, name: w.name ?? w.path.split('/').pop(), bytes: w.bytes ?? 0, folder: !!w.folder };
				res.files = Object.keys(files).sort();
				if (w?.dropped?.length) res.files = res.files.filter((f) => !w.dropped.includes(f));
				if (!w?.ok) res.error = w?.error ?? 'The report could not be written.';
				res.summaryText = files['summary.md'];
				res.issue = issueUrl(meta, out);
			} catch (e) {
				res.error = 'The report could not be written: ' + String(e);
			}
		}
		if (left.length === 0) {
			try {
				await backend.diag_cleanup(false);
			} catch {
				/* the next start's janitor does it */
			}
		} // else the marker stays: the next start (or the "Remove it" button) tries again
		setRunActive(false);
		g().__gpeDiagRunning = false;
		prog('done');
		return res;
	}
}

/** Every name in the library, longest first: the report writer replaces them (a store address or a file name can carry one). */
function gameNames(): string[] {
	const names = new Set<string>();
	for (const a of (g().appStore?.allApps ?? []) as any[]) {
		const n = String(a.display_name ?? '').trim();
		if (n.length >= 5 && !n.startsWith(THROWAWAY)) names.add(n);
	}
	return [...names].sort((a, b) => b.length - a.length).slice(0, 6000);
}

/** Other pages worth opening, found read-only: a non-Steam game, a store game of ours, a real Steam game. */
export async function pickSamples(ctx: Ctx): Promise<Record<string, number | undefined>> {
	// the games the user was just looking at come first: a report is mostly about one of them
	const recent = seenGames().reverse();
	const place = (a: any): number => (recent.indexOf(a.appid) + 1 || 1e6);
	const apps: any[] = [...(g().appStore?.allApps ?? [])].sort((a, b) => place(a) - place(b));
	const mine = (await ctx.throwaway()) ?? -1;
	const isShortcut = (a: any): boolean => !!a.BIsModOrShortcut?.() && a.appid !== mine && !String(a.display_name ?? '').startsWith(THROWAWAY);
	const nonSteam = apps.find((a) => isShortcut(a) && a.app_type === 1073741824);
	const byStore: Record<string, number | undefined> = {};
	let anyStore: number | undefined;
	try {
		const rec = asJson<any>(await backend.import_records());
		for (const [id, r] of Object.entries<any>(rec?.records ?? {}).sort(([a], [b]) => place({ appid: Number(a) }) - place({ appid: Number(b) }))) {
			const n = Number(id);
			if (!apps.some((a) => a.appid === n)) continue;
			byStore[String(r?.store)] ??= n;
			anyStore ??= n;
		}
	} catch {
		/* no records */
	}
	const steam = apps.find((a) => a.app_type === 1 && !a.BIsModOrShortcut?.() && a.installed);
	return { B: nonSteam?.appid, C: byStore.gog ?? undefined, D: byStore.epic, E: byStore.itch, F: steam?.appid, any: anyStore };
}
