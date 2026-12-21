/**
 * Our itch.io / GOG / Epic downloads in Steam's own Downloads page, live. The page builds every section from `downloadsStore.AllTransfers`:
 * we wrap that getter (whatever getter is current, so another plugin doing the same still works) and append native-shaped items. Pause and
 * reorder are not supported by the downloader: those buttons do nothing for our rows; remove / ✕ cancels a running one or clears a finished one.
 */
export type DlJob = { state: string; done: number; total: number };
type Src = { jobs: () => Map<number, DlJob>; cancel: (appid: number) => Promise<void>; onChange: (f: () => void) => () => void };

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

/** The top card of the page (name, network, progress) reads Steam's overview: while Steam has no download of its own, ours fills it in. */
function overviewOver(base: any): any {
	const first = [...(src?.jobs() ?? []), ...synthetic][0];
	if (!first || !base || base.update_appid) return base;
	const [id, j] = first;
	const total = Math.max(0, j.total || 0);
	const done = j.state === 'downloading' ? Math.min(j.done || 0, total || j.done || 0) : total;
	const eta = etaOf(id, j);
	const bps = Math.round(speed.get(id)?.bps ?? 0);
	peak = Math.max(peak, bps);
	if (!startedAt.has(id)) startedAt.set(id, Math.floor(Date.now() / 1000));
	return { ...base, update_appid: id, update_state: 'Downloading', update_is_install: true, update_start_time: startedAt.get(id), update_network_bytes_per_second: bps, update_peak_network_bytes_per_second: peak, update_disc_bytes_per_second: bps, progress: stages(done, total, eta), overall_percent_complete: total ? Math.floor((done * 100) / total) : 0, overall_estimated_time_remaining_sec: eta };
}

/** The overview is an observable map entry: writing a copy of it makes the open page read it (and so our getter) again. Never while Steam has its own download. */
function poke(): void {
	const m = store()?.m_DownloadOverview;
	const cur = m?.get?.('0');
	if (cur && !cur.update_appid) m.set('0', { ...cur });
	if (![...(src?.jobs() ?? [])].length) (peak = 0), startedAt.clear();
}

function ours(theirs: any[]): unknown[] {
	const out: unknown[] = [];
	let next = Math.max(-1, ...theirs.map((t) => Number(t?.queue_index ?? -1))) + 1;
	const all = new Map<number, DlJob>([...(src?.jobs() ?? []), ...synthetic]);
	for (const [id, j] of all) {
		const total = Math.max(0, j.total || 0);
		const done = j.state === 'downloading' ? Math.min(j.done || 0, total || j.done || 0) : total;
		out.push(item(id, { active: true, queue_index: next++ }, stages(done, total, etaOf(id, j))));
	}
	for (const id of [...speed.keys()]) if (!all.has(id)) speed.delete(id);
	const now = Date.now();
	for (const [id, at] of completed) {
		if (now - at > KEEP_MS || all.has(id)) completed.delete(id);
		else out.push(item(id, { completed: true, completed_time: Math.floor(at / 1000) }, stages(0, 0, -1)));
	}
	return out;
}

const store = (): any => g().downloadsStore;
const dispatch = (): void => void store()?.m_fnCallbackDownloadItemsChanged?.Dispatch?.(true);

function install(): boolean {
	const s = store();
	if (!s) return false;
	const d = Object.getOwnPropertyDescriptor(s, 'AllTransfers') ?? Object.getOwnPropertyDescriptor(Object.getPrototypeOf(s), 'AllTransfers');
	if (!d?.get) return false;
	const base = d.get;
	const mine = function (this: any) {
		calls++;
		const theirs = base.call(this) as any[];
		return this.BIsViewingLocalClient ? [...theirs, ...ours(theirs)] : theirs;
	};
	mineGetter = mine;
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
	for (const n of ['PauseAppUpdate', 'ResumeAppUpdate', 'MoveAppUpdateUp', 'MoveAppUpdateDown', 'SetQueueIndex', 'QueueAppUpdate']) swap(n, () => undefined);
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
	synthetic.set(id, { state: 'downloading', done: 25, total: 100 });
	const nativeBusy = !!s.m_DownloadOverview?.get?.('0')?.update_appid;
	const row = (s.AllTransfers as any[]).find((t) => t.appid === id);
	const ov = s.CurrentViewingDownloadOverview;
	const overview = { appid: ov?.update_appid, state: ov?.update_state, pct: ov?.overall_percent_complete, got: ov?.progress?.[DOWNLOAD]?.bytes_in_progress };
	synthetic.delete(id);
	startedAt.delete(id);
	const gone = !(s.AllTransfers as any[]).some((t) => t.appid === id);
	return { installed: true, overview, nativeBusy, item: row, gone, keeps: (s.AllTransfers as any[]).length === had };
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
		completed: (): number[] => [...completed.keys()],
	};
	dispatch();
}
