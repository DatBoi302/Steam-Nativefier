import { ringLines } from './ring';
import './breaks';
import { CHECKS, control, runDiagnostics } from './checks';

/** Debug / test handle: `await __gpeDiag.run()` runs everything and returns the result; `__gpeDiag.progress` is the live state. */
(globalThis as any).__gpeDiag = {
	run: () => runDiagnostics((p) => ((globalThis as any).__gpeDiag.progress = p)),
	cancel: () => (control.cancel = true),
	ring: () => ringLines(),
	ids: () => CHECKS.map((c) => c.id),
	/** runs the checks whose id starts with `prefix` (no sandbox, no throwaway shortcut: for the ones that need neither) */
	only: async (prefix: string) => {
		const out: Record<string, unknown> = {};
		for (const c of CHECKS.filter((x) => x.id.startsWith(prefix))) out[c.id] = await c.run({ runid: 'dev', results: new Map(), shared: {}, cancelled: () => false } as any);
		return out;
	},
	progress: null,
};
export { CHECKS, control, runDiagnostics };
