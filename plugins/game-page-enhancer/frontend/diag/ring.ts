/**
 * What the window half of the plugin remembers for a diagnostics report, from plugin load on:
 *   lines   warnings, uncaught errors (ours, and other plugins' that the shared Steam context hears), failed backend calls and failed actions
 *   trail   what was done before that: pages opened, buttons of ours pressed, slow backend calls (memory only, never written to disk)
 *   calls   how often each backend call ran, failed, and how long it took
 * Text only; the report writer redacts it. Warnings and errors also go to the backend's journal file, so they survive a restart (journal.lua).
 */
declare const backend: any;
const MAX = 300;
export interface Line {
	t: number;
	kind: 'warn' | 'error' | 'uncaught' | 'action' | 'other';
	text: string;
}
export interface Step {
	t: number;
	text: string;
}
export interface Call {
	n: number;
	failed: number;
	total: number;
	max: number;
}
const g = globalThis as any;
g.__gpeBootAt ??= Date.now(); // when the plugin's UI half first loaded in this Steam start (perf.startup)
// one array for the whole context: a plugin restart loads this module again, and the old wrappers (still installed) must write where the new one reads
const lines: Line[] = (g.__gpeRingLines ??= []);
const trail: Step[] = (g.__gpeTrail ??= []);
const calls: Record<string, Call> = (g.__gpeCalls ??= {});
/** The checks provoke failures on purpose and try the ears of this file with a line of this text: neither belongs in the journal. */
export const PROBE = 'diagnostics probe';

let queue: Array<{ t: number; level: string; text: string }> = [];
let timer: ReturnType<typeof setTimeout> | null = null;
const flush = (): void => {
	timer = null;
	const out = queue.splice(0);
	try {
		void Promise.resolve(backend.journal_add(JSON.stringify(out))).catch(() => undefined);
	} catch {
		/* the backend is not there: the lines stay in memory */
	}
};
const push = (kind: Line['kind'], text: string): void => {
	const t = Date.now();
	lines.push({ t, kind, text: text.slice(0, 600) });
	if (lines.length > MAX) lines.shift();
	if (kind === 'other' || g.__gpeDiagRunning || text.includes(PROBE)) return;
	if (queue.length < 50) queue.push({ t: Math.floor(t / 1000), level: kind, text: text.slice(0, 400) });
	timer ??= setTimeout(flush, 4000);
};

/** An action (button, RPC) that gave the user an error text: called by the places that show one. */
export function noteAction(what: string, text: string): void {
	push('action', `${what}: ${text}`);
}
/** One step of what happened. The same step again only counts up. */
export function noteStep(text: string): void {
	const last = trail[trail.length - 1];
	const again = last && last.text.replace(/ \(x\d+\)$/, '') === text;
	if (again) {
		const n = Number(/ \(x(\d+)\)$/.exec(last.text)?.[1] ?? 1) + 1;
		last.text = `${text} (x${n})`;
		last.t = Date.now();
		return;
	}
	trail.push({ t: Date.now(), text: text.slice(0, 160) });
	if (trail.length > 200) trail.shift();
}
export const ringLines = (): Line[] => lines.slice();
export const ringSince = (t: number): Line[] => lines.filter((l) => l.t >= t);
export const trailSteps = (): Step[] => trail.slice();
export const callStats = (): Record<string, Call> => calls;

/** The same message with numbers and ids folded away, so repeats group. */
export const normalise = (s: string): string => s.replace(/\d{5,}/g, '#').replace(/\b\d+\b/g, '#').replace(/[A-Za-z]:[\\/][^\s'"]+/g, '<path>');

g.__gpeRingPush = push;
/** Called by the call queue (rpcQueue.ts) for every backend call that ended. An answer with an error text is what the user sees as "it did not work". */
g.__gpeCallDone = (name: string, ms: number, answer: unknown, threw?: unknown): void => {
	try {
		const c = (calls[name] ??= { n: 0, failed: 0, total: 0, max: 0 });
		const o = typeof answer === 'string' ? (answer.length < 4000 && answer.startsWith('{') && answer.includes('"error"') ? JSON.parse(answer) : null) : (answer as any);
		const said = o?.ok !== true && typeof o?.error === 'string' && o.error; // some calls put a path or a note there when all went well
		c.n++;
		c.total += ms;
		c.max = Math.max(c.max, ms);
		if (threw !== undefined || said) c.failed++;
		if (threw !== undefined && name !== 'journal_add') push('action', `backend ${name}() failed: ${String((threw as any)?.message ?? threw)}`);
		else if (said) push('action', `backend ${name}() said: ${said}`);
		if (ms > 5000 && !g.__gpeDiagRunning) noteStep(`backend ${name}() took ${Math.round(ms / 1000)} s`);
	} catch {
		/* never in the way of a call */
	}
};

if (!g.__gpeRingOn) {
	g.__gpeRingOn = true;
	try {
		// the shared Steam context hears every plugin's errors: one that comes from another plugin's folder is not ours
		const from = (stack: string): string | null => {
			const m = /\/(?:plugins|star)\/([^/]+)\//.exec(stack);
			// every line of it is Steam's own code: said, but not counted as a fault of ours
			if (!m && /steamloopback\.host\/[\w~-]+\.js/.test(stack) && !/gamepageenhancer/i.test(stack)) return 'Steam itself';
			return m && !/gamepageenhancer/i.test(m[1]) ? m[1] : null;
		};
		g.addEventListener?.('error', (e: ErrorEvent) => {
			const o = from(String(e.filename ?? ''));
			g.__gpeRingPush(o ? 'other' : 'uncaught', `${o ? `[plugin ${o}] ` : ''}${e.message} @${String(e.filename ?? '').split('/').pop()}:${e.lineno}`);
		});
		g.addEventListener?.('unhandledrejection', (e: PromiseRejectionEvent) => {
			const stack = String((e.reason as any)?.stack ?? '');
			const o = from(stack);
			g.__gpeRingPush(o ? 'other' : 'uncaught', `${o ? `[plugin ${o}] ` : ''}unhandled rejection: ${String((e.reason as any)?.message ?? e.reason)} | ${stack.split('\n').slice(1, 9).map((x) => x.trim().replace(/^at /, '').replace(/https?:\/\/\S*\//, '')).join(' < ')}`);
		});
	} catch {
		/* no window events here */
	}
}

// The plugin's own warnings and errors. The build turns every console.* of ours into a call of this function, a variable of the bundle (so wrapping
// `console` hears nothing), and Millennium keeps the lines in memory only. The check diag.hears says so if a new Millennium does it differently.
declare let __millennium_plugin_console__: ((level: string, file: string, line: number, ...args: unknown[]) => void) | undefined;
if (typeof __millennium_plugin_console__ === 'function') {
	const orig = __millennium_plugin_console__;
	__millennium_plugin_console__ = (level, file, line, ...args) => {
		orig(level, file, line, ...args);
		try {
			if (level !== 'warn' && level !== 'error') return;
			const text = args.map((a) => (typeof a === 'string' ? a : a instanceof Error ? a.message : String(a))).join(' ');
			push(level, `${text.replace(/^.*?\[GamePageEnhancer\]\s*/, '')} (${String(file).split(/[\\/]/).pop()}:${line})`);
		} catch {
			/* never break a log call */
		}
	};
}
