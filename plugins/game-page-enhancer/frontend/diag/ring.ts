/**
 * Uncaught errors (ours, and other plugins' that the shared Steam context hears) and failed backend calls, kept from plugin load on.
 * The plugin's own console lines are NOT here: the build turns console.* into Millennium log lines, which the backend reads (diag_log_from).
 * Text only; the report writer redacts it.
 */
const MAX = 300;
export interface Line {
	t: number;
	kind: 'warn' | 'error' | 'uncaught' | 'action' | 'other';
	text: string;
}
const g = globalThis as any;
g.__gpeBootAt ??= Date.now(); // when the plugin's UI half first loaded in this Steam start (perf.startup)
// one array for the whole context: a plugin restart loads this module again, and the old wrappers (still installed) must write where the new one reads
const lines: Line[] = (g.__gpeRingLines ??= []);
const push = (kind: Line['kind'], text: string): void => {
	lines.push({ t: Date.now(), kind, text: text.slice(0, 600) });
	if (lines.length > MAX) lines.shift();
};

/** An action (button, RPC) that gave the user an error text: called by the places that show one. */
export function noteAction(what: string, text: string): void {
	push('action', `${what}: ${text}`);
}
export const ringLines = (): Line[] => lines.slice();
export const ringSince = (t: number): Line[] => lines.filter((l) => l.t >= t);

/** The same message with numbers and ids folded away, so repeats group. */
export const normalise = (s: string): string => s.replace(/\d{5,}/g, '#').replace(/\b\d+\b/g, '#').replace(/[A-Za-z]:[\\/][^\s'"]+/g, '<path>');

g.__gpeRingPush = push;

if (!g.__gpeRingOn) {
	g.__gpeRingOn = true;
	try {
		// the shared Steam context hears every plugin's errors: one that comes from another plugin's folder is not ours
		const from = (stack: string): string | null => {
			const m = /\/plugins\/([^/]+)\//.exec(stack);
			return m && !/gamepageenhancer/i.test(m[1]) ? m[1] : null;
		};
		g.addEventListener?.('error', (e: ErrorEvent) => {
			const o = from(String(e.filename ?? ''));
			push(o ? 'other' : 'uncaught', `${o ? `[plugin ${o}] ` : ''}${e.message} @${String(e.filename ?? '').split('/').pop()}:${e.lineno}`);
		});
		g.addEventListener?.('unhandledrejection', (e: PromiseRejectionEvent) => {
			const stack = String((e.reason as any)?.stack ?? '');
			const o = from(stack);
			push(o ? 'other' : 'uncaught', `${o ? `[plugin ${o}] ` : ''}unhandled rejection: ${String((e.reason as any)?.message ?? e.reason)} | ${stack.split('\n').slice(1, 9).map((x) => x.trim().replace(/^at /, '').replace(/https?:\/\/\S*\//, '')).join(' < ')}`);
		});
	} catch {
		/* no window events here */
	}
}

// The plugin's own warnings and errors. Millennium shows them on its Logs page but keeps them in memory only (no file), so a run could
// never read them: a feature that quietly stopped working (Steam's 2026-12 update hid the Community Content box) left one line there
// and nothing in the report. Wrapped once per context; the original is always called first.
try {
	const con = g.console;
	if (con && !con.__gpeRingWrapped) {
		con.__gpeRingWrapped = true;
		for (const level of ['warn', 'error'] as const) {
			const orig = con[level];
			con[level] = function (this: unknown, ...args: unknown[]) {
				orig.apply(this, args);
				try {
					const text = args.map((a) => (typeof a === 'string' ? a : a instanceof Error ? a.message : String(a))).join(' ');
					if (text.includes('[GamePageEnhancer]')) g.__gpeRingPush?.(level, text.replace(/^.*?\[GamePageEnhancer\]\s*/, ''));
				} catch {
					/* never break a log call */
				}
			};
		}
	}
} catch {
	/* no console */
}

// Every backend call of OURS (the bridge is shared by all plugins) that fails (or answers something the bridge cannot read) is a failed action: record which one.
try {
	const M = g.Millennium;
	if (M?.callServerMethod && !M.__gpeRingWrapped) {
		M.__gpeRingWrapped = true;
		const orig = M.callServerMethod.bind(M);
		M.callServerMethod = (plugin: string, name: string, ...rest: unknown[]): Promise<unknown> => {
			const call = orig(plugin, name, ...rest);
			if (!/gamepageenhancer/i.test(String(plugin))) return call;
			return Promise.resolve(call).then(
				(r: unknown) => {
					// an answer that carries an error text is what the user sees as "it did not work": keep the text
					if (typeof r === 'string' && r.length < 4000 && r.includes('"error"') && r.startsWith('{')) {
						try {
							const o = JSON.parse(r);
							if (o && typeof o.error === 'string' && o.error) push('action', `backend ${name}() said: ${o.error}`);
						} catch {
							/* not JSON */
						}
					}
					return r;
				},
				(e: unknown) => {
					push('action', `backend ${name}() failed: ${String((e as any)?.message ?? e)}`);
					throw e;
				},
			);
		};
	}
} catch {
	/* Millennium not there */
}
