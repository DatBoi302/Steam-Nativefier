/**
 * What the "Plugins & themes" window knows and does (the window: homebrewWindow.tsx).
 *
 * The catalogue is steambrew.app's own, read live through the backend (homebrew.lua keeps the last list for when the site is away). Installing,
 * updating, switching on and removing are Millennium's own functions; its progress messages arrive at `PLUGIN_LIST.core.InstallerMessageEmitter`,
 * which is listened to only while a job runs.
 */
import { asJson } from './bridge';
import { breaks } from './diag/breaks';

const g = globalThis as any;
const SITE = 'https://steambrew.app';
const OURS = 'dev.hudock.gamepageenhancer';

export type Item = {
	kind: 'theme' | 'plugin';
	id: string;
	/** plugins: the name Millennium knows it by */
	key?: string;
	name: string;
	by: string;
	repo: string;
	text: string;
	version: string;
	downloads: number;
	at: string;
	size?: string;
	picture?: string;
	big?: string;
	tags: string[];
	github?: boolean;
	stars?: number;
	readme?: string;
};
export type Here = {
	at: 'none' | 'off' | 'on' | 'theme' | 'use';
	update?: boolean;
	/** themes: the folder Millennium knows it by */
	native?: string;
	dir?: string;
	ours?: boolean;
	version?: string;
};
export type Work = { text: string; percent?: number; error?: string };

export const core = (name: string): ((...a: unknown[]) => Promise<any>) | null => {
	const f = g.MILLENNIUM_API?.ffi;
	return typeof f === 'function' ? async (...a: unknown[]) => parse(await f('core', name)(...a)) : null;
};
const parse = (v: unknown): any => {
	if (typeof v !== 'string') return v;
	try {
		return JSON.parse(v);
	} catch {
		return v;
	}
};
const call = (name: string, ...a: unknown[]): Promise<any> => {
	const f = core(name);
	if (!f) return Promise.reject(new Error('Millennium did not offer it'));
	return f(...a);
};
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const low = (s?: string): string => String(s ?? '').toLowerCase();

// ---------------------------------------------------------------------------------------------------------------- what is shown

type State = { items: Item[]; live: boolean; listAt: number; loading: boolean; failed: boolean; here: Map<string, Here>; work: Map<string, Work> };
export const state: State = { items: [], live: true, listAt: 0, loading: false, failed: false, here: new Map(), work: new Map() };
const listeners = new Set<() => void>();
export const onHomebrew = (f: () => void): (() => void) => {
	listeners.add(f);
	return () => void listeners.delete(f);
};
const tell = (): void => listeners.forEach((f) => f());

/** Things on this PC that the site does not list, so that "Installed" shows everything. */
let extra: Item[] = [];
export const allItems = (): Item[] => [...state.items, ...extra];
export const updatesOf = (): Item[] => allItems().filter((i) => state.here.get(i.id)?.update);

const sameTheme = (i: Item, t: any): boolean => i.kind === 'theme' && low(i.by) === low(t?.data?.github?.owner) && low(i.repo) === low(t?.data?.github?.repo_name);

/** Reads what is installed, what is on, and what has an update. */
export async function lookHere(force = false): Promise<void> {
	const [plugins, themes, active, updates] = await Promise.all([
		call('Core_FindAllPlugins').catch(() => []),
		call('Core_FindAllThemes').catch(() => []),
		call('Core_GetActiveTheme').catch(() => null),
		call('Core_GetUpdates', force).catch(() => null),
	]);
	const here = new Map<string, Here>();
	const more: Item[] = [];
	const newer = [...(updates?.plugins ?? []), ...(updates?.starPlugins ?? [])].flat().filter((u: any) => u?.hasUpdate);
	const added = readAdded();
	for (const p of Array.isArray(plugins) ? plugins : []) {
		const key = String(p?.data?.name ?? '');
		if (!key) continue;
		const dir = String(p.path ?? '').split(/[\\/]/).pop() ?? '';
		let item = state.items.find((i) => i.kind === 'plugin' && i.key === key);
		const from = added.find((a) => a.kind === 'plugin' && a.key === key);
		if (!item) more.push((item = { kind: 'plugin', id: from ? `gh:${from.repo}` : `here:${key}`, key, name: String(p.data.common_name ?? key), by: from?.repo.split('/')[0] ?? '', repo: from?.repo.split('/')[1] ?? '', text: String(p.data.description ?? ''), version: String(p.data.version ?? ''), downloads: 0, at: '', tags: [], github: !!from }));
		const u = newer.find((x: any) => x.pluginDirectory === dir || x.pluginInfo?.pluginJson?.name === key);
		here.set(item.id, { at: p.enabled ? 'on' : 'off', dir, ours: key === OURS, version: String(p.data.version ?? ''), update: key !== OURS && (!!u || (!!item.github && !!from?.newer)) });
	}
	for (const t of Array.isArray(themes) ? themes : []) {
		const native = String(t?.native ?? '');
		if (!native) continue;
		let item = state.items.find((i) => sameTheme(i, t));
		const d = t.data ?? {};
		const from = added.find((a) => a.kind === 'theme' && low(a.repo) === low(`${d.github?.owner}/${d.github?.repo_name}`));
		if (!item) more.push((item = { kind: 'theme', id: from ? `gh:${from.repo}` : `here:theme:${native}`, github: !!from, name: String(d.name ?? native), by: String(d.github?.owner ?? d.author ?? ''), repo: String(d.github?.repo_name ?? ''), text: String(d.description ?? ''), version: String(d.version ?? ''), downloads: 0, at: '', tags: [], picture: https(d.header_image), big: https(d.splash_image) }));
		here.set(item.id, { at: active?.native === native ? 'use' : 'theme', native, version: String(d.version ?? ''), update: (updates?.themes ?? []).some((x: any) => x?.native === native) });
	}
	extra = more;
	state.here = here;
	tell();
}
const https = (u: unknown): string | undefined => (typeof u === 'string' && /^https:\/\//.test(u) ? u : undefined);

let forcedAt = 0;
/** Fills the window: what is known at once, then the live list, then a fresh look for updates (every half hour at most). */
export async function load(away = false): Promise<void> {
	state.loading = true;
	state.failed = false;
	tell();
	try {
		const r = asJson<{ ok: boolean; live?: boolean; at?: number; items?: Item[] }>(await backend.homebrew_catalogue(away));
		if (r.ok && r.items?.length) {
			state.items = r.items.map((i) => ({ ...i, tags: Array.isArray(i.tags) ? i.tags : [] }));
			state.live = !!r.live;
			state.listAt = (r.at ?? 0) * 1000;
		} else state.failed = true;
	} catch {
		state.failed = true;
	}
	state.loading = false;
	await lookHere();
	if (!away && Date.now() - forcedAt > 30 * 60_000) {
		forcedAt = Date.now();
		await lookAdded();
		await lookHere(true);
	}
}

export type Details = { readme: string; url?: string; size?: number; needs?: boolean };
const details = new Map<string, Promise<Details>>();
/** The long description, and for a plugin where its file is. */
export function detailsOf(i: Item): Promise<Details> {
	if (i.github || i.id.startsWith('here:')) return Promise.resolve({ readme: i.readme ?? '' });
	let d = details.get(i.id);
	if (!d) {
		d = (async () => {
			const r = await fetch(`${SITE}/api/${i.kind === 'plugin' ? 'v1/plugin' : 'v2/details'}/${i.id}`);
			if (!r.ok) throw new Error(`steambrew.app answered ${r.status}`);
			const v = await r.json();
			const own = i.kind === 'plugin' ? v.pluginJson : v.skin_data;
			const needs = [own?.requires, own?.dependencies].some((x) => Array.isArray(x) && x.length > 0);
			return { readme: String(v.readme ?? v.read_me ?? ''), url: typeof v.downloadUrl === 'string' ? SITE + v.downloadUrl : undefined, size: Number(v.fileSize) || 0, needs };
		})();
		details.set(i.id, d);
		d.catch(() => details.delete(i.id)); // asked again next time
	}
	return d;
}
export const pageOf = (i: Item): string | undefined => (i.github || i.id.startsWith('here:') ? undefined : `${SITE}/${i.kind}/${i.id}`);
export const sourceOf = (i: Item): string | undefined => (i.by && i.repo ? `https://github.com/${i.by}/${i.repo}` : undefined);

// ---------------------------------------------------------------------------------------------------------------- Millennium's progress

type Step = { progress: number; isComplete: boolean; success: boolean };
const steps = new Map<number, Step>();
const waiting = new Map<number, (s: Step) => void>();
let users = 0;
let theirs: any = null;
function listen(): () => void {
	const c = g.PLUGIN_LIST?.core;
	if (!users++ && typeof c?.InstallerMessageEmitter === 'function') {
		const old = (theirs = c.InstallerMessageEmitter);
		c.InstallerMessageEmitter = function (status: unknown, progress: number, isComplete: boolean, success = true, opId = 0, ...rest: unknown[]) {
			const s = { progress: Number(progress) || 0, isComplete: !!isComplete, success: success !== false };
			steps.set(opId, s);
			waiting.get(opId)?.(s);
			return old.call(this, status, progress, isComplete, success, opId, ...rest);
		};
	}
	return () => {
		if (--users || !theirs) return;
		if (c) c.InstallerMessageEmitter = theirs;
		theirs = null;
		steps.clear();
	};
}
/** Follows one job to its end. `there`: a second way to know, should Millennium's messages change. */
async function follow(r: any, show: (p?: number) => void, there: () => Promise<boolean>): Promise<void> {
	if (r === false || r?.success === false) throw new Error(String(r?.message ?? r?.error ?? 'Millennium refused'));
	const id = Number(r?.opId ?? -1);
	let end: Step | undefined;
	const see = (s: Step): void => {
		show(s.progress);
		if (s.isComplete) end = s;
	};
	if (steps.has(id)) see(steps.get(id)!);
	waiting.set(id, see);
	try {
		for (let i = 0; i < 720 && !end; i++) {
			await wait(250);
			if (!end && !steps.has(id) && i % 8 === 7 && (await there())) return;
		}
	} finally {
		waiting.delete(id);
	}
	if (!end) throw new Error('it took too long');
	if (!end.success) throw new Error('Millennium could not finish it');
}

// ---------------------------------------------------------------------------------------------------------------- doing things

async function job(i: Item, text: string, f: (show: (p?: number) => void) => Promise<void>): Promise<boolean> {
	const now = state.work.get(i.id);
	if (now && !now.error) return false;
	const show = (percent?: number): void => {
		state.work.set(i.id, { text, percent });
		tell();
	};
	show();
	const stop = listen();
	try {
		await f(show);
		state.work.delete(i.id);
		await lookHere();
		return true;
	} catch (e) {
		state.work.set(i.id, { text, error: String((e as Error)?.message ?? e) });
		tell();
		return false;
	} finally {
		stop();
	}
}
const pluginHere = async (key?: string): Promise<any> => ((await call('Core_FindAllPlugins')) as any[]).find((p) => p?.data?.name === key);

const WHY: Record<string, string> = {
	link: 'That is not a GitHub link.',
	missing: 'GitHub has no such project, or it is private.',
	busy: 'GitHub answers no more questions for now. Try again in an hour.',
	offline: 'GitHub could not be reached.',
	neither: 'This is neither a Steam theme nor a Millennium plugin.',
	nofile: 'This plugin has no release that can be installed.',
	loose: 'Its zip is not packed the way a plugin should be, so it was not installed.',
	notplugin: 'Its zip holds no plugin.',
	damaged: 'The download is damaged.',
	download: 'The download did not work.',
	curl: 'The download could not be started.',
	exists: 'A file with this name is already in Millennium’s plugins folder.',
	write: 'Windows did not let the file be written.',
	failed: 'Something went wrong.',
};
export const whyText = (w?: string): string => WHY[w ?? ''] ?? WHY.failed;

/** Installs (`star`: the backend already put it into Millennium's folder), or installs the newer version of something that came from GitHub. */
export const install = (i: Item, again = false, later?: string[]): Promise<boolean> =>
	job(i, again ? 'Updating' : 'Installing', async (show) => {
		if (i.kind === 'theme') {
			if ((await detailsOf(i).catch(() => null))?.needs) throw new Error('it needs plugins too: install it from its page on steambrew.app');
			await follow(await call('Core_InstallTheme', i.by, i.repo), show, async () => ((await call('Core_FindAllThemes')) as any[]).some((t) => sameTheme(i, t)));
			if (!i.github) void fetch(`${SITE}/api/bump/theme/${i.id}`).catch(() => undefined); // the download count, as Millennium's own installer does
		} else if (i.github) {
			const r = asJson<{ ok: boolean; why?: string; item?: Item; package?: { url: string; size: number } }>(await backend.homebrew_github(`${i.by}/${i.repo}`));
			if (!r.ok || !r.package) throw new Error(whyText(r.why));
			const before = new Set(((await call('Core_FindAllPlugins')) as any[]).map((p) => p?.data?.name));
			let z = asJson<{ ok?: boolean; busy?: boolean; why?: string; star?: boolean; folder?: string }>(await backend.homebrew_package(r.package.url, again));
			while (z.ok || z.busy) {
				await wait(400);
				z = asJson(await backend.homebrew_package_state());
				if (!z.busy) break;
			}
			if (!z.ok) throw new Error(whyText(z.why));
			const on = again && state.here.get(i.id)?.at === 'on';
			if (on) await call('Core_KillPluginBackend', i.key);
			try {
				if (!z.star) await follow(await call('Core_InstallPlugin', r.package.url, r.package.size), show, async () => !!(await pluginHere(i.key)));
			} catch (e) {
				if (on && later) later.push(i.key!); // the old version runs again
				else if (on) await turn([i.key!], true);
				throw e;
			}
			const now = (await call('Core_FindAllPlugins')) as any[];
			// told by the file or folder it came as: some plugins call themselves something else than their page does
			const mine = now.find((p) => String(p?.path ?? '').split(/[\\/]/).pop() === z.folder) ?? now.find((p) => !before.has(p?.data?.name));
			i.key = mine?.data?.name;
			if (!i.key) throw new Error('Millennium does not list it');
			i.version = r.item?.version ?? i.version; // the release's, which is what a newer one is told by
			remember(i);
			if (on && later) later.push(i.key);
			else if (on) await turn([i.key], true);
		} else {
			const d = await detailsOf(i);
			if (d.needs) throw new Error('it needs other plugins too: install it from its page on steambrew.app');
			if (!d.url) throw new Error('steambrew.app sent no file for it');
			await follow(await call('Core_InstallPlugin', d.url, d.size ?? 0), show, async () => !!(await pluginHere(i.key)));
		}
		if (i.github && i.kind === 'theme') remember(i);
	});

/** `later`: collects the plugins to start again, for when several are updated (each start reloads Steam's window). */
export const update = (i: Item, later?: string[]): Promise<boolean> => {
	const h = state.here.get(i.id);
	if (i.github && i.kind === 'plugin') return install(i, true, later);
	return job(i, 'Updating', async (show) => {
		if (i.kind === 'theme') {
			await follow(await call('Core_DownloadThemeUpdate', h?.native), show, async () => false);
		} else {
			const all = await call('Core_GetUpdates', false);
			const u = [...(all?.plugins ?? []), ...(all?.starPlugins ?? [])].flat().find((x: any) => x?.pluginDirectory === h?.dir);
			if (!u?.pluginInfo?.commitId) throw new Error('Millennium no longer offers this update');
			const on = h?.at === 'on';
			if (on) await call('Core_KillPluginBackend', i.key);
			try {
				await follow(await call('Core_DownloadPluginUpdate', u.id, u.pluginDirectory, u.pluginInfo.commitId), show, async () => false);
			} finally {
				// starts it again, updated or not
				if (on && later) later.push(i.key!);
				else if (on) await turn([i.key!], true);
			}
		}
		await call('Core_GetUpdates', true).catch(() => null);
	});
};
export async function updateAll(of: Item[] = updatesOf()): Promise<void> {
	// one after the other, the theme last: Steam may want to reload for it
	const later: string[] = [];
	try {
		for (const i of [...of].sort((a, b) => a.kind.localeCompare(b.kind))) await update(i, later);
	} finally {
		if (later.length) await turn(later, true);
	}
}

// Millennium reloads Steam's window for a plugin that goes on or off, and for a theme: the window comes back where it was
const BACK = 'gpe-homebrew-back';
let place: () => { tab: Tab; id?: string } | null = () => null;
export const whereIs = (f: typeof place): void => void (place = f);
const comeBack = (): void => {
	const p = place();
	if (p) sessionStorage.setItem(BACK, JSON.stringify({ ...p, at: Date.now() }));
};
/** Where the window was when Steam's window reloaded for one of its jobs (asked once). */
export function cameBack(): { tab: Tab; id?: string } | null {
	const v = parse(sessionStorage.getItem(BACK) ?? 'null');
	sessionStorage.removeItem(BACK);
	return v && Date.now() - v.at < 90_000 ? v : null;
}

const turn = (keys: string[], enabled: boolean): Promise<unknown> => (comeBack(), call('Core_ChangePluginStatus', JSON.stringify(keys.map((plugin_name) => ({ plugin_name, enabled })))));
export const switchOn = (i: Item, on: boolean): Promise<boolean> =>
	job(i, on ? 'Turning on' : 'Turning off', async () => {
		await turn([i.key!], on);
		// no reload: nothing to come back from
		setTimeout(() => sessionStorage.removeItem(BACK), 20_000);
		if (!!(await pluginHere(i.key))?.enabled !== on) throw new Error(on ? 'Millennium did not turn it on' : 'Millennium did not turn it off');
	});

/** Millennium's name for "no theme". */
const NONE = 'default';
/** Makes a theme the one Steam wears, or takes it off (`on` false: Steam's own look); Steam's window reloads for it, as with Millennium's own list. */
export const wear = (i: Item, on = true): Promise<boolean> =>
	job(i, on ? 'Applying' : 'Turning off', async () => {
		const native = on ? state.here.get(i.id)?.native : NONE;
		await call('Core_ChangeActiveTheme', native);
		if (((await call('Core_GetActiveTheme'))?.native ?? NONE) !== native) throw new Error('Millennium kept the old theme');
		comeBack();
		g.SteamClient.Browser.RestartJSContext();
	});

/** Can it be switched off from here? Not this plugin: the window would go with it. */
export const canTurnOff = (h?: Here): boolean => !!h && !h.ours && (h.at === 'on' || h.at === 'use');
export const turnOff = (i: Item): Promise<boolean> => (i.kind === 'theme' ? wear(i, false) : switchOn(i, false));

export const remove = (i: Item): Promise<boolean> =>
	job(i, 'Removing', async () => {
		const h = state.here.get(i.id);
		if (!h) throw new Error('It is not installed');
		if (h.ours || h.at === 'use') throw new Error('It is in use');
		if (i.kind === 'theme') {
			await call('Core_UninstallTheme', i.by, i.repo);
			if (((await call('Core_FindAllThemes')) as any[]).some((t) => t?.native === h?.native)) throw new Error('Millennium did not remove it');
		} else {
			if (h?.at === 'on') await turn([i.key!], false);
			await call('Core_UninstallPlugin', i.key);
			if (await pluginHere(i.key)) throw new Error('Millennium did not remove it');
		}
		saveAdded(readAdded().filter((a) => `gh:${a.repo}` !== i.id && (!i.key || a.key !== i.key) && low(a.repo) !== low(`${i.by}/${i.repo}`)));
	});

// ---------------------------------------------------------------------------------------------------------------- from GitHub

type Added = { repo: string; kind: Item['kind']; key?: string; version: string; newer?: boolean };
const KEY = 'gpe-homebrew-github';
function readAdded(): Added[] {
	const v = parse(localStorage.getItem(KEY) ?? '[]');
	return Array.isArray(v) ? v : [];
}
const saveAdded = (v: Added[]): void => (v.length ? localStorage.setItem(KEY, JSON.stringify(v)) : localStorage.removeItem(KEY));
const remember = (i: Item): void => saveAdded([...readAdded().filter((a) => a.repo !== `${i.by}/${i.repo}`), { repo: `${i.by}/${i.repo}`, kind: i.kind, key: i.key, version: i.version }]);

export async function lookUp(text: string): Promise<{ item?: Item; can: boolean; why?: string }> {
	const r = asJson<{ ok: boolean; why?: string; item?: Item }>(await backend.homebrew_github(text));
	if (!r.item) return { can: false, why: whyText(r.why) };
	const item: Item = { ...r.item, tags: [] };
	const listed = state.items.find((i) => i.kind === item.kind && low(i.by) === low(item.by) && low(i.repo) === low(item.repo));
	return { item: listed ?? item, can: r.ok || !!listed, why: r.ok || listed ? undefined : whyText(r.why) };
}
/** Is there a newer release of a plugin that came from GitHub? (Themes: Millennium looks itself.) */
async function lookAdded(): Promise<void> {
	const newer = new Map<string, boolean>();
	for (const a of readAdded().filter((x) => x.kind === 'plugin').slice(0, 10)) {
		const r = asJson<{ ok: boolean; item?: Item }>(await backend.homebrew_github(a.repo));
		if (r.ok && r.item?.version) newer.set(`${a.repo} ${a.version}`, r.item.version !== a.version);
	}
	// read again: something may have been added, updated or removed meanwhile
	if (newer.size) saveAdded(readAdded().map((a) => ({ ...a, newer: newer.get(`${a.repo} ${a.version}`) ?? a.newer })));
}

// ---------------------------------------------------------------------------------------------------------------- lists

export type Sort = 'popular' | 'new' | 'old' | 'name' | 'eman';
/** What of a list is shown: everything on the site, what is installed here, or only what is in use. */
export type Only = '' | 'here' | 'use' | 'upd';
export const inUse = (i: Item): boolean => ['on', 'use'].includes(state.here.get(i.id)?.at ?? '');
/** How the lists were last looked at: kept while Steam runs, so also over the reload that turning a plugin on brings. */
const VIEW = 'gpe-homebrew-view';
export type View = { sort: Sort; only: Only };
export function readView(): View {
	const v = parse(sessionStorage.getItem(VIEW) ?? 'null');
	return { sort: ['popular', 'new', 'old', 'name', 'eman'].includes(v?.sort) ? v.sort : 'popular', only: ['here', 'use', 'upd'].includes(v?.only) ? v.only : '' };
}
export const saveView = (v: View): void => sessionStorage.setItem(VIEW, JSON.stringify(v));
export type Tab = 'theme' | 'plugin' | 'github';
export function shown(tab: Tab, sort: Sort, tag: string, find: string, only: Only = ''): Item[] {
	const q = low(find).trim();
	return allItems()
		.filter((i) => i.kind === tab && (breaks.homebrew || (only === 'use' && tab === 'plugin' ? inUse(i) : only === 'upd' ? !!state.here.get(i.id)?.update : only && !(only === 'use') ? state.here.has(i.id) : !i.id.startsWith('here:') && !i.github)))
		.filter((i) => !tag || i.tags.some((t) => low(t) === low(tag)))
		.filter((i) => !q || low(`${i.name} ${i.by} ${i.tags.join(' ')} ${i.text}`).includes(q))
		.sort((a, b) => {
			const up = only ? Number(!!state.here.get(b.id)?.update) - Number(!!state.here.get(a.id)?.update) : 0;
			// what the site does not list has no date: always last
			const dated = Number(!!b.at) - Number(!!a.at);
			const by = sort === 'popular' ? b.downloads - a.downloads : sort === 'new' ? b.at.localeCompare(a.at) : sort === 'old' ? dated || a.at.localeCompare(b.at) : 0;
			return up || (breaks.homebrew ? 0 : by) || (sort === 'eman' ? b.name.localeCompare(a.name) : a.name.localeCompare(b.name));
		});
}
export function topTags(): string[] {
	const n = new Map<string, number>();
	for (const i of state.items) for (const t of i.tags) n.set(t, (n.get(t) ?? 0) + 1);
	return [...n].sort((a, b) => b[1] - a[1]).slice(0, 7).map((x) => x[0]);
}
