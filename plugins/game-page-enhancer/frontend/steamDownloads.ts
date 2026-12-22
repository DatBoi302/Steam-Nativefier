/**
 * Our itch.io / GOG / Epic downloads in Steam's own Downloads page, live. The page builds every section from `downloadsStore.AllTransfers`:
 * we wrap that getter (whatever getter is current, so another plugin doing the same still works) and append native-shaped items. Its
 * buttons work on ours too: the Pause button of the running one stops the whole queue (that is what Steam's does), a paused or waiting one has
 * "download now", dragging changes the order, ✕ cancels a download or clears a finished one.
 */
import { breaks } from './diag/breaks';

export type DlJob = { state: string; done: number; total: number; order?: number; held?: boolean };
type Src = {
	jobs: () => Map<number, DlJob>;
	cancel: (appid: number) => Promise<void>;
	pause: (appid: number) => Promise<void>;
	resume: (appid: number) => Promise<void>;
	hold: (on: boolean) => Promise<void>;
	move: (appid: number, place: number) => Promise<void>;
	onChange: (f: () => void) => () => void;
};

const g = (): any => globalThis as any;
const STAGES = 7; // EAppUpdateProgress: the page reads the download stage
const DOWNLOAD = 2;
const TYPES = 3; // EAppUpdateContentType: content, workshop, shader
const KEEP_MS = 60 * 60 * 1000;

const completed = new Map<number, number>(); // appid -> ms
const speed = new Map<number, { done: number; at: number; bps: number }>();
const synthetic = new Map<number, DlJob>(); // diagnostics only
let src: Src | undefined;
let calls = 0;
let mineGetter: (() => unknown) | undefined;
let theirsNow: () => any[] = () => [];
/** Steam's own EnableAllDownloads. */
let steamAll: (...a: any[]) => any = () => undefined;
let undo: Array<() => void> = [];
const OV = ['CurrentViewingDownloadOverview', 'LocalDownloadOverview'];
const mineOv: Record<string, () => unknown> = {};
const startedAt = new Map<number, number>();
let peak = 0;

const stages = (done: number, total: number, eta: number) =>
	Array.from({ length: STAGES }, (_, i) => (i === DOWNLOAD ? { bytes_in_progress: done, bytes_total: total, estimated_time_remaining_sec: eta } : { bytes_in_progress: 0, bytes_total: 0, estimated_time_remaining_sec: -1 }));

function item(appid: number, f: Record<string, unknown>, progress: ReturnType<typeof stages>) {
	return {
		appid,
		active: false,
		paused: false,
		completed: false,
		completed_time: 0,
		queue_index: -1,
		deferred_time: 0,
		buildid: 0,
		target_buildid: 0,
		update_result: 0,
		update_error: '',
		launch_on_completion: false,
		is_invalid_os_type: false,
		overall_percent_complete: progress[DOWNLOAD].bytes_total ? Math.floor((progress[DOWNLOAD].bytes_in_progress * 100) / progress[DOWNLOAD].bytes_total) : 0, // what a paused row shows
		update_type_info: Array.from({ length: TYPES }, (_, t) => ({ has_update: t === 0, completed: t === 0 && f.completed === true, progress: t === 0 ? progress : stages(0, 0, -1) })),
		...f,
	};
}

function etaOf(id: number, j: DlJob): number {
	const now = Date.now();
	const s = speed.get(id);
	if (!s) return speed.set(id, { done: j.done, at: now, bps: 0 }), -1;
	const dt = (now - s.at) / 1000;
	if (dt >= 1 && j.done >= s.done) {
		const inst = (j.done - s.done) / dt;
		s.bps = s.bps ? s.bps * 0.7 + inst * 0.3 : inst;
		s.done = j.done;
		s.at = now;
	}
	return s.bps > 0 && j.total > j.done && j.state === 'downloading' ? Math.round((j.total - j.done) / s.bps) : -1;
}

/** Has to wait for another one, or was taken out of the queue by its own pause. The rest: the one that runs, or the first of a paused queue. */
const waits = (j: DlJob) => j.state === 'queued' || (j.state === 'paused' && !j.held);
const doneOf = (j: DlJob) => (['downloading', 'pausing', 'paused', 'queued'].includes(j.state) ? Math.min(j.done || 0, j.total || j.done || 0) : Math.max(0, j.total || 0));
/** A diagnostics probe is reading its made-up rows: nothing may be drawn from them. */
let probing = false;
/** Steam's page crashes on a row whose game is not in the library (one removed while it downloads). */
const inLibrary = (id: number): boolean => probing || breaks.orphan || !!g().appStore?.GetAppOverviewByAppID?.(id);
const inOrder = (): Array<[number, DlJob]> => {
	const rank = (j: DlJob) => (j.state === 'queued' || j.state === 'paused' ? 1 : 0);
	return [...(src?.jobs() ?? []), ...synthetic].filter(([id]) => inLibrary(id)).sort((a, b) => rank(a[1]) - rank(b[1]) || (a[1].order ?? 0) - (b[1].order ?? 0));
};

/** The top card of the page (name, network, progress) reads Steam's overview: while Steam has no download of its own, ours fills it in. */
function overviewOver(base: any): any {
	const first = inOrder().find(([, j]) => !waits(j));
	if (!first || !base || base.update_appid) return base;
	const [id, j] = first;
	// all paused, and Steam has a download of its own: that one is on the card
	if (j.state === 'paused' && theirsNow().some((t) => !t?.completed && Number(t?.queue_index) >= 0)) return base;
	const total = Math.max(0, j.total || 0);
	const done = doneOf(j);
	const eta = etaOf(id, j);
	if (j.state === 'paused') return { ...base, paused: true, update_appid: id, update_state: 'None', update_is_install: true, update_network_bytes_per_second: 0, update_disc_bytes_per_second: 0, progress: stages(done, total, -1), overall_percent_complete: total ? Math.floor((done * 100) / total) : 0, overall_estimated_time_remaining_sec: -1 };
	const bps = Math.round(speed.get(id)?.bps ?? 0);
	peak = Math.max(peak, bps);
	if (!startedAt.has(id)) startedAt.set(id, Math.floor(Date.now() / 1000));
	return { ...base, paused: false, update_appid: id, update_state: 'Downloading', update_is_install: true, update_start_time: startedAt.get(id), update_network_bytes_per_second: bps, update_peak_network_bytes_per_second: peak, update_disc_bytes_per_second: bps, progress: stages(done, total, eta), overall_percent_complete: total ? Math.floor((done * 100) / total) : 0, overall_estimated_time_remaining_sec: eta };
}

/** The overview is an observable map entry: writing a copy of it makes the open page read it (and so our getter) again. Never while Steam has its own download. */
function poke(): void {
	const m = store()?.m_DownloadOverview;
	const cur = m?.get?.('0');
	if (cur && !cur.update_appid) m.set('0', { ...cur });
	if (![...(src?.jobs() ?? [])].length) (peak = 0), startedAt.clear();
}

/** Ours come after what Steam downloads itself. */
const firstPlace = (theirs: any[]) => Math.max(-1, ...theirs.map((t) => Number(t?.queue_index ?? -1))) + 1;

function ours(theirs: any[]): unknown[] {
	const out: unknown[] = [];
	let next = firstPlace(theirs);
	const all = new Map<number, DlJob>(inOrder());
	for (const [id, j] of all) {
		// paused by itself: not in the queue any more, where Steam keeps its own as well
		const out_ = j.state === 'paused' && !j.held;
		const active = j.state !== 'queued' && j.state !== 'paused';
		out.push(item(id, { active, paused: out_, queue_index: out_ ? -1 : next++ }, stages(doneOf(j), Math.max(0, j.total || 0), etaOf(id, j))));
	}
	for (const id of [...speed.keys()]) if (!all.has(id)) speed.delete(id);
	const now = Date.now();
	for (const [id, at] of completed) {
		if (now - at > KEEP_MS || all.has(id)) completed.delete(id);
		else if (inLibrary(id)) out.push(item(id, { completed: true, completed_time: Math.floor(at / 1000) }, stages(0, 0, -1)));
	}
	return out;
}

const store = (): any => g().downloadsStore;
const dispatch = (): void => void (probing || store()?.m_fnCallbackDownloadItemsChanged?.Dispatch?.(true));

function install(): boolean {
	const s = store();
	if (!s) return false;
	const d = Object.getOwnPropertyDescriptor(s, 'AllTransfers') ?? Object.getOwnPropertyDescriptor(Object.getPrototypeOf(s), 'AllTransfers');
	if (!d?.get) return false;
	const base = d.get;
	const mine = function (this: any) {
		calls++;
		const theirs = this === s ? theirsNow() : (base.call(this) as any[]);
		return this.BIsViewingLocalClient ? [...theirs, ...ours(theirs)] : theirs;
	};
	mineGetter = mine;
	theirsNow = () => (base.call(s) as any[]) ?? [];
	Object.defineProperty(s, 'AllTransfers', { configurable: true, get: mine });
	for (const name of OV) {
		const od = Object.getOwnPropertyDescriptor(s, name) ?? Object.getOwnPropertyDescriptor(Object.getPrototypeOf(s), name);
		if (!od?.get || od.get === mineOv[name]) continue;
		const ob = od.get;
		const wrapped = function (this: any) {
			const v = ob.call(this);
			return name === 'LocalDownloadOverview' || this.BIsViewingLocalClient ? overviewOver(v) : v;
		};
		mineOv[name] = wrapped;
		Object.defineProperty(s, name, { configurable: true, get: wrapped });
	}
	return true;
}

/** Another plugin may have replaced our getter: if a read no longer passes through us, wrap what is there now. */
function guard(): void {
	const s = store();
	if (!s) return;
	const before = calls;
	void s.AllTransfers;
	if (calls === before) install();
}

function wrapClient(): void {
	const d = g().SteamClient?.Downloads;
	if (!d) return;
	const own = (id: unknown): boolean => {
		const n = Number(id) >>> 0;
		return !!src && (src.jobs().has(n) || completed.has(n));
	};
	const swap = (name: string, mine: (id: number, orig: (...a: any[]) => any, rest: any[]) => any): void => {
		const orig = d[name];
		if (typeof orig !== 'function') return;
		d[name] = (id: number, ...rest: any[]) => (own(id) ? mine(Number(id) >>> 0, orig, rest) : orig.call(d, id, ...rest));
		undo.push(() => void (d[name] = orig));
	};
	swap('RemoveFromDownloadList', (id) => {
		if (src?.jobs().has(id)) void src.cancel(id);
		completed.delete(id);
		dispatch();
	});
	swap('PauseAppUpdate', (id) => void src?.pause(id));
	swap('ResumeAppUpdate', (id) => void (completed.has(id) || breaks.pausebtn || src?.resume(id)));
	swap('QueueAppUpdate', (id) => void (completed.has(id) || src?.move(id, 999)));
	swap('SetQueueIndex', (id, _orig, rest) => void src?.move(id, Math.max(0, Number(rest[0]) - firstPlace(theirsNow()))));
	// the Pause / Resume button of the one on top and "Pause all" name no game. Steam is only told when it has something to pause itself:
	// its switch stays set for whatever it downloads next
	const all = d.EnableAllDownloads;
	if (typeof all === 'function') {
		steamAll = (...a) => all.apply(d, a);
		const mine = (on: boolean, client?: string, ...rest: any[]) => {
			const here = client === undefined || String(client) === '0';
			const own = here && !!src?.jobs().size;
			if (own && !breaks.pausebtn) void src?.hold(!on);
			const theirs = !here || !own || theirsNow().some((t) => !t?.completed);
			return theirs ? steamAll(on, client, ...rest) : undefined;
		};
		d.EnableAllDownloads = mine;
		undo.push((): void => void (d.EnableAllDownloads = all));
	}
}

export function noteDone(appid: number): void {
	completed.set(appid >>> 0, Date.now());
}

/** Diagnostics: one synthetic running download, read back through the store; says what the page would get. */
export function probe(): { installed: boolean; item?: any; gone?: boolean; keeps?: boolean; overview?: any; nativeBusy?: boolean } {
	const s = store();
	if (!s || !mineGetter) return { installed: false };
	const id = 4000000099;
	const had = (s.AllTransfers as any[]).length;
	probing = true;
	synthetic.set(id, { state: 'downloading', done: 25, total: 100 });
	const nativeBusy = !!s.m_DownloadOverview?.get?.('0')?.update_appid;
	const row = (s.AllTransfers as any[]).find((t) => t.appid === id);
	const ov = s.CurrentViewingDownloadOverview;
	const overview = { appid: ov?.update_appid, state: ov?.update_state, pct: ov?.overall_percent_complete, got: ov?.progress?.[DOWNLOAD]?.bytes_in_progress };
	synthetic.delete(id);
	startedAt.delete(id);
	probing = false;
	const gone = !(s.AllTransfers as any[]).some((t) => t.appid === id);
	return { installed: true, overview, nativeBusy, item: row, gone, keeps: (s.AllTransfers as any[]).length === had };
}

/** Diagnostics: does a download whose game is not in the library stay off the page? */
export function probeOrphan(): boolean {
	const id = 4000000094;
	synthetic.set(id, { state: 'downloading', done: 25, total: 100 });
	try {
		return !(store()?.AllTransfers as any[] | undefined)?.some((t) => t.appid === id) && store()?.LocalDownloadOverview?.update_appid !== id;
	} finally {
		synthetic.delete(id);
		speed.delete(id), startedAt.delete(id);
	}
}

/** Diagnostics: three made-up downloads (running, waiting, paused) and every button of the page pressed on them, then beside a made-up one of Steam's. Nothing reaches Steam. */
export function probeControls(): { skipped?: string; rows?: Record<string, unknown>[]; held?: unknown; pressed?: string[]; beside?: Record<string, unknown> } {
	const s = store();
	const d = g().SteamClient?.Downloads;
	if (!s || !mineGetter || !src || !d) return { skipped: 'not running' };
	if (theirsNow().some((t) => !t?.completed) || src.jobs().size) return { skipped: 'a download is going on' };
	const [a, b, c] = [4000000096, 4000000097, 4000000098];
	const pressed: string[] = [];
	const say = (what: string) => async (...v: unknown[]): Promise<void> => void pressed.push([what, ...v].join(' '));
	const real = src;
	const realTheirs = theirsNow;
	const realAll = steamAll;
	const fake = new Map<number, DlJob>([
		[c, { state: 'paused', done: 5, total: 10, order: 1 }],
		[b, { state: 'queued', done: 0, total: 10, order: 3 }],
		[a, { state: 'downloading', done: 1, total: 10, order: 2 }],
	]);
	src = { jobs: () => fake, cancel: say('cancel'), pause: say('pause'), resume: say('resume'), hold: say('hold'), move: say('move'), onChange: real.onChange };
	probing = true;
	try {
		const pick = () => (s.AllTransfers as any[]).filter((t) => fake.has(t.appid)).map((t) => ({ id: t.appid - a, active: t.active, paused: t.paused, place: t.queue_index, pct: t.overall_percent_complete }));
		const rows = pick();
		d.PauseAppUpdate(a, '0');
		d.ResumeAppUpdate(c, '0');
		d.SetQueueIndex(b, 0, '0');
		d.RemoveFromDownloadList(b, '0');
		d.EnableAllDownloads(false, '0');
		fake.set(a, { state: 'paused', held: true, done: 1, total: 10, order: 2 });
		const ov = s.CurrentViewingDownloadOverview;
		const held = { rows: pick(), paused: ov?.paused, appid: ov?.update_appid - a };
		d.EnableAllDownloads(true, '0');
		const first = [...pressed];
		// beside a download of Steam's own, everything paused
		pressed.length = 0;
		steamAll = (on) => void pressed.push('steam ' + on);
		theirsNow = () => [{ appid: 4000000095, queue_index: 0, completed: false, active: false, paused: false }];
		const top = s.CurrentViewingDownloadOverview?.update_appid ?? 0;
		const places = pick();
		d.SetQueueIndex(b, 2, '0');
		d.EnableAllDownloads(false, '0');
		return { rows, held, pressed: first, beside: { top: fake.has(top), places, pressed: [...pressed] } };
	} finally {
		src = real;
		theirsNow = realTheirs;
		steamAll = realAll;
		probing = false;
		for (const id of [a, b, c]) speed.delete(id), startedAt.delete(id);
		dispatch();
	}
}

export function stopSteamDownloads(): void {
	const s = store();
	if (s && mineGetter && Object.getOwnPropertyDescriptor(s, 'AllTransfers')?.get === mineGetter) Reflect.deleteProperty(s, 'AllTransfers');
	for (const name of OV) if (s && Object.getOwnPropertyDescriptor(s, name)?.get === mineOv[name]) Reflect.deleteProperty(s, name);
	undo.forEach((f) => f());
	undo = [];
	mineGetter = undefined;
	src = undefined; // another plugin's getter may still pass through ours: it must add nothing then
	completed.clear();
	dispatch();
}

export function startSteamDownloads(source: Src): void {
	g().__gpeDownloads?.stop?.();
	src = source;
	if (!install()) console.warn("[GamePageEnhancer] Steam's downloads store was not found: our downloads stay off its page");
	wrapClient();
	const off = source.onChange(() => (guard(), poke(), dispatch()));
	g().__gpeDownloads = {
		stop: (): void => (off(), stopSteamDownloads()),
		probe,
		probeControls,
		probeOrphan,
		completed: (): number[] => [...completed.keys()],
	};
	dispatch();
}
