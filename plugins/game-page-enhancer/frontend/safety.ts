/**
 * Keeps one broken part from taking the rest down. (Ideas from Steam Cartridges' safety/*, MIT; our own code.)
 *
 * - Every feature is started through `run()`. A throw is logged and the other features still start.
 * - Page handlers a feature registers while starting are tied to it (`guard()`, used by pageWatcher.ts). After BUDGET
 *   errors the feature's handlers are skipped for the rest of the session, with one log line saying so.
 * - Boot sentinel: a mark set at start and removed once the plugin has been up for SETTLE_MS (or the UI unloads
 *   cleanly). Found still there at the next start = that start hung or crashed, so this one skips heavy background
 *   work. One boot only: it clears itself.
 * - Render errors: React's console report and Steam's "An error occurred while rendering this content" box are
 *   written to the plugin log.
 */

const BOOT_KEY = 'gpe-boot-pending';
const OFF_KEY = 'gpe-features-off';
const SETTLE_MS = 20_000;
const BUDGET = 5;
const RENDER_MAX = 20;
const TAG = '[GamePageEnhancer] safety: ';

interface Feature {
	errors: number;
	off: boolean;
	skipped: boolean;
	last: string;
}

const features = new Map<string, Feature>();
const renderErrors: string[] = [];
let starting = '';
let safeMode = false;
let settled = false;

function read(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}
function write(key: string, value: string | null) {
	try {
		if (value === null) localStorage.removeItem(key);
		else localStorage.setItem(key, value);
	} catch {
		/* storage full or blocked: safety features just do not persist */
	}
}

/** Features switched off by hand (CDP: `__gpeSafety.disable('freeGames')`), kept across restarts. */
function manualOff(): string[] {
	try {
		const v = JSON.parse(read(OFF_KEY) ?? '[]');
		return Array.isArray(v) ? v : [];
	} catch {
		return [];
	}
}

function feature(name: string): Feature {
	let f = features.get(name);
	if (!f) features.set(name, (f = { errors: 0, off: false, skipped: false, last: '' }));
	return f;
}

export function reportError(name: string, error: unknown) {
	const f = feature(name);
	f.errors++;
	f.last = String((error as any)?.stack ?? error).slice(0, 400);
	if (f.off) return;
	console.error(`${TAG}${name} threw (${f.errors}/${BUDGET}): ${f.last}`);
	if (f.errors >= BUDGET) {
		f.off = true;
		console.error(`${TAG}${name} turned off for this session after ${BUDGET} errors`);
	}
}

/** Ties a handler to the feature being started right now; outside `run()` it is returned unchanged. */
export function guard<A extends unknown[]>(handler: (...args: A) => unknown): (...args: A) => void {
	const name = starting;
	if (!name) return handler;
	return (...args: A) => {
		if (feature(name).off) return;
		try {
			const r = handler(...args) as any;
			if (typeof r?.then === 'function') r.then(undefined, (e: unknown) => reportError(name, e));
		} catch (e) {
			reportError(name, e);
		}
	};
}

/** Starts a feature. `heavy` = background work that is left out in safe mode. */
export function run(name: string, start: () => unknown, opts: { heavy?: boolean } = {}) {
	const f = feature(name);
	if (manualOff().includes(name) || (opts.heavy && safeMode)) {
		f.skipped = true;
		console.log(`${TAG}${name} not started (${opts.heavy && safeMode ? 'safe mode' : 'switched off'})`);
		return;
	}
	const before = starting;
	starting = name;
	try {
		const r = start() as any;
		if (typeof r?.then === 'function') r.then(undefined, (e: unknown) => reportError(name, e));
	} catch (e) {
		reportError(name, e);
	} finally {
		starting = before;
	}
}

/** First thing at plugin start: reads the last start's mark and sets this one's. */
export function beginBoot() {
	safeMode = read(BOOT_KEY) !== null;
	write(BOOT_KEY, String(Date.now()));
	if (safeMode) console.error(TAG + 'the last start did not finish: safe mode, heavy background work is off until the next start');
	window.addEventListener('beforeunload', () => write(BOOT_KEY, null));
	// changing the theme, or turning a plugin on, restarts Steam's window on purpose, and that comes without an unload: no crash
	const b = (globalThis as any).SteamClient?.Browser;
	const restart = b?.RestartJSContext;
	if (typeof restart === 'function' && !restart.__gpe) {
		const planned = Object.assign((...a: unknown[]) => (write(BOOT_KEY, null), restart.apply(b, a)), { __gpe: true });
		try {
			b.RestartJSContext = planned;
		} catch {
			/* read-only: only the notice after a quick theme change stays */
		}
	}
	tapConsole();
}

/** After every feature has been started: if Steam is still alive SETTLE_MS later, the start was good. */
export function endBoot() {
	setTimeout(() => {
		settled = true;
		write(BOOT_KEY, null);
	}, SETTLE_MS);
}

export function inSafeMode(): boolean {
	return safeMode;
}

function logRender(line: string) {
	if (renderErrors.length >= RENDER_MAX || renderErrors.includes(line)) return;
	renderErrors.push(line);
	console.warn(TAG + 'render error: ' + line);
}

function tapConsole() {
	const c = (window as any).console;
	const original = c.error;
	if (typeof original !== 'function' || original.__gpeTap) return;
	const tap = function (this: unknown, ...args: unknown[]) {
		original.apply(this, args);
		try {
			const text = args.map((a) => (typeof a === 'string' ? a : ((a as any)?.message ?? ''))).join(' ');
			if (!text.includes(TAG) && /above error occurred|error boundary|error occurred while rendering/i.test(text)) logRender(text.replace(/\s+/g, ' ').slice(0, 400));
		} catch {
			/* the log must never break anything */
		}
	};
	(tap as any).__gpeTap = true;
	c.error = tap;
}

/** A few seconds after a game page opens: is Steam's error box on it? (English wording only; the console tap covers the rest.) */
export function checkRenderError(appid: number, doc: () => Document) {
	setTimeout(() => {
		try {
			if (/error occurred while rendering this content/i.test(doc().body?.textContent ?? '')) logRender(`Steam shows "An error occurred while rendering this content" on the page of app ${appid}`);
		} catch {
			/* page gone */
		}
	}, 4000);
}

// debugging aid (CDP): __gpeSafety.status() / .disable(name) / .enable(name) (both apply at the next start)
(globalThis as any).__gpeSafety = {
	status: () => ({
		safeMode,
		bootSettled: settled,
		switchedOff: manualOff(),
		features: Object.fromEntries(features),
		renderErrors: renderErrors.slice(),
	}),
	disable: (name: string) => write(OFF_KEY, JSON.stringify([...new Set([...manualOff(), name])])),
	enable: (name: string) => write(OFF_KEY, JSON.stringify(manualOff().filter((n) => n !== name))),
};
