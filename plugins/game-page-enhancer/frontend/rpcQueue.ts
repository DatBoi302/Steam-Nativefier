/**
 * Every frontend → backend call waits here. Millennium's Lua host serves one call at a time, so without a queue the page
 * the user just opened waits behind whatever a background pass sent first. Lanes: view > normal > network (one at a time) > background.
 * (Idea from Steam Cartridges' ports/transport.ts, MIT; written for our `backend` object.)
 *
 * The build emits `backend` as one plain object of call stubs, so replacing its members routes every `backend.x()` through
 * here without touching the callers. Must be the FIRST import of index.tsx. If a future Millennium makes the object
 * read-only, calls simply go direct (`__gpeRpc.stats().wrapped` is then 0).
 *
 * Not strictly one at a time, on purpose: some calls are long (downloads, unpacking, renders), and one of those must not
 * hold every page call. view/normal may have SLOTS calls out; background only goes when nothing else is out; a call still
 * running after STALL_MS stops counting; a background call that waited AGE_MS is treated as normal so it cannot starve.
 */

export type Lane = 'view' | 'normal' | 'network' | 'background';
const LANES: Lane[] = ['view', 'normal', 'network', 'background'];
const SLOTS = 2;
const STALL_MS = 8_000;
const AGE_MS = 60_000;
const HISTORY = 100;
const NET_QUIET_MS = 100;
const NET_MAX_WAIT_MS = 4_000;

/**
 * A call that has to wait for the web answers { gpe_wait: id } at once (backend/jobs.lua), so nobody is held up: its place in the queue is free again,
 * and one look for all of them (`web_more`) tells which are finished. A look costs about a millisecond; the longer it takes, the rarer.
 */
const waiting = new Map<number, { since: number; ok: (v: unknown) => void; no: (e: unknown) => void }>();
let looking = false;
let direct: Record<string, (...a: unknown[]) => unknown> = {};
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function look(): Promise<void> {
	if (looking) return;
	looking = true;
	let deaf = 0;
	try {
		while (waiting.size) {
			const youngest = Date.now() - Math.max(...[...waiting.values()].map((w) => w.since));
			await pause(youngest < 1500 ? 30 : youngest < 6000 ? 80 : 200);
			let done: number[] = [];
			try {
				done = ((await direct.web_more()) as { done?: number[] })?.done ?? [];
				deaf = 0;
			} catch (e) {
				if (++deaf < 3) continue;
				for (const w of waiting.values()) w.no(e);
				waiting.clear();
			}
			for (const id of done) {
				const w = waiting.get(id);
				waiting.delete(id);
				if (!w) continue; // asked before this window was loaded anew: the backend forgets it by itself
				try {
					w.ok(await direct.web_take(id));
				} catch (e) {
					w.no(e);
				}
			}
		}
	} finally {
		looking = false;
	}
}
const ticket = (v: unknown): number => (v && typeof v === 'object' ? Number((v as { gpe_wait?: number }).gpe_wait) || 0 : 0);

/** Default lane by method name; anything not listed is `normal`. `get_achievements` stays there: the notifier prefetches with it too. */
const DEFAULTS: Record<string, Lane> = {};
for (const n of [
	'get_game_version',
	'get_save_status',
	'get_shortcut_install_status',
	'guess_appid_for_shortcut',
	'store_match',
	'detect_engine',
	'size_stat',
	'art_state',
])
	DEFAULTS[n] = 'view';
// Calls that wait on a web service (~0.5-2 s each when not cached). They start once the page's other calls have been quiet for NET_QUIET_MS: the page's
// own widgets first. While they wait for the web their place is free and they run side by side. Only where the backend cannot set a call aside (no
// WinHTTP: the old way, one answer at a time for everybody) does one of them hold the next.
for (const n of ['get_steam_stats', 'get_player_count', 'get_app_news', 'get_latest_build', 'get_app_info', 'get_app_reviews', 'store_details', 'store_page']) DEFAULTS[n] = 'network';
for (const n of ['remember_achievements', 'free_games_scan', 'free_games_other', 'art_backup_scan', 'art_backup_copy', 'art_backup_finish', 'size_measure']) DEFAULTS[n] = 'background';

interface Job {
	name: string;
	lane: Lane;
	queuedAt: number;
	run: () => void;
}
interface Running {
	name: string;
	lane: Lane;
	startedAt: number;
	stalled: boolean;
}
interface Done {
	name: string;
	lane: Lane;
	waitMs: number;
	runMs: number;
	ok: boolean;
}

const queues: Record<Lane, Job[]> = { view: [], normal: [], network: [], background: [] };
const running = new Set<Running>();
const recent: Done[] = [];
const totals: Record<Lane, { calls: number; maxWaitMs: number }> = {
	view: { calls: 0, maxWaitMs: 0 },
	normal: { calls: 0, maxWaitMs: 0 },
	network: { calls: 0, maxWaitMs: 0 },
	background: { calls: 0, maxWaitMs: 0 },
};
let wrapped = 0;
let muted = ''; // Run diagnostics: this call fails as if the backend did not answer
/** last time a non-network call was queued or answered */
let lastLocal = 0;
let netTimer: ReturnType<typeof setTimeout> | undefined;

/** A network call may start: none inside the backend, no other call out or waiting, and the others quiet for a moment (else a pump is planned for then). */
function netMayGo(): boolean {
	const live = [...running].filter((r) => !r.stalled);
	if (live.some((r) => r.lane === 'network')) return false;
	if (Date.now() - queues.network[0].queuedAt > NET_MAX_WAIT_MS) return true; // a page that never goes quiet still gets its news
	if (live.length || queues.view.length || queues.normal.length) return false;
	const wait = lastLocal + NET_QUIET_MS - Date.now();
	if (wait <= 0) return true;
	if (!netTimer)
		netTimer = setTimeout(() => {
			netTimer = undefined;
			pump();
		}, wait + 5);
	return false;
}

function nextJob(): Job | undefined {
	const busy = [...running].filter((r) => !r.stalled).length;
	if (busy >= SLOTS) return undefined;
	if (queues.view.length) return queues.view.shift();
	const old = queues.background[0] && Date.now() - queues.background[0].queuedAt > AGE_MS;
	if (old) return queues.background.shift();
	if (queues.normal.length) return queues.normal.shift();
	if (queues.network.length && netMayGo()) return queues.network.shift();
	if (queues.network.length) return undefined; // background waits behind network calls
	return busy === 0 ? queues.background.shift() : undefined;
}

function pump() {
	for (let job = nextJob(); job; job = nextJob()) job.run();
}

function enqueue(name: string, call: () => unknown): Promise<unknown> {
	const lane = DEFAULTS[name] ?? 'normal';
	return new Promise((resolve, reject) => {
		const queuedAt = Date.now();
		const run = () => {
			const r: Running = { name, lane, startedAt: Date.now(), stalled: false };
			running.add(r);
			const stall = setTimeout(() => {
				r.stalled = true;
				pump();
			}, STALL_MS);
			const finish = (ok: boolean) => {
				clearTimeout(stall);
				running.delete(r);
				if (lane !== 'network') lastLocal = Date.now();
				const waitMs = r.startedAt - queuedAt;
				totals[lane].calls++;
				totals[lane].maxWaitMs = Math.max(totals[lane].maxWaitMs, waitMs);
				recent.push({ name, lane, waitMs, runMs: Date.now() - r.startedAt, ok });
				if (recent.length > HISTORY) recent.shift();
				pump();
			};
			new Promise((res) => {
				if (muted === name) throw new Error('no answer (diagnostics probe)');
				res(call());
			})
				.then((v) => {
					const id = ticket(v);
					if (!id) return v;
					clearTimeout(stall);
					running.delete(r);
					pump();
					return new Promise((ok, no) => {
						waiting.set(id, { since: Date.now(), ok, no });
						void look();
					});
				})
				.then(
				(v) => {
					finish(true);
					(globalThis as any).__gpeCallDone?.(name, Date.now() - r.startedAt, v); // for Run diagnostics (diag/ring.ts)
					resolve(v);
				},
				(e) => {
					finish(false);
					(globalThis as any).__gpeCallDone?.(name, Date.now() - r.startedAt, null, e ?? 'no reason given');
					reject(e);
				},
			);
		};
		if (lane !== 'network') lastLocal = queuedAt;
		queues[lane].push({ name, lane, queuedAt, run });
		pump();
	});
}

function install() {
	try {
		const target = backend as unknown as Record<string, any>;
		direct = { web_more: target.web_more, web_take: target.web_take };
		for (const name of Object.keys(target)) {
			const own = target[name];
			if (typeof own !== 'function') continue;
			target[name] = (...args: unknown[]) => enqueue(name, () => own.apply(target, args));
			if (target[name] !== own) wrapped++;
		}
	} catch (e) {
		console.error('[GamePageEnhancer] backend call queue not installed, calls go direct: ' + String(e));
	}
}
install();

// debugging aid (CDP): __gpeRpc.stats()
(globalThis as any).__gpeRpc = {
	mute: (name = ''): void => void (muted = name),
	stats: () => ({
		wrapped,
		queued: Object.fromEntries(LANES.map((l) => [l, queues[l].length])),
		running: [...running].map((r) => ({ name: r.name, lane: r.lane, forMs: Date.now() - r.startedAt, stalled: r.stalled })),
		waiting: waiting.size,
		totals,
		recent: recent.slice(-20),
		slowestWaits: [...recent].sort((a, b) => b.waitMs - a.waitMs).slice(0, 5),
	}),
};
