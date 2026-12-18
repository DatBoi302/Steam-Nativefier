import { getLibraryDocument } from './dom';
import { onNavigate } from './pageWatcher';
import { steamSel } from './steamSelectors';
import { getStoreMenuLinks } from './prefs';

/**
 * One-click install on Millennium's plugin / theme pages (Store menu → Plugins / Themes open steambrew.app in Steam's store view).
 * A button in Steam's own address bar (`.URLBar`, part of the library window, so nothing is injected into the web page and no
 * `[webkit]` entry is needed) installs what the page shows. It does what Millennium's own "install by ID" dialog does, with the same
 * calls: the public Steambrew API for the details, then Millennium's core functions through `MILLENNIUM_API.ffi` (`Core_InstallPlugin`,
 * `Core_InstallTheme`, `Core_ChangePluginStatus`, `Core_FindAllPlugins` / `Core_FindAllThemes`). The address bar is found by the hashed
 * class of Steam's own CSS module (the readable `URLBar` name is added at run time by theme support and is missing without a theme: the
 * button never showed on unthemed Steam), with the literal name as the fallback. A missing API or an unexpected answer leaves the button out.
 * Plugins that need other add-ons go to Millennium's own installer (it resolves dependencies; the ID is copied for it).
 */

const API = 'https://steambrew.app';
const MARK = 'data-gpe-sb-install';
const PAGE = /^https:\/\/steambrew\.app\/(plugin|theme)(?:\/([A-Za-z0-9]+)|\?id=([A-Za-z0-9]+))/;

type Kind = 'plugin' | 'theme';
type Target = { kind: Kind; id: string };
type Info = { name: string; label: string; installed: boolean; enabled?: boolean; /** themes: the folder Millennium knows it by, whether Steam wears it now, and plugins it needs that are missing */ native?: string; active?: boolean; needs?: string[]; owner?: string; repo?: string; url?: string; size?: number; deps?: boolean };

const g = globalThis as any;
const coreFn = (name: string) => {
	const f = g.MILLENNIUM_API?.ffi;
	return typeof f === 'function' ? (...a: unknown[]) => f('core', name)(...a) : null;
};
const parse = (v: unknown) => {
	if (typeof v !== 'string') return v as any;
	try {
		return JSON.parse(v);
	} catch {
		return v;
	}
};
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** The store view's address bar, by Steam's own class names (`steamSelectors.ts` bag `browser`: hashed and readable both match). */
const barClasses = (): { bar: string; text: string } => ({ bar: steamSel('browser', 'URLBar'), text: steamSel('browser', 'URLBarText') });
const findBar = (doc: Document) => doc.querySelector(barClasses().bar);

function target(): Target | null {
	const m = String(g.MainWindowBrowserManager?.m_URL ?? '').match(PAGE);
	return m ? { kind: m[1] as Kind, id: m[2] ?? m[3] } : null;
}

async function installedPlugins(): Promise<{ name: string; enabled: boolean }[]> {
	const list = parse(await coreFn('Core_FindAllPlugins')?.());
	return Array.isArray(list) ? list.map((p: any) => ({ name: String(p?.data?.name ?? ''), enabled: !!p?.enabled })) : [];
}
async function installedThemes(): Promise<{ owner: string; repo: string; native: string }[]> {
	const list = parse(await coreFn('Core_FindAllThemes')?.());
	return Array.isArray(list) ? list.map((t: any) => ({ owner: String(t?.data?.github?.owner ?? '').toLowerCase(), repo: String(t?.data?.github?.repo_name ?? '').toLowerCase(), native: String(t?.native ?? '') })) : [];
}

/** Where this theme stands on this PC: its folder, and whether it is the one in use. */
async function themeHere(owner: string, repo: string): Promise<{ installed: boolean; native?: string; active?: boolean }> {
	const native = (await installedThemes()).find((x) => x.owner === owner.toLowerCase() && x.repo === repo.toLowerCase())?.native;
	if (!native) return { installed: false };
	const now = String(parse(await coreFn('Core_GetActiveTheme')?.())?.native ?? '');
	return { installed: true, native, active: now === native };
}

async function lookUp(t: Target): Promise<Info> {
	if (t.kind === 'plugin') {
		const r = await fetch(`${API}/api/v1/plugin/${t.id}`);
		if (!r.ok) throw new Error(`Steambrew answered ${r.status}`);
		const d = await r.json();
		const name = String(d?.pluginJson?.name ?? '');
		if (!name || typeof d?.downloadUrl !== 'string') throw new Error('Steambrew sent no download for this plugin');
		const have = (await installedPlugins()).find((p) => p.name === name);
		const deps = [d?.pluginJson?.requires, d?.pluginJson?.dependencies].some((x) => Array.isArray(x) && x.length > 0);
		return { name, label: String(d?.pluginJson?.common_name ?? name), installed: !!have, enabled: have?.enabled, url: API + d.downloadUrl, size: Number(d?.fileSize) || 0, deps };
	}
	const r = await fetch(`${API}/api/v2/details/${t.id}`);
	if (!r.ok) throw new Error(`Steambrew answered ${r.status}`);
	const d = await r.json();
	const owner = String(d?.skin_data?.github?.owner ?? ''),
		repo = String(d?.skin_data?.github?.repo_name ?? '');
	if (!owner || !repo) throw new Error('Steambrew sent no source for this theme');
	const deps = [d?.skin_data?.requires, d?.skin_data?.dependencies].some((x) => Array.isArray(x) && x.length > 0);
	const wants = (Array.isArray(d?.skin_data?.requires) ? d.skin_data.requires : []).filter((x: unknown): x is string => typeof x === 'string');
	const on = wants.length ? (await installedPlugins()).filter((p) => p.enabled).map((p) => p.name) : [];
	return { name: repo, label: String(d?.name ?? repo), owner, repo, deps, needs: wants.filter((n: string) => !on.includes(n)), ...(await themeHere(owner, repo)) };
}

/** Waits until Millennium lists the new plugin / theme (the install runs in the background; 3 minutes at most). */
async function waitInstalled(t: Target, info: Info): Promise<boolean> {
	for (let i = 0; i < 120; i++) {
		await sleep(1500);
		if (t.kind === 'plugin' ? (await installedPlugins()).some((p) => p.name === info.name) : (await installedThemes()).some((x) => x.owner === info.owner!.toLowerCase() && x.repo === info.repo!.toLowerCase())) return true;
	}
	return false;
}

// ---------------------------------------------------------------------------------------------------------------- the button

type State = { t: Target; info?: Info; phase: 'look' | 'ready' | 'busy' | 'done' | 'error'; text?: string };
let state: State | null = null;
let btn: HTMLElement | null = null;
/** Installs still running, by page: leaving the page and coming back shows the running install, not a second Install button. */
const running = new Map<string, State>();
const keyOf = (t: Target) => `${t.kind}:${t.id}`;

// Steam's own green "Install" button, sized to the address bar and centred in it (out of the flex flow, so the extensions icon keeps its place on the right)
const GREEN = 'linear-gradient(to right, #75b022 5%, #588a1b 95%)';
const STYLE: Partial<CSSStyleDeclaration> = {
	position: 'absolute',
	left: '50%',
	top: '50%',
	transform: 'translate(-50%, calc(-50% - 2px))',
	zIndex: '1',
	display: 'inline-flex',
	alignItems: 'center',
	gap: '6px',
	margin: '0',
	padding: '0 12px 0 10px',
	height: '22px',
	borderRadius: '3px',
	fontFamily: '"Motiva Sans", Arial, sans-serif',
	fontSize: '12px',
	fontWeight: '500',
	letterSpacing: '.2px',
	whiteSpace: 'nowrap',
	cursor: 'pointer',
	userSelect: 'none',
	color: '#d2efa9',
	background: GREEN,
	boxShadow: '0 1px 2px rgba(0,0,0,.35)',
	transition: 'filter .15s, background .15s, color .15s',
};
const ICON = {
	get: '<path d="M8 1.5v8.2m0 0L4.8 6.6M8 9.7l3.2-3.1M2.5 11.5v2h11v-2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
	ok: '<path d="M3 8.4l3.1 3.1L13 4.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
	busy: '<circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="20 15" stroke-linecap="round"><animateTransform attributeName="transform" type="rotate" from="0 8 8" to="360 8 8" dur=".9s" repeatCount="indefinite"/></circle>',
	err: '<path d="M8 2.5v6.5M8 12.2v.3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
};

/**
 * The icon and text of an address-bar button. The bar is watched for changes, so writing the same content again would set off the next
 * repaint (it did: 140 times a second), and a press whose target is replaced before the release is no click: only the button's bare edge
 * worked. Nothing is written when nothing changed, and the press always lands on the button itself, never on its icon or text.
 */
export function fillBarButton(b: HTMLElement, icon: string, text: string) {
	const key = `${icon}|${text}`;
	if ((b as any).__gpeFill === key && b.childElementCount === 2) return;
	(b as any).__gpeFill = key;
	b.innerHTML = `<svg viewBox="0 0 16 16" width="13" height="13" style="flex:none;display:block;pointer-events:none">${icon}</svg><span style="pointer-events:none"></span>`;
	(b.lastChild as HTMLElement).textContent = text;
}

/** Installed, with a step left: a plugin to turn on, a theme to put on. */
const canEnable = (s: State): boolean => s.phase === 'done' && s.t.kind === 'plugin' && s.info?.enabled === false;
const canApply = (s: State): boolean => s.phase === 'done' && s.t.kind === 'theme' && !!s.info?.native && !s.info.active && !s.info.needs?.length;

function paint() {
	if (!btn || !state) return;
	const s = state;
	const what = s.t.kind === 'plugin' ? 'plugin' : 'theme';
	const text =
		s.phase === 'look'
			? `Checking ${what}…`
			: s.phase === 'ready'
				? s.info?.deps
					? 'Install with Millennium (ID copied)'
					: `Install ${what}`
				: s.phase === 'busy'
					? (s.text ?? 'Installing…')
					: (s.text ?? '');
	// filled = something to click; a plain chip = a state (checking, installing, installed)
	const enable = canEnable(s) || canApply(s);
	const chip = !enable && (s.phase === 'done' || s.phase === 'look' || s.phase === 'busy');
	const icon = s.phase === 'error' ? ICON.err : s.phase === 'done' ? (enable ? ICON.get : ICON.ok) : s.phase === 'look' || s.phase === 'busy' ? ICON.busy : ICON.get;
	fillBarButton(btn, icon, text);
	btn.style.cursor = chip ? 'default' : 'pointer';
	btn.style.background = chip ? 'transparent' : s.phase === 'error' ? 'linear-gradient(to right, #a8432f 5%, #7d2e20 95%)' : GREEN;
	btn.style.boxShadow = chip ? 'none' : STYLE.boxShadow!;
	btn.style.color = chip ? (s.phase === 'done' ? '#8fbf4a' : 'rgba(255,255,255,.6)') : s.phase === 'error' ? '#ffd9d0' : STYLE.color!;
	btn.setAttribute('aria-disabled', chip ? 'true' : 'false');
	btn.title =
		s.phase === 'ready' && s.info?.deps
			? `${s.info.label} needs other add-ons, which Millennium's own installer adds with it: Millennium → ${what === 'plugin' ? 'Plugins' : 'Themes'} → Install, then paste the ID (already copied).`
			: canApply(s)
				? 'Steam’s window reloads to put the theme on.'
				: s.phase === 'done' && s.info?.enabled
					? 'If it does not show yet, restart Steam.'
					: '';
}

function setState(next: State) {
	state = next;
	paint();
}

function doneText(info: Info, kind: Kind): string {
	if (kind === 'theme') return info.active ? `${info.label} in use` : info.needs?.length ? `${info.label} installed · needs ${info.needs.join(', ')}` : `${info.label} installed · Apply`;
	return info.enabled === false ? `${info.label} installed · Enable` : `${info.label} installed`;
}

async function look(t: Target) {
	const busy = running.get(keyOf(t));
	if (busy) return setState(busy);
	setState({ t, phase: 'look' });
	try {
		const info = await lookUp(t);
		if (state?.t.id !== t.id) return;
		setState(info.installed ? { t, info, phase: 'done', text: doneText(info, t.kind) } : { t, info, phase: 'ready' });
	} catch (e) {
		if (state?.t.id === t.id) setState({ t, phase: 'error', text: `Could not check: ${(e as Error)?.message ?? e}. Click to retry` });
	}
}

async function click(): Promise<void> {
	const s = state;
	if (!s) return;
	if (s.phase === 'error') return void look(s.t);
	if (!s.info) return;
	const info = s.info;
	if (canApply(s)) {
		setState({ ...s, phase: 'busy', text: `Applying ${info.label}…` });
		try {
			// what Millennium's own theme list does: make it the active one, then reload Steam's window
			const set = coreFn('Core_ChangeActiveTheme');
			if (!set) throw new Error('Millennium did not offer it');
			await set(info.native);
			const here = await themeHere(info.owner!, info.repo!);
			if (!here.active) throw new Error('Millennium kept the old theme');
			g.SteamClient.Browser.RestartJSContext();
		} catch (e) {
			setState({ t: s.t, info, phase: 'error', text: `Could not apply it: ${(e as Error)?.message ?? e}. Click to retry` });
		}
		return;
	}
	if (canEnable(s)) {
		setState({ ...s, phase: 'busy', text: 'Turning it on…' });
		try {
			await coreFn('Core_ChangePluginStatus')?.(JSON.stringify([{ plugin_name: info.name, enabled: true }]));
			const on = (await installedPlugins()).find((p) => p.name === info.name)?.enabled;
			const next = { ...info, enabled: !!on };
			setState({ t: s.t, info: next, phase: 'done', text: on ? `${info.label} enabled` : doneText(next, 'plugin') });
		} catch (e) {
			setState({ t: s.t, info, phase: 'error', text: `Could not turn it on: ${(e as Error)?.message ?? e}` });
		}
		return;
	}
	if (s.phase === 'ready' && info.deps) {
		try {
			await navigator.clipboard.writeText(s.t.id);
		} catch {
			g.SteamClient?.System?.CopyToClipboard?.(s.t.id);
		}
		return;
	}
	if (s.phase !== 'ready') return;
	const busy: State = { ...s, phase: 'busy', text: `Installing ${info.label}…` };
	running.set(keyOf(s.t), busy);
	setState(busy);
	try {
		const call = s.t.kind === 'plugin' ? coreFn('Core_InstallPlugin')?.(info.url, info.size ?? 0) : coreFn('Core_InstallTheme')?.(info.owner, info.repo);
		if (!call) throw new Error('Millennium did not offer its installer');
		const r = parse(await call);
		if (r && typeof r === 'object' && r.success === false) throw new Error(String(r.error ?? r.message ?? 'Millennium refused the install'));
		if (s.t.kind === 'theme') void fetch(`${API}/api/bump/theme/${s.t.id}`).catch(() => {}); // the download count, as Millennium's own installer does
		if (!(await waitInstalled(s.t, info))) throw new Error('it did not show up in Millennium');
		const fresh = s.t.kind === 'plugin' ? { ...info, installed: true, enabled: (await installedPlugins()).find((p) => p.name === info.name)?.enabled } : { ...info, ...(await themeHere(info.owner!, info.repo!)) };
		if (state?.t.id === s.t.id) setState({ t: s.t, info: fresh, phase: 'done', text: doneText(fresh, s.t.kind) });
	} catch (e) {
		if (state?.t.id === s.t.id) setState({ t: s.t, info, phase: 'error', text: `Install failed: ${(e as Error)?.message ?? e}. Click to retry` });
	} finally {
		running.delete(keyOf(s.t));
	}
}

/** For the other button of the address bar (storeAdd.ts): the same look, and a call whenever the bar or the address may have changed. */
export const BAR_STYLE = STYLE;
export const BAR_ICON = ICON;
export const barTextClass = () => barClasses().text;
const others = new Set<(doc: Document, bar: Element | null) => void>();
export const onStoreBar = (f: (doc: Document, bar: Element | null) => void): void => void others.add(f);

/** Puts the button in the address bar for the page shown now (or takes it out). */
function sync() {
	const doc = getLibraryDocument();
	const bar = findBar(doc);
	others.forEach((f) => f(doc, bar));
	const t = getStoreMenuLinks() && coreFn('Core_FindAllPlugins') ? target() : null;
	if (!t || !bar) {
		doc.querySelectorAll(`[${MARK}]`).forEach((n) => n.remove());
		btn = null;
		if (!t) state = null;
		return;
	}
	if (!btn || !btn.isConnected || btn.parentElement !== bar) {
		doc.querySelectorAll(`[${MARK}]`).forEach((n) => n.remove());
		btn = doc.createElement('div');
		btn.setAttribute(MARK, '');
		btn.setAttribute('role', 'button');
		Object.assign(btn.style, STYLE);
		btn.addEventListener('click', () => void click());
		btn.addEventListener('mouseenter', () => btn && btn.style.cursor === 'pointer' && (btn.style.filter = 'brightness(1.12)'));
		btn.addEventListener('mouseleave', () => btn && (btn.style.filter = ''));
		const text = bar.querySelector(`:scope > ${barClasses().text}`);
		bar.insertBefore(btn, text?.nextSibling ?? null);
	}
	if (state?.t.id !== t.id || state.t.kind !== t.kind) void look(t);
	else paint();
}

let watcher: MutationObserver | null = null;
let watched: Element | null = null;
let queued = false;
let poll: ReturnType<typeof setInterval> | undefined;

function watch() {
	const doc = getLibraryDocument();
	const wrap = findBar(doc)?.parentElement ?? null;
	if (!wrap || (wrap === watched && watcher)) return;
	watcher?.disconnect();
	watched = wrap;
	// the address text changes on every in-page navigation; React may also swap the bar: one observer on the bar's parent sees both
	watcher = new MutationObserver(() => {
		if (queued) return;
		queued = true;
		(doc.defaultView ?? window).requestAnimationFrame(() => {
			queued = false;
			sync();
		});
	});
	watcher.observe(wrap, { subtree: true, childList: true, characterData: true });
	sync();
}

function stopWatching() {
	clearInterval(poll);
	poll = undefined;
	watcher?.disconnect();
	watcher = null;
	watched = null;
}

export function startSteambrewInstall() {
	const onRoute = () => {
		const path = String(g.MainWindowBrowserManager?.m_lastLocation?.pathname ?? '');
		if (!path.startsWith('/browser')) {
			stopWatching();
			sync();
			return;
		}
		// The store view's bar mounts only once its browser exists, which on a fresh install (or a slow PC) can take several seconds after
		// the route changes; React may also replace it later. A light check every 700 ms while the store view is open (re)attaches the
		// observer and catches an address the observer missed; it stops when the store view closes.
		watch();
		if (!poll) {
			let last = '';
			poll = setInterval(() => {
				watch();
				const u = String(g.MainWindowBrowserManager?.m_URL ?? '');
				if (u !== last || (btn && !btn.isConnected)) {
					last = u;
					sync();
				}
			}, 700);
		}
	};
	onNavigate(onRoute);
	onRoute(); // the plugin may load while the store view is already open (a reload): no route change will come to start the watch
}
