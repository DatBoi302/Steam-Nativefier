import { asJson } from './bridge';
import { breaks } from './diag/breaks';
import { cancelDownload, downloadOf, onDownloads } from './itchInstall';
import { careGame, lastWork, onCare, running, startWork } from './storeUpdates';

/**
 * The DLC the account owns for a store game that was installed from here (Epic, GOG, Xbox): one list for the box on its page (dlcBox.tsx) and
 * for its window (dlcPage.tsx). As in Steam a tick is all it takes; several can be ticked, they are worked through one after the other.
 */
export type Dlc = { app: string; title: string; size?: number; have?: boolean; /** GOG: only its own installer can put it there */ setup?: boolean; /** no files of its own: the game unlocks it */ none?: boolean; pic?: string; /** since when it is owned, in seconds */ added?: number };
export type Owned = { list: Dlc[]; at: number; state?: 'asking' | 'signedOut' | 'offline' };

const KEY = 'gpe-dlc-known';
const kept = (): Record<string, Owned> => {
	try {
		return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
	} catch {
		return {};
	}
};
const known = new Map<number, Owned>(Object.entries(kept()).map(([k, v]) => [Number(k), { list: Array.isArray(v.list) ? v.list : [], at: v.at }]));
const listeners = new Set<() => void>();
export function onDlc(f: () => void) {
	listeners.add(f);
	return (): void => void listeners.delete(f);
}
const emit = (): void => listeners.forEach((f) => f());
function put(k: number, o: Owned): void {
	known.set(k, o);
	if (!o.state) {
		const all = [...known].filter(([, v]) => v.at).sort(([, a], [, b]) => b.at - a.at).slice(0, 80);
		localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(all.map(([id, v]) => [id, { list: v.list, at: v.at }]))));
	}
	emit();
}
/** What is known now; it can be from an earlier day until `loadDlc` is done. */
/** Run diagnostics: a made-up list for one game, or none again. */
const pretended = new Map<number, Owned>();
export function pretendDlc(appid: number, list?: Dlc[]): void {
	if (list) pretended.set(appid >>> 0, { list, at: 1 });
	else pretended.delete(appid >>> 0);
	emit();
}
export const dlcOf = (appid: number): Owned | undefined => pretended.get(appid >>> 0) ?? (careGame(appid) ? known.get(appid >>> 0) : undefined);

const later = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Answer = { ok: boolean; list?: Dlc[]; busy?: boolean; reason?: string };
const asked = new Map<number, Promise<void>>();
/** Asks the store and looks which of it is on the PC. */
export function loadDlc(appid: number, force = false): Promise<void> {
	const k = appid >>> 0;
	if (pretended.has(k)) return Promise.resolve();
	const now = asked.get(k);
	if (now) return now;
	const p = ask(k, force)
		.catch(() => put(k, { ...(known.get(k) ?? { list: [], at: 0 }), state: 'offline' }))
		.finally(() => asked.delete(k));
	asked.set(k, p);
	return p;
}
async function ask(k: number, force: boolean): Promise<void> {
	const c = careGame(k);
	if (!c || c.store === 'itch') return;
	const was = known.get(k);
	put(k, { list: was?.list ?? [], at: was?.at ?? 0, state: 'asking' });
	for (let n = 0; n < 160; n++) {
		const r = asJson<Answer>(await (c.store === 'gog' ? backend.care_gog_dlc(k) : c.store === 'xbox' ? backend.xbox_dlc(c.game) : backend.care_dlc(c.game, force && n === 0)));
		let list = Array.isArray(r?.list) ? r.list : [];
		if (c.store === 'epic' && r?.ok) {
			const d = asJson<{ dlc?: Dlc[] }>(await backend.care_details(k, c.store, c.game));
			const here = new Map((Array.isArray(d?.dlc) ? d.dlc : []).map((x) => [x.app, x]));
			list = [...list.map((x) => ({ ...x, have: here.has(x.app), size: here.get(x.app)?.size ?? x.size })), ...[...here.values()].filter((x) => !list.some((y) => y.app === x.app)).map((x) => ({ ...x, have: true }))];
		}
		if (r?.ok && !r.busy) return put(k, { list, at: Math.floor(Date.now() / 1000) });
		if (r?.ok && list.length) put(k, { list, at: was?.at ?? 0, state: 'asking' });
		if (!r?.busy) return put(k, { ...(known.get(k) ?? { list: [], at: 0 }), state: r?.reason === 'signedOut' ? 'signedOut' : 'offline' });
		await later(c.store === 'epic' ? 1500 : 700);
	}
	put(k, { ...(known.get(k) ?? { list: [], at: 0 }), state: 'offline' });
}

// ---- ticks ------------------------------------------------------------------------------------------------------------------------------------

type Wish = { d: Dlc; on: boolean; doing?: boolean };
const wishes = new Map<number, Wish[]>();
const faults = new Map<number, string>();
export const wishOf = (appid: number, app: string): Wish | undefined => wishes.get(appid >>> 0)?.find((w) => w.d.app === app);
export const waiting = (appid: number): number => wishes.get(appid >>> 0)?.filter((w) => !w.doing).length ?? 0;
export const dlcFault = (appid: number): string => faults.get(appid >>> 0) ?? '';

/** The list of ticks after one more click; undefined: that one is being added right now, so the click stops it. */
export function nextWishes(list: Wish[], d: Dlc, on: boolean): Wish[] | undefined {
	const w = list.find((x) => x.d.app === d.app);
	if (w?.doing) return w.on && !on ? undefined : list;
	const rest = list.filter((x) => x.d.app !== d.app);
	return on === !!d.have && !breaks.dlctick ? rest : [...rest, { d, on }];
}
export function setDlc(appid: number, d: Dlc, on: boolean): void {
	const k = appid >>> 0;
	faults.delete(k);
	const next = nextWishes(wishes.get(k) ?? [], d, on);
	if (!next) return void cancelDownload(k);
	wishes.set(k, next);
	emit();
	void pump(k);
}
const starting = new Set<number>();
async function pump(k: number): Promise<void> {
	const w = wishes.get(k)?.[0];
	if (!w || w.doing || starting.has(k) || downloadOf(k)) return;
	starting.add(k);
	await asked.get(k); // the list is being read again
	const bad = running(k) ? 'The game is running. Close it first.' : await startWork(k, w.on ? 'add' : 'remove', { app: w.d.app, title: w.d.title }).catch(() => 'It could not be started.');
	starting.delete(k);
	if (bad) {
		faults.set(k, bad);
		wishes.delete(k);
	} else w.doing = true;
	emit();
}
/** The one that was worked on is through: what became of it, then the next. */
function settle(): void {
	for (const [k, list] of wishes) {
		const w = list[0];
		if (!w) {
			wishes.delete(k);
			continue;
		}
		if (!w.doing) {
			void pump(k);
			continue;
		}
		const l = lastWork(k);
		if (downloadOf(k) || l?.state === 'running') continue;
		const done = l?.state === 'done';
		if (l?.state === 'error') faults.set(k, `${w.d.title}: ${l.error ?? 'it did not work'}`);
		const o = known.get(k);
		if (done && o) put(k, { ...o, list: o.list.map((x) => (x.app === w.d.app ? { ...x, have: w.on } : x)) });
		if (done && list.length > 1) {
			wishes.set(k, list.slice(1));
			void pump(k);
		} else {
			wishes.delete(k);
			void loadDlc(k);
		}
		emit();
	}
}
export function startDlc(): void {
	const g = globalThis as any;
	g.__gpeDlcOff?.();
	const a = onCare(settle);
	const b = onDownloads(settle);
	g.__gpeDlcOff = () => (a(), b());
}
