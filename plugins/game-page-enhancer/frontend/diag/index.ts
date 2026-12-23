import { ringLines } from './ring';
import './breaks';
import { CHECKS, control, logSince, runDiagnostics } from './checks';
import { pickSamples } from './runner';
import { asJson } from '../bridge';

declare const backend: any;

/**
 * Debug / test handle. `run()` is what the button does; `run(true)` is the full run with the checks of our own code and style sheets.
 * `only(prefix, pc)` runs single checks; `pc` = the facts of another PC instead of this one's (Docs/tools/diag-pcs.json).
 */
(globalThis as any).__gpeDiag = {
	run: (full = false, screen?: boolean) => runDiagnostics((p) => ((globalThis as any).__gpeDiag.progress = p), full, screen),
	cancel: () => (control.cancel = true),
	ring: () => ringLines(),
	ids: () => CHECKS.map((c) => c.id),
	/** runs the checks whose id starts with `prefix` (no sandbox, no throwaway shortcut: for the ones that need neither) */
	only: async (prefix: string, pc?: { env?: Record<string, unknown>; samples?: Record<string, number> }) => {
		const out: Record<string, unknown> = {};
		const none = async (): Promise<null> => null;
		let found: Record<string, number | undefined> | undefined;
		const ctx = { runid: 'dev', results: new Map(), shared: {}, cancelled: () => false, full: true, log: (t: number) => logSince(t), env: async () => pc?.env ?? asJson<any>(await backend.diag_env()), samples: async () => pc?.samples ?? (found ??= await pickSamples(ctx)), throwaway: async () => Number((globalThis as any).__gpeDiagShortcut) || none() } as any;
		for (const c of CHECKS.filter((x) => x.id.startsWith(prefix))) {
			try {
				out[c.id] = await c.run(ctx);
			} catch (e) {
				out[c.id] = { status: 'F', detail: 'the check itself threw: ' + String((e as any)?.message ?? e) };
			}
		}
		return out;
	},
	facts: () => CHECKS.map((c) => ({ id: c.id, dev: !!c.dev, screen: !!c.screen, always: !!c.always })),
	progress: null,
};
export { CHECKS, control, runDiagnostics };
