import { getLibraryDocument } from './dom';
import { onNavigate } from './pageWatcher';
import { getStoreMenuLinks } from './prefs';

/**
 * One-click install on Millennium's plugin / theme pages (Store menu → Plugins / Themes open steambrew.app in Steam's store view).
 * A button in Steam's own address bar (`.URLBar`, part of the library window, so nothing is injected into the web page and no
 * `[webkit]` entry is needed) installs what the page shows. It does what Millennium's own "install by ID" dialog does, with the same
 * calls: the public Steambrew API for the details, then Millennium's core functions through `MILLENNIUM_API.ffi` (`Core_InstallPlugin`,
 * `Core_InstallTheme`, `Core_ChangePluginStatus`, `Core_FindAllPlugins` / `Core_FindAllThemes`). Self-healing: no class hashes (the
 * address bar is found by its literal class), and a missing API or an unexpected answer leaves the button out instead of guessing.
 * Plugins that need other add-ons go to Millennium's own installer (it resolves dependencies; the ID is copied for it).
 */

const API = 'https://steambrew.app';
const MARK = 'data-gpe-sb-install';
const PAGE = /^https:\/\/steambrew\.app\/(plugin|theme)(?:\/([A-Za-z0-9]+)|\?id=([A-Za-z0-9]+))/;

type Kind = 'plugin' | 'theme';
type Target = { kind: Kind; id: string };
type Info = { name: string; label: string; installed: boolean; enabled?: boolean; owner?: string; repo?: string; url?: string; size?: number; deps?: boolean };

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

function target(): Target | null {
	const m = String(g.MainWindowBrowserManager?.m_URL ?? '').match(PAGE);
	return m ? { kind: m[1] as Kind, id: m[2] ?? m[3] } : null;
}

async function installedPlugins(): Promise<{ name: string; enabled: boolean }[]> {
	const list = parse(await coreFn('Core_FindAllPlugins')?.());
	return Array.isArray(list) ? list.map((p: any) => ({ name: String(p?.data?.name ?? ''), enabled: !!p?.enabled })) : [];
}
async function installedThemes(): Promise<{ owner: string; repo: string }[]> {
	const list = parse(await coreFn('Core_FindAllThemes')?.());
	return Array.isArray(list) ? list.map((t: any) => ({ owner: String(t?.data?.github?.owner ?? '').toLowerCase(), repo: String(t?.data?.github?.repo_name ?? '').toLowerCase() })) : [];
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
	const installed = (await installedThemes()).some((x) => x.owner === owner.toLowerCase() && x.repo === repo.toLowerCase());
	return { name: repo, label: String(d?.name ?? repo), installed, owner, repo, deps };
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

type State = { t: Target; info?: Info; phase: 'look' | 'ready' | 'confirm' | 'busy' | 'done' | 'error'; text?: string };
let state: State | null = null;
let btn: HTMLElement | null = null;
let confirmTimer: ReturnType<typeof setTimeout> | undefined;
/** Installs still running, by page: leaving the page and coming back shows the running install, not a second Install button. */
const running = new Map<string, State>();
const keyOf = (t: Target) => `${t.kind}:${t.id}`;

const STYLE: Partial<CSSStyleDeclaration> = {
	flex: 'none',
	alignSelf: 'center',
	margin: '0 8px',
	padding: '0 12px',
	height: '24px',
	lineHeight: '24px',
	borderRadius: '2px',
	fontSize: '12px',
	whiteSpace: 'nowrap',
	cursor: 'pointer',
	userSelect: 'none',
	color: '#d2efa9',
	background: 'linear-gradient(to right, #75b022 5%, #588a1b 95%)',
};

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
				: s.phase === 'confirm'
					? `Click again to install ${s.info?.label ?? what}`
					: s.phase === 'busy'
						? (s.text ?? 'Installing…')
						: (s.text ?? '');
	btn.textContent = text;
	const idle = s.phase === 'done' || s.phase === 'look' || s.phase === 'busy';
	btn.style.cursor = idle && !(s.phase === 'done' && s.info?.enabled === false) ? 'default' : 'pointer';
	btn.style.filter = s.phase === 'look' || s.phase === 'busy' ? 'grayscale(.6) brightness(.85)' : '';
	btn.style.background = s.phase === 'error' ? 'linear-gradient(to right, #a8432f 5%, #7d2e20 95%)' : s.phase === 'done' && s.info?.enabled !== false ? 'rgba(255,255,255,.08)' : STYLE.background!;
	btn.style.color = s.phase === 'done' && s.info?.enabled !== false ? 'rgba(255,255,255,.7)' : s.phase === 'error' ? '#ffd9d0' : STYLE.color!;
	btn.title =
		s.phase === 'ready' && s.info?.deps
			? `${s.info.label} needs other add-ons, which Millennium's own installer adds with it: Millennium → ${what === 'plugin' ? 'Plugins' : 'Themes'} → Install, then paste the ID (already copied).`
			: s.phase === 'done' && s.t.kind === 'theme'
				? 'Pick it in Millennium → Themes.'
				: s.phase === 'done' && s.info?.enabled
					? 'If it does not show yet, restart Steam.'
					: '';
}

function setState(next: State) {
	state = next;
	paint();
}

function doneText(info: Info, kind: Kind): string {
	if (kind === 'theme') return `${info.label} installed`;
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
	clearTimeout(confirmTimer);
	if (s.phase === 'error') return void look(s.t);
	if (!s.info) return;
	const info = s.info;
	if (s.phase === 'done' && s.t.kind === 'plugin' && info.enabled === false) {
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
	if (s.phase === 'ready') {
		setState({ ...s, phase: 'confirm' });
		confirmTimer = setTimeout(() => state?.phase === 'confirm' && state.t.id === s.t.id && setState({ ...s, phase: 'ready' }), 4000);
		return;
	}
	if (s.phase !== 'confirm') return;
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
		const fresh = s.t.kind === 'plugin' ? { ...info, installed: true, enabled: (await installedPlugins()).find((p) => p.name === info.name)?.enabled } : { ...info, installed: true };
		if (state?.t.id === s.t.id) setState({ t: s.t, info: fresh, phase: 'done', text: doneText(fresh, s.t.kind) });
	} catch (e) {
		if (state?.t.id === s.t.id) setState({ t: s.t, info, phase: 'error', text: `Install failed: ${(e as Error)?.message ?? e}. Click to retry` });
	} finally {
		running.delete(keyOf(s.t));
	}
}

/** Puts the button in the address bar for the page shown now (or takes it out). */
function sync() {
	const doc = getLibraryDocument();
	const bar = doc.querySelector('.URLBar');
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
		const text = bar.querySelector('.URLBarText');
		bar.insertBefore(btn, text?.nextSibling ?? null);
	}
	if (state?.t.id !== t.id || state.t.kind !== t.kind) void look(t);
	else paint();
}

let watcher: MutationObserver | null = null;
let queued = false;

function watch() {
	watcher?.disconnect();
	const doc = getLibraryDocument();
	const wrap = doc.querySelector('.URLBar')?.parentElement;
	if (!wrap) return;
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

export function startSteambrewInstall() {
	onNavigate(() => {
		const path = String(g.MainWindowBrowserManager?.m_lastLocation?.pathname ?? '');
		if (!path.startsWith('/browser')) {
			watcher?.disconnect();
			watcher = null;
			sync();
			return;
		}
		// the store view's bar mounts a moment after the route changes
		for (const ms of [0, 400, 1500]) setTimeout(watch, ms);
	});
}
