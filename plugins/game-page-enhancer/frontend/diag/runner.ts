import { breaks } from './breaks';
import { asJson } from '../bridge';
import { PLUGIN_VERSION } from '../appversion';
import { getCurrentPath } from '../pageWatcher';
import { resolveSteamId3 } from '../steamUser';
import { ringLines } from './ring';
import { fingerprint, issueUrl, reportJson, summary, count, type Meta } from './report';
import { THROWAWAY, janitor, makeThrowaway, removeThrowaway, restorePage, setRunActive, isRunActive } from './sandbox';
import type { Check, Ctx, Out, Result } from './types';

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

const TOTAL_BUDGET_MS = 4 * 60_000;

/** Why a run must not start now, or null. */
export async function refuseReason(): Promise<string | null> {
	if (isRunActive()) return 'A run is already going.';
	if (breaks.fake === 'game' || (g().SteamUIStore?.RunningApps ?? []).length > 0) return 'A game is running. Close it first: the run flips through game pages.';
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
	return { id: c.id, group: c.group, title: c.title, ms: Date.now() - t0, ...r };
}

/** The whole run. Never throws; every path out cleans up, then writes the report. */
export async function runDiagnostics(onProgress: (p: Progress) => void): Promise<RunResult> {
	const why = await refuseReason();
	if (why) return { refused: why };
	control.cancel = false;
	setRunActive(true);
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
	let logOff = 0;
	const prog = (phase: Phase, group = ''): void => onProgress({ phase, done: out.length, total: CHECKS.length, group, last: out.slice(-5) });
	try {
		id3 = await resolveSteamId3();
		let b = asJson<any>(await backend.diag_begin(runid, id3 ?? ''));
		if (b?.busy) {
			setRunActive(false);
			await janitor();
			setRunActive(true);
			b = asJson<any>(await backend.diag_begin(runid, id3 ?? ''));
		}
		if (!b?.ok) return { error: b?.error ?? 'Could not start (the plugin folder is not writable?).' };
		sandbox = b;
		logOff = Number(asJson<any>(await backend.diag_log_mark())?.offset ?? 0);
		const ctx: Ctx = {
			runid,
			env: () => (envCache ??= backend.diag_env().then((x: any) => asJson<any>(x))),
			throwaway: async () => (throwaway === undefined ? (throwaway = await makeThrowaway(runid, sandbox.dir, sandbox.exe)) : throwaway),
			samples: () => (samples ??= pickSamples(ctx)),
			log: {
				mark: async () => Number(asJson<any>(await backend.diag_log_mark())?.offset ?? 0),
				from: async (off: number, max = 400) => (asJson<any>(await backend.diag_log_from(off, max))?.lines as string[] | undefined) ?? [],
			},
			results: new Map(),
			shared: { runStartedAt: startedAt, startPath },
			cancelled: () => control.cancel || Date.now() - startedAt > TOTAL_BUDGET_MS,
		};
		ctx.shared.logOff = logOff;
		for (const c of CHECKS) {
			if (ctx.cancelled()) break;
			prog('running', c.group);
			const o = await runOne(c, ctx);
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
		const meta: Meta = { runid, plugin: PLUGIN_VERSION, steam, windows, lang, dpr, fingerprint: fingerprint(steam, windows, lang, Math.round(dpr * 4) / 4, PLUGIN_VERSION), startedAt, durationMs: Date.now() - startedAt, cancelled: control.cancel, cleanup: { ok: left.length === 0, left } };
		const files: Record<string, string> = { ...extra };
		files['summary.md'] = summary(meta, out);
		files['report.json'] = reportJson(meta, out, null);
		files['log/run.log'] = out.map((x) => `${x.id}\t${x.status}\t${x.ms} ms\t${x.detail ?? ''}`).join('\n');
		files['log/frontend.log'] = ringLines().map((l) => `${new Date(l.t).toISOString()} ${l.kind} ${l.text}`).join('\n') || 'none (no error or failed action was seen in Steam\'s UI since the plugin started)';
		if (env?.health) files['data/data-folder.json'] = JSON.stringify(env.health, null, 1);
		let res: RunResult = { ...early, cancelled: control.cancel, out, counts: count(out) };
		if (!early.error) {
			try {
				const w = asJson<any>(await backend.diag_write(JSON.stringify(files), PLUGIN_VERSION, '[]'));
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
		prog('done');
		return res;
	}
}

/** Other pages worth opening, found read-only: a non-Steam game, a store game of ours, a real Steam game. */
async function pickSamples(ctx: Ctx): Promise<Record<string, number | undefined>> {
	const apps: any[] = g().appStore?.allApps ?? [];
	const mine = (await ctx.throwaway()) ?? -1;
	const isShortcut = (a: any): boolean => !!a.BIsModOrShortcut?.() && a.appid !== mine && !String(a.display_name ?? '').startsWith(THROWAWAY);
	const nonSteam = apps.find((a) => isShortcut(a) && a.app_type === 1073741824);
	const byStore: Record<string, number | undefined> = {};
	let anyStore: number | undefined;
	try {
		const rec = asJson<any>(await backend.import_records());
		for (const [id, r] of Object.entries<any>(rec?.records ?? {})) {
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
