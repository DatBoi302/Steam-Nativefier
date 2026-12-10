/**
 * Every frontend → backend call waits here. Millennium's Lua host serves one call at a time, so without a queue the page
 * the user just opened waits behind whatever a background pass sent first. Lanes: view > normal > background.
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

export type Lane = 'view' | 'normal' | 'background';
const LANES: Lane[] = ['view', 'normal', 'background'];
const SLOTS = 2;
const STALL_MS = 8_000;
const AGE_MS = 60_000;
const HISTORY = 100;

/** Default lane by method name; anything not listed is `normal`. `get_achievements` stays there: the notifier prefetches with it too. */
const DEFAULTS: Record<string, Lane> = {};
for (const n of [
	'get_steam_stats',
	'get_player_count',
	'get_app_news',
	'get_game_version',
	'get_latest_build',
	'get_save_status',
	'get_shortcut_install_status',
	'guess_appid_for_shortcut',
	'detect_engine',
	'size_stat',
	'art_state',
])
	DEFAULTS[n] = 'view';
for (const n of ['remember_achievements', 'free_games_scan', 'art_backup_scan', 'art_backup_copy', 'art_backup_finish', 'size_measure']) DEFAULTS[n] = 'background';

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

const queues: Record<Lane, Job[]> = { view: [], normal: [], background: [] };
const running = new Set<Running>();
const recent: Done[] = [];
const totals: Record<Lane, { calls: number; maxWaitMs: number }> = {
	view: { calls: 0, maxWaitMs: 0 },
	normal: { calls: 0, maxWaitMs: 0 },
	background: { calls: 0, maxWaitMs: 0 },
};
let wrapped = 0;

function nextJob(): Job | undefined {
	const busy = [...running].filter((r) => !r.stalled).length;
	if (busy >= SLOTS) return undefined;
	if (queues.view.length) return queues.view.shift();
	const old = queues.background[0] && Date.now() - queues.background[0].queuedAt > AGE_MS;
	if (old) return queues.background.shift();
	if (queues.normal.length) return queues.normal.shift();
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
				const waitMs = r.startedAt - queuedAt;
				totals[lane].calls++;
				totals[lane].maxWaitMs = Math.max(totals[lane].maxWaitMs, waitMs);
				recent.push({ name, lane, waitMs, runMs: Date.now() - r.startedAt, ok });
				if (recent.length > HISTORY) recent.shift();
				pump();
			};
			new Promise((res) => res(call())).then(
				(v) => {
					finish(true);
					resolve(v);
				},
				(e) => {
					finish(false);
					reject(e);
				},
			);
		};
		queues[lane].push({ name, lane, queuedAt, run });
		pump();
	});
}

function install() {
	try {
		const target = backend as unknown as Record<string, any>;
		for (const name of Object.keys(target)) {
			const direct = target[name];
			if (typeof direct !== 'function') continue;
			target[name] = (...args: unknown[]) => enqueue(name, () => direct.apply(target, args));
			if (target[name] !== direct) wrapped++;
		}
	} catch (e) {
		console.error('[GamePageEnhancer] backend call queue not installed, calls go direct: ' + String(e));
	}
}
install();

// debugging aid (CDP): __gpeRpc.stats()
(globalThis as any).__gpeRpc = {
	stats: () => ({
		wrapped,
		queued: Object.fromEntries(LANES.map((l) => [l, queues[l].length])),
		running: [...running].map((r) => ({ name: r.name, lane: r.lane, forMs: Date.now() - r.startedAt, stalled: r.stalled })),
		totals,
		recent: recent.slice(-20),
		slowestWaits: [...recent].sort((a, b) => b.waitMs - a.waitMs).slice(0, 5),
	}),
};
