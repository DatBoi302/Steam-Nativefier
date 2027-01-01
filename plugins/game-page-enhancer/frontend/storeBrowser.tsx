import { useEffect, useRef, useState } from 'react';
import { openLayer } from './layers';
import { createRoot, type Root } from 'react-dom/client';
import { STORE_NAMES, type ShopId } from './accounts';
import { asJson } from './bridge';
import { ensureStyles, getLibraryDocument } from './dom';
import { openInBrowser } from './openLink';
import { breaks } from './diag/breaks';
import { historyOpener, record, showHistoryMenu } from './browserHistory';
import { getBrowserHistory, getItchDark, getStoreZoom, setItchDark, setStoreZoom } from './prefs';
import { getCurrentPath, goQuietly, onLocation, onNavigate } from './pageWatcher';
import { steamSel } from './steamSelectors';
import { isLabel } from './steamText';
/**
 * The shops of the other stores (GOG, itch.io, Epic) in an embedded Microsoft Edge WebView2 window that is laid over this panel's content area
 * (Docs/Store-Browser-Design.md). Steam's own browser is too old for those shops' bot checks. This file draws the bar and the empty content area
 * inside Steam's library window, keeps the helper's window on that area (rect, show / hide) and holds the connection to the helper
 * (backend/storebrowser.lua starts it; the panel talks to it over a local WebSocket). Steam's own store never comes here.
 */
export type BrowserNav = { url: string; title: string; loading: boolean; canBack: boolean; canForward: boolean };
export type PageFacts = { url: string; facts: { itchPath?: string; ogTitle?: string; ogImage?: string; canonical?: string } };
type Phase = 'starting' | 'ready' | 'lost';
const MARK = 'data-gpe-store-panel';
const g = globalThis as any;
const HOME: Record<ShopId, string> = { epic: 'https://store.epicgames.com/en-US/', gog: 'https://www.gog.com/en/', itch: 'https://itch.io/', xbox: 'https://www.xbox.com/games/all-games/pc' };
const STORE_OF = (url: string): ShopId | null => {
	try {
		const h = new URL(url).hostname;
		if (h.endsWith('epicgames.com')) return 'epic';
		if (h.endsWith('gog.com')) return 'gog';
		if (h.endsWith('itch.io')) return 'itch';
		if (h === 'www.xbox.com' || h === 'xbox.com' || h === 'apps.microsoft.com') return 'xbox';
	} catch {
		/* not a URL */
	}
	return null;
};
let host: HTMLElement | null = null;
let root: Root | null = null;
let view: HTMLElement | null = null;
let ws: WebSocket | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let watch: MutationObserver | null = null;
let ticks = 0;
let sent = '';
let shown = false;
let phase: Phase = 'starting';
let helperVisible = false;
export const storeBrowserState = () => ({ phase, shown, helperVisible, covered: covered(), steamCovered: !!host?.ownerDocument.hidden, path: getCurrentPath(), connected: ws?.readyState === WebSocket.OPEN });
let nav: BrowserNav = { url: '', title: '', loading: false, canBack: false, canForward: false };
let opened = false; // the first page shows; until then the panel says what is opening
let notice = '';
let noticeEnd: ReturnType<typeof setTimeout> | undefined;
/** A line in the bar for a few seconds, in place of the page's title. */
function say(text: string) {
	notice = text;
	clearTimeout(noticeEnd);
	noticeEnd = setTimeout(() => ((notice = ''), changed()), 6000);
	changed();
}
let typeAddress: (() => void) | null = null;
let lastFacts: PageFacts | null = null;
let startingUrl = '';
let startingPrepare: Prepare | undefined; // a page asked for while the browser still starts takes the place of the first one
/** Debug switch (`__gpeStoreBrowser.force(mode)`): the next start fails the way a missing runtime / compiler / a helper that cannot start does. */
export type ForceMode = 'noRuntime' | 'noCsc' | 'startFail';
let forced: ForceMode | '' = '';
export const forceStoreBrowserFailure = (mode: ForceMode | '' | null | undefined) => {
	forced = mode === 'noRuntime' || mode === 'noCsc' || mode === 'startFail' ? mode : '';
	return forced;
};
let banner = '';
/** A line that replaces the page title in the bar ("Signing in to …"); '' puts the title back. */
export function setStoreBanner(text: string) {
	banner = text;
	changed();
}
const pending = new Map<string, (m: any) => void>();
const listeners = new Set<() => void>();
const pageListeners = new Set<(f: PageFacts) => void>();
const redirectListeners = new Set<(url: string) => void>();
let seq = 0;
const changed = () => listeners.forEach((l) => l());

export const isStoreBrowserOpen = () => !!host;
export const storeBrowserNav = () => nav;
export const onStoreBrowser = (cb: () => void): (() => void) => {
	listeners.add(cb);
	return () => void listeners.delete(cb);
};
/** itch.io's OAuth answer (the address the helper caught before it loaded): { url } with the access token in its fragment. */
export const onStoreRedirect = (cb: (url: string) => void): (() => void) => {
	redirectListeners.add(cb);
	return () => void redirectListeners.delete(cb);
};

export function sendToBrowser(m: Record<string, unknown>) {
	if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
}
/** A command whose answer matters (cookies): resolves with the helper's reply, or null after 5 s. */
export function askBrowser(m: Record<string, unknown>): Promise<any> {
	if (ws?.readyState !== WebSocket.OPEN) return Promise.resolve(null); // nobody there to answer
	return new Promise((resolve) => {
		const id = String(++seq);
		pending.set(id, resolve);
		sendToBrowser({ ...m, id });
		setTimeout(() => {
			if (pending.delete(id)) resolve(null);
		}, 5000);
	});
}
/** Waits for the helper's answer to the GOG hand-over (it sends `gogdone` once GOG's login cookie is set). */
export function browserGog(token: string): Promise<boolean> {
	return new Promise((resolve) => {
		pending.set('gog', () => resolve(true));
		sendToBrowser({ t: 'gog', token, then: '' });
		setTimeout(() => {
			if (pending.delete('gog')) resolve(false);
		}, 8000);
	});
}
export const browserGo = (url: string) => sendToBrowser({ t: 'nav', url });

const pageNode = (doc: Document) => doc.querySelector(steamSel('appMain', 'MainPanel')) ?? doc.querySelector(steamSel('appMain', 'AppDetailsMain'));

/** The helper's rectangle: the content area in pixels of Steam's window (CSS pixels x the window's pixel ratio). */
function rectOf(): { x: number; y: number; w: number; h: number; cw: number; ch: number } | null {
	if (!view || !host?.isConnected) return null;
	const r = view.getBoundingClientRect();
	if (r.width < 2 || r.height < 2) return null;
	const k = view.ownerDocument.defaultView?.devicePixelRatio || 1;
	const win = view.ownerDocument.defaultView;
	// cw / ch: Steam's window as this page counts it, so the helper can tell when its own view of Steam's window is scaled differently (another monitor's scale)
	return { x: Math.round(r.left * k), y: Math.round(r.top * k), w: Math.round(r.width * k), h: Math.round(r.height * k), cw: Math.round((win?.innerWidth ?? 0) * k), ch: Math.round((win?.innerHeight ?? 0) * k) };
}
/** Something (a dialog, the sign-in card) is open over the panel: the helper's window would sit on top of it. */
function covered(): boolean {
	const doc = host?.ownerDocument;
	if (!doc) return false;
	// asked of the page itself, so Steam's own dialogs and other plugins' windows count too: is the panel what lies on top at these nine points?
	const r = (view ?? host!).getBoundingClientRect();
	for (const fx of [0.12, 0.5, 0.88]) {
		for (const fy of [0.12, 0.5, 0.88]) {
			const at = doc.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy);
			if (at && !host!.contains(at)) return true;
		}
	}
	return false;
}
function sync(force = false) {
	if (phase !== 'ready') return;
	const r = rectOf();
	const want = !!r && !covered() && getCurrentPath().startsWith('/library') && !host!.ownerDocument.hidden;
	if (r) {
		const key = `${r.x},${r.y},${r.w},${r.h},${r.cw},${r.ch}`;
		if (force || key !== sent) {
			sent = key;
			sendToBrowser({ t: 'rect', ...r });
		}
	}
	if (force || want !== shown) {
		shown = want;
		sendToBrowser({ t: want ? 'show' : 'hide' });
	}
}
let header: Element | null = null;
/** Steam's own top bar (tabs, window buttons): the widest low box around the Library tab. Some themes let the page begin behind it. */
function findHeader(doc: Document): Element | null {
	const wide = (doc.defaultView?.innerWidth ?? 0) * 0.6;
	const all = doc.createTreeWalker(doc.body, NodeFilter.SHOW_ELEMENT);
	for (let n = all.nextNode() as Element | null; n; n = all.nextNode() as Element | null) {
		if (n.childElementCount || !isLabel(n, 'libraryTab') || n.closest('.gpe-store-host') || !n.getBoundingClientRect().height) continue;
		let best: Element | null = null;
		for (let p = n.parentElement; p && p !== doc.body; p = p.parentElement) {
			const r = p.getBoundingClientRect();
			if (r.height > 140) break;
			if (r.top < 40 && r.width > wide) best = p;
		}
		if (best) return best;
	}
	return null;
}
/** Covers the whole library window under Steam's top bar (the game list too), like Steam's own store view: from the top of the main panel to the window's edges. */
function place(doc: Document) {
	if (!host) return;
	if (host.parentElement !== doc.body) doc.body.appendChild(host);
	const bar = header?.isConnected ? header.getBoundingClientRect() : null;
	const top = Math.round(Math.max(pageNode(doc)?.getBoundingClientRect().top ?? 0, bar && bar.height < 140 ? bar.bottom : 0));
	if (host.style.top !== `${top}px`) host.style.top = `${top}px`;
	const w = doc.defaultView;
	// the shop is a window of its own over Steam's: it leaves the edges free that resize Steam's window
	host.classList.toggle('loose', !!w && !breaks.storeedge && (w.outerWidth < w.screen.availWidth - 2 || w.outerHeight < w.screen.availHeight - 2));
}
function tick() {
	const doc = host?.ownerDocument;
	if (!host || !doc) return;
	place(doc);
	if (++ticks % 4 === 0) sendToBrowser({ t: 'ping' });
	sync();
}

/**
 * Steam's Library tab means "back to the library". With the library already showing under the panel Steam does nothing on that click (no route
 * change, no event), so the click itself closes the shop. Captured on the document: the tab may hold an icon, so a few parents are looked at too.
 */
function onTabClick(e: Event) {
	let n = e.target as Element | null;
	if (!host || !n || host.contains(n)) return;
	for (let i = 0; i < 4 && n; i++, n = n.parentElement) if (isLabel(n, 'libraryTab')) return closeStoreBrowser();
}
/** Steam went to another page (Store, Community, a game, Library > Home): the shop gives way, or its panel would lie over that page and Steam's top bar. */
function onLeave() {
	if (host && (phase === 'ready' || !getCurrentPath().startsWith('/library'))) closeStoreBrowser();
}
onNavigate((_appid, info) => void (!info.refresh && onLeave()));
onLocation(onLeave);

function teardown() {
	banner = notice = '';
	host?.ownerDocument.removeEventListener('click', onTabClick, true);
	if (timer) clearInterval(timer);
	timer = null;
	watch?.disconnect();
	watch = null;
	helperVisible = false;
	const w = ws;
	ws = null;
	try {
		w?.close();
	} catch {
		/* gone */
	}
	const h = host;
	const r = root;
	host = null;
	root = null;
	view = null;
	shown = false;
	sent = '';
	pending.forEach((p) => p(null));
	pending.clear();
	try {
		r?.unmount();
	} catch {
		/* already gone */
	}
	h?.remove();
	changed();
}
/** Closes the panel and the helper (the helper also ends by itself when the pings stop). */
export function closeStoreBrowser() {
	sendToBrowser({ t: 'close' });
	teardown();
}

function onMessage(m: any) {
	switch (m?.t) {
		case 'nav':
			nav = { url: m.url ?? nav.url, title: m.title ?? '', loading: m.loading ?? nav.loading, canBack: !!m.canBack, canForward: !!m.canForward };
			if (!nav.loading && !banner && STORE_OF(nav.url)) record(nav.url, true);
			changed();
			break;
		case 'page':
			lastFacts = { url: m.url, facts: m.facts ?? {} };
			pageListeners.forEach((l) => l(lastFacts!));
			break;
		case 'vis':
			helperVisible = !!m.v;
			if (helperVisible && !opened) ((opened = true), changed());
			break;
		case 'blocked':
			say('No downloads in here. “Open in browser” on the right does it.');
			break;
		case 'zoom':
			if (m.z >= 0.25 && m.z <= 5) setStoreZoom(m.z);
			break;
		case 'key':
			if (m.k === 'close') closeStoreBrowser();
			else typeAddress?.();
			break;
		case 'snap':
			if (view) view.style.backgroundImage = `url(data:image/jpeg;base64,${m.data})`;
			break;
		case 'uncovered':
			if (view) view.style.backgroundImage = '';
			break;
		case 'redirect':
			redirectListeners.forEach((l) => l(String(m.url)));
			break;
		case 'gogdone':
			pending.get('gog')?.(m);
			pending.delete('gog');
			break;
		case 'where':
		case 'dark':
		case 'text':
		case 'cookies':
		case 'done':
			pending.get(m.id)?.(m);
			pending.delete(m.id);
			break;
		case 'error':
			console.warn('[GamePageEnhancer] store browser: ' + String(m.msg));
			break;
	}
}

async function connect(port: number, secret: string): Promise<boolean> {
	return new Promise((resolve) => {
		let done = false;
		const w = new WebSocket(`ws://127.0.0.1:${port}/?s=${encodeURIComponent(secret)}`);
		const fail = () => {
			if (!done) {
				done = true;
				resolve(false);
			}
		};
		const t = setTimeout(fail, 6000);
		w.onmessage = (e) => {
			let m: any;
			try {
				m = JSON.parse(String(e.data));
			} catch {
				return;
			}
			if (m.t === 'hello' && !done) {
				done = true;
				clearTimeout(t);
				ws = w;
				resolve(true);
			} else onMessage(m);
		};
		w.onerror = fail;
		w.onclose = () => {
			clearTimeout(t);
			fail();
			if (ws === w) {
				ws = null;
				if (host) {
					phase = 'lost';
					changed();
				}
			}
		};
	});
}

type Started = { ok: boolean; starting?: boolean; port?: number; secret?: string; reason?: string };
/** Starts the helper and asks until it is there. Asked from here in short steps: the plugin's back end goes on answering everything else. */
async function startHelper(force: boolean, mine: () => boolean): Promise<Started> {
	let r = asJson<Started>(await backend.storebrowser_start(force, forced).catch(() => '{}'));
	for (const end = Date.now() + 20_000; r.ok && r.starting && mine(); ) {
		if (Date.now() > end) return { ok: false, reason: 'the browser did not start in time' };
		await new Promise((res) => setTimeout(res, 60));
		r = asJson<Started>(await backend.storebrowser_started().catch(() => '{}'));
	}
	return r;
}

const reasonText = (r: string) => (r || 'it could not start').replace(/\.$/, '');
/** Runs once the helper answers and before the first page: carries a store sign-in over and returns the address to open (or nothing: the asked one). */
export type Prepare = (target: string) => Promise<string | undefined>;
export type StoreBrowserResult = { ok: boolean; reason?: string };
/**
 * Opens a store's shop (or one page of it) in the panel. Resolves { ok: false, reason } when the browser cannot be used (runtime or compiler
 * missing, helper did not start): the caller then falls back to Steam's own browser and shows the reason.
 */
export async function openStoreBrowser(store: ShopId, url?: string, prepare?: Prepare): Promise<StoreBrowserResult> {
	const target = url ?? HOME[store];
	if (host && phase === 'starting' && !breaks.shopsecond) {
		startingUrl = target;
		startingPrepare = prepare;
		nav = { ...nav, url: target };
		changed();
		return { ok: true };
	}
	if (host && ws) {
		sendToBrowser({ t: 'nav', url: (await prepare?.(target)) ?? target });
		return { ok: true };
	}
	if (!getCurrentPath().startsWith('/library')) {
		goQuietly('/library/home');
		await new Promise((r) => setTimeout(r, 700));
	}
	const doc = getLibraryDocument();
	if (!pageNode(doc)) return { ok: false, reason: 'the library page has no room for it' };
	ensureStyles(doc);
	teardown();
	phase = 'starting';
	opened = false;
	startingUrl = target;
	startingPrepare = prepare;
	nav = { url: target, title: '', loading: true, canBack: false, canForward: false };
	const h = doc.createElement('div');
	h.setAttribute(MARK, store);
	h.className = 'gpe-store-host';
	openLayer(h, { view: true });
	host = h;
	doc.addEventListener('click', onTabClick, true);
	header = findHeader(doc);
	place(doc);
	root = createRoot(h);
	root.render(<Panel store={store} />);
	changed();
	let r = await startHelper(false, () => host === h);
	let connected = r.ok && !!r.port && (await connect(r.port, r.secret ?? ''));
	if (host === h && r.ok && !connected) {
		// a stale helper (crashed, or from before a Steam restart): start a fresh one
		r = await startHelper(true, () => host === h);
		connected = r.ok && !!r.port && (await connect(r.port, r.secret ?? ''));
	}
	if (!host) void backend.storebrowser_stop(); // closed while it was starting: nobody will ever talk to it
	if (host !== h) return { ok: false, reason: 'closed' };
	if (!connected) {
		const reason = reasonText(r.reason ?? 'it did not answer');
		teardown();
		return { ok: false, reason };
	}
	let first: string | undefined;
	let asked: string;
	do {
		asked = startingUrl;
		first = undefined;
		try {
			first = await startingPrepare?.(asked);
		} catch (e) {
			console.warn('[GamePageEnhancer] store sign-in hand-over failed: ' + String(e));
		}
		if (host !== h) return { ok: false, reason: 'closed' };
	} while (asked !== startingUrl);
	phase = 'ready';
	timer = setInterval(tick, 500);
	watch?.disconnect();
	watch = new (doc.defaultView as any).MutationObserver(() => sync());
	watch.observe(doc.body, { childList: true });
	view = h.querySelector('.gpe-store-view');
	sync(true);
	if (!breaks.storezoom) sendToBrowser({ t: 'zoom', z: getStoreZoom() });
	sendToBrowser({ t: 'dark', on: getItchDark() }); // before the first page, so it never flashes white
	sendToBrowser({ t: 'nav', url: first ?? asked });
	changed();
	return { ok: true };
}

const IC = {
	back: 'M15 18l-6-6 6-6',
	fwd: 'M9 6l6 6-6 6',
	reload: 'M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5',
	stop: 'M6 6l12 12M18 6L6 18',
	close: 'M6 6l12 12M18 6L6 18',
	find: 'M16 16l4.5 4.5M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
	moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5',
	ext: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
};
function Btn({ d, label, disabled, on, onClick }: { d: string; label: string; disabled?: boolean; on?: boolean; onClick: () => void }) {
	return (
		<button className={`gpe-store-btn ${on ? 'on' : ''}`} aria-pressed={on} title={label} aria-label={label} disabled={disabled} onClick={onClick}>
			<svg viewBox="0 0 24 24">
				<path d={d} />
			</svg>
		</button>
	);
}
const FIND: Record<ShopId, string> = { xbox: 'https://www.xbox.com/search/results/games?q=', epic: 'https://store.epicgames.com/en-US/browse?sortBy=relevancy&q=', gog: 'https://www.gog.com/en/games?query=', itch: 'https://itch.io/search?q=' };
/** What was typed in the bar: an address of one of the stores opens, anything else is searched for in the store shown. */
export function storeAddress(text: string, store: ShopId): string {
	const t = text.trim();
	if (!t) return '';
	if (/^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(t)) {
		const u = t.replace(/^(http:\/\/|https:\/\/)?/i, 'https://');
		if (STORE_OF(u)) return u;
	}
	return FIND[store] + encodeURIComponent(t);
}

/** Title and address of the page; a click turns it into a search box of the same size. */
function Field({ store, title, where, url, busy }: { store: ShopId; title: string; where: string; url: string; busy: boolean }) {
	const [typing, setTyping] = useState(false);
	const box = useRef<HTMLInputElement>(null);
	useEffect(() => {
		typeAddress = () => phase === 'ready' && !banner && setTyping(true);
		return () => void (typeAddress = null);
	}, []);
	useEffect(() => {
		if (!typing) return;
		box.current?.focus();
		box.current?.select(); // typing replaces it, Ctrl+C copies it, a second click puts the cursor in it
	}, [typing]);
	const hint = `Search ${STORE_NAMES[store]}, or paste an address${getBrowserHistory() ? '. Right-click: copy it, or go back to pages you were on' : ''}`;
	return (
		<div
			className="gpe-store-field"
			onContextMenu={(e) => {
				if (!getBrowserHistory() || typing) return;
				e.preventDefault();
				showHistoryMenu(e.currentTarget, e.clientX, e.clientY);
			}}
		>
			{typing ? (
				<input
					ref={box}
					type="text"
					defaultValue={url}
					spellCheck={false}
					aria-label={hint}
					placeholder={hint}
					onBlur={() => setTyping(false)}
					onKeyDown={(e) => {
						e.stopPropagation();
						if (e.key === 'Escape') setTyping(false);
						if (e.key !== 'Enter') return;
						const u = storeAddress(e.currentTarget.value, store);
						if (u) browserGo(u);
						setTyping(false);
					}}
				/>
			) : (
				<button type="button" disabled={phase !== 'ready' || !!banner} title={hint} onClick={() => setTyping(true)}>
					<svg viewBox="0 0 24 24" aria-hidden="true">
						<path d={IC.find} />
					</svg>
					<b>{title}</b>
					<span>{where}</span>
				</button>
			)}
			{busy && <i className="gpe-store-load" />}
		</div>
	);
}
export const storeBarExtras: { render: (nav: BrowserNav) => any }[] = [];
function Panel({ store }: { store: ShopId }) {
	const [, bump] = useState(0);
	useEffect(() => onStoreBrowser(() => bump((n) => n + 1)), []);
	const now = STORE_OF(nav.url) ?? store;
	const [dark, setDark] = useState(getItchDark());
	let where = '';
	try {
		where = new URL(nav.url).host;
	} catch {
		/* blank */
	}
	return (
		<div className="gpe-store-panel">
			<div className="gpe-store-bar">
				<div className="gpe-store-seg">
					{(Object.keys(STORE_NAMES) as ShopId[]).map((id) => (
						<button key={id} className={id === now ? 'on' : ''} disabled={phase !== 'ready'} title={`${STORE_NAMES[id]}: front page`} onClick={() => browserGo(HOME[id])}>
							{STORE_NAMES[id]}
						</button>
					))}
				</div>
				<i className="gpe-store-gap" />
				<Btn d={IC.back} label="Back" disabled={!nav.canBack || phase !== 'ready'} onClick={() => sendToBrowser({ t: 'back' })} />
				<Btn d={IC.fwd} label="Forward" disabled={!nav.canForward || phase !== 'ready'} onClick={() => sendToBrowser({ t: 'forward' })} />
				<Btn d={nav.loading ? IC.stop : IC.reload} label={nav.loading ? 'Stop' : 'Reload'} disabled={phase !== 'ready'} onClick={() => sendToBrowser({ t: nav.loading ? 'stop' : 'reload' })} />
				<Field store={now} title={banner || notice || nav.title || STORE_NAMES[now]} where={banner ? 'Sign-in' : where} url={nav.url} busy={nav.loading && phase === 'ready'} />
				{storeBarExtras.map((x, i) => (
					<span key={i} className="gpe-store-extra">
						{x.render(nav)}
					</span>
				))}
				<Btn d={IC.moon} label={now === 'itch' ? 'Dark itch.io' : 'Dark itch.io (only there)'} on={dark && now === 'itch'} disabled={now !== 'itch' || phase !== 'ready'} onClick={() => (setDark(!dark), setItchDark(!dark), sendToBrowser({ t: 'dark', on: !dark }))} />
				<Btn d={IC.ext} label="Open in browser" disabled={!nav.url} onClick={() => openInBrowser({}, nav.url)} />
				<i className="gpe-store-gap" />
				<Btn d={IC.close} label="Close" onClick={closeStoreBrowser} />
			</div>
			<div className="gpe-store-view">
				{(phase === 'starting' || (phase === 'ready' && !opened)) && <span className="gpe-store-note">Opening {STORE_NAMES[now]}…</span>}
				{phase === 'lost' && (
					<span className="gpe-store-note">
						The store browser stopped.{' '}
						<button className="gpe-store-link" onClick={() => void reopen(store)}>
							Open It Again
						</button>
					</span>
				)}
			</div>
		</div>
	);
}
function reopen(store: ShopId) {
	const url = nav.url || HOME[store];
	teardown();
	return openStoreBrowser(store, url);
}

/** Where the helper's window really is, against Steam's window (for Run diagnostics and by hand); null when it does not answer. */
export async function storeBrowserWhere(): Promise<null | Record<string, number | boolean>> {
	const r = await askBrowser({ t: 'where' });
	return r && r.t === 'where' ? r : null;
}
export { rectOf as storeBrowserRect };

historyOpener((url) => {
	const store = STORE_OF(url);
	if (store) void openStoreBrowser(store, url);
});
g.__gpeStoreBrowser = { force: forceStoreBrowserFailure, where: storeBrowserWhere, open: openStoreBrowser, close: closeStoreBrowser, nav: () => nav, facts: () => lastFacts, phase: () => phase, send: sendToBrowser, ask: askBrowser, rect: rectOf };
