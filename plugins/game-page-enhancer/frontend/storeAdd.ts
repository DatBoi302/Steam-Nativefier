import { goQuietly } from './pageWatcher';
import { asJson } from './bridge';
import { openInBrowser } from './openLink';
import { addGame, importRecords, itchInstalled, lastImportScan, onImportChange, scanImport, syncOwned, type ImportGame } from './importer';
import { downloadOf, openItchInstall } from './itchInstall';
import { xboxIdIn, xboxPage, xboxProduct } from './xbox';
import { getStorefrontMenu } from './prefs';
import { createElement, useEffect, useState } from 'react';
import { closeStoreBrowser, isStoreBrowserOpen, onStoreBrowser, storeBarExtras, storeBrowserNav } from './storeBrowser';
import { getLibraryDocument } from './dom';
import { BAR_ICON, BAR_STYLE, barTextClass, fillBarButton, onStoreBar } from './storeBar';

/**
 * "Add to Steam" in Steam's address bar on a game's page in the Epic, GOG and itch.io shops (Store menu). It does what Settings > Add games
 * does for that game and then shows its library page; an itch.io game goes straight on to its download dialog (which file, which folder).
 * itch.io: any game with files this account may download, so always-free games too, which itch.io never lists as owned. Epic and GOG: games in
 * the account's library (claimed or bought first).
 * itch.io's login page does not get past its bot check in Steam's browser (see Docs/Itch-Findings.md). Every itch.io page therefore shows an
 * optional "Open in browser" button (nothing opens by itself); the plugin's own sign-in or API key sees the game afterwards.
 */

type Store = 'epic' | 'gog' | 'itch' | 'xbox';
type Target = { store: Store; url: string; slug: string };
type State = { url: string; phase: 'look' | 'ready' | 'busy' | 'in' | 'no' | 'signin' | 'claim'; text: string; retry?: boolean; game?: ImportGame; appid?: number; /** the files are not on itch.io */ away?: boolean };

const MARK = 'data-gpe-store-add';
const g = globalThis as any;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const plain = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^\p{L}\p{N}]/gu, '');

/** The address of the shop page on show: the store browser's when its panel is open, else Steam's own browser's. */
const hereUrl = (): string => (isStoreBrowserOpen() ? storeBrowserNav().url : String(g.MainWindowBrowserManager?.m_URL ?? ''));
const target = (): Target | null => shopTarget(hereUrl());
/** Which game an address of a shop stands for. Pure. */
export function shopTarget(url: string): Target | null {
	const u = url.split(/[?#]/)[0];
	let m = u.match(/^https:\/\/([\w-]+)\.itch\.io\/([\w-]+)(?:\/.*)?$/); // also its deeper pages: /download/..., /purchase, /devlog/...
	if (m && m[1] !== 'www') return { store: 'itch', url: `https://${m[1]}.itch.io/${m[2]}`, slug: m[2] };
	m = u.match(/^https:\/\/www\.gog\.com\/(?:[a-z]{2}(?:-[A-Za-z]+)?\/)?game\/(\w+)\/?$/);
	if (m) return { store: 'gog', url: u, slug: m[1] };
	m = u.match(/^https:\/\/store\.epicgames\.com\/(?:[a-zA-Z-]{2,7}\/)?p\/([\w-]+)\/?$/);
	if (m) return { store: 'epic', url: u, slug: m[1] };
	const x = xboxIdIn(u);
	if (x) return { store: 'xbox', url: u, slug: x };
	return null;
}

/** The library entry of a game the importer added, while the shortcut still exists. */
function added(store: string, id: string): number | undefined {
	for (const [k, r] of Object.entries(importRecords())) {
		const appid = Number(k) >>> 0;
		if (r.store === store && r.id === id && g.appStore?.GetAppOverviewByAppID?.(appid)) return appid;
	}
	return undefined;
}

function inLibrary(t: Target, games: ImportGame[]): ImportGame | undefined {
	const want = [plain(t.slug), plain(t.slug.replace(/-[0-9a-f]{5,6}$/, ''))]; // Epic ends some addresses with a short code
	const hits = games.filter((x) => x.store === t.store && (x.page?.split(/[?#]/)[0].endsWith('/' + t.slug) || want.includes(plain(x.title))));
	return hits.find((x) => !x.shortcut) ?? hits[0]; // a bundle's page stands for several games: the next one not added yet
}

const ITCH_LOGIN = /^https:\/\/itch\.io\/(login|register)\b/;

async function lookUp(t: Target, again: boolean): Promise<State> {
	const no = (text: string, retry = true): State => ({ url: t.url, phase: 'no', text: retry ? `${text} · Check again` : text, retry });
	if (t.store === 'itch') {
		const p = asJson<{ ok: boolean; id?: string; title?: string; cover?: string; free?: boolean }>(await backend.itch_page(t.url));
		if (!p.ok || !p.id) return no('', false); // not a game's page
		const have = added('itch', p.id);
		if (have) {
			// the shortcut alone is not the game: its files decide
			if (downloadOf(have) || (await itchInstalled(have))) return { url: t.url, phase: 'in', text: 'In your library · Open', appid: have };
			return { url: t.url, phase: 'ready', text: 'Install', appid: have, game: { store: 'itch', id: p.id, title: p.title || t.slug, installed: false, page: t.url } };
		}
		const r = asJson<{ ok: boolean; reason?: string; owned?: boolean; external?: boolean; uploads?: Array<{ demo: boolean }> }>(await backend.itch_uploads(p.id));
		if (r.reason === 'signedOut') return { url: t.url, phase: 'signin', text: 'Sign in to itch.io to add it' };
		if (!r.ok) return no('itch.io did not answer');
		const files = Array.isArray(r.uploads) ? r.uploads : [];
		if (!files.length && r.external) return { url: t.url, phase: 'claim', text: 'Download is on another site · Open in browser', away: true };
		if (!files.length) return p.free || r.owned ? no('No Windows download here', false) : { url: t.url, phase: 'claim', text: 'Buy or claim it in your browser' };
		const game: ImportGame = { store: 'itch', id: p.id, title: p.title || t.slug, installed: false, cover: p.cover, page: t.url, owned: r.owned };
		return { url: t.url, phase: 'ready', text: files.every((f) => f.demo) ? 'Add the demo to Steam' : 'Add to Steam', game };
	}
	if (t.store === 'xbox') {
		// what this account owns is not known here: Windows says so when it installs
		const p = await xboxProduct(t.slug);
		if (!p) return no('', false);
		const have = added('xbox', p.id);
		if (have) return { url: t.url, phase: 'in', text: 'In your library · Open', appid: have }; // Install or Play is on its page
		if (!p.pc) return no('Not for PC', false);
		const there = lastImportScan()?.games.find((x) => x.store === 'xbox' && x.id === p.id && x.installed);
		return { url: t.url, phase: 'ready', text: 'Add to Steam', game: there ?? { store: 'xbox', id: p.id, title: p.title, installed: false, cover: p.cover, family: p.family, page: xboxPage(p.id) } };
	}
	if (again) await syncOwned(true);
	const last = lastImportScan();
	const scan = again || !last ? await scanImport() : last;
	const x = inLibrary(t, scan.games ?? []);
	if (!x) return no('Not in your library yet');
	if (x.shortcut) return { url: t.url, phase: 'in', text: 'In your library · Open', appid: x.shortcut };
	return { url: t.url, phase: 'ready', text: 'Add to Steam', game: x };
}

let state: State | null = null;
let btn: HTMLElement | null = null;

const addListeners = new Set<() => void>();
function paint() {
	addListeners.forEach((l) => l());
	if (!btn || !state) return;
	const s = state;
	const chip = s.phase === 'look' || s.phase === 'busy' || (s.phase === 'no' && !s.retry);
	const filled = s.phase === 'ready' || s.phase === 'signin' || s.phase === 'claim';
	const icon = s.phase === 'look' || s.phase === 'busy' ? BAR_ICON.busy : s.phase === 'in' ? BAR_ICON.ok : s.phase === 'no' ? BAR_ICON.err : BAR_ICON.get;
	btn.style.display = s.text ? 'inline-flex' : 'none';
	fillBarButton(btn, icon, s.text);
	btn.style.cursor = chip ? 'default' : 'pointer';
	btn.style.background = filled ? BAR_STYLE.background! : 'transparent';
	btn.style.boxShadow = filled ? BAR_STYLE.boxShadow! : 'none';
	btn.style.color = filled ? BAR_STYLE.color! : s.phase === 'in' ? '#8fbf4a' : 'rgba(255,255,255,.6)';
	btn.setAttribute('aria-disabled', chip ? 'true' : 'false');
}

/** An answer for a page that was left meanwhile is dropped. */
function put(s: State) {
	if (state?.url !== s.url) return;
	state = s;
	paint();
}

async function look(t: Target, again = false) {
	state = { url: t.url, phase: 'look', text: 'Checking…' };
	paint();
	try {
		put(await lookUp(t, again));
	} catch (e) {
		console.warn('[GamePageEnhancer] store page: ' + String(e));
		put({ url: t.url, phase: 'no', text: 'Could not check · Check again', retry: true });
	}
}

async function click(): Promise<void> {
	const s = state;
	const t = target();
	if (!s || !t || s.url !== t.url || s.phase === 'look' || s.phase === 'busy') return;
	if (s.phase === 'claim') {
		g.SteamClient?.System?.OpenInSystemBrowser?.(s.url);
		if (s.away) return;
		return put({ url: s.url, phase: 'no', text: 'Claimed it? Check again', retry: true });
	}
	if (s.phase === 'signin') {
		await look(t, true); // signed in meanwhile?
		if (state?.phase === 'signin') g.__gpeSettings?.open?.('stores.acc');
		return;
	}
	if (s.phase === 'in') {
		if (g.appStore?.GetAppOverviewByAppID?.(s.appid)) {
			if (isStoreBrowserOpen()) closeStoreBrowser();
			goQuietly(`/library/app/${s.appid}`);
		}
		else void look(t, true); // removed from the library since
		return;
	}
	if (s.phase === 'no') return void (s.retry && look(t, true));
	const game = s.game!;
	put({ ...s, phase: 'busy', text: s.appid ? 'Opening…' : `Adding ${game.title}…` });
	try {
		const appid = s.appid ?? (await addGame(game));
		const stayed = target()?.url === s.url;
		put({ url: s.url, phase: 'in', text: 'In your library · Open', appid });
		if (!stayed) return; // the user browsed on: leave them there
		if (isStoreBrowserOpen()) closeStoreBrowser(); // the shop covers the library: leave it for the game's page
		goQuietly(`/library/app/${appid}`);
		if (game.store === 'itch') {
			await wait(1200); // a page change closes the dialog, so it opens on the game's own page
			openItchInstall({ appid, game: game.id, title: game.title, page: game.page });
		}
	} catch (e) {
		console.warn('[GamePageEnhancer] add from the store: ' + String(e));
		put({ ...s, phase: 'ready', text: 'It was not added. Try again' });
	}
}


const MARK_B = 'data-gpe-store-browser';
let bbtn: HTMLElement | null = null;
const ITCH_PAGE = /^https:\/\/([\w-]+\.)?itch\.io\//;

/** An address for another browser: Cloudflare's own check tokens and the fragment stay behind. */
export function cleanUrl(url: string): string {
	try {
		const u = new URL(url);
		[...u.searchParams.keys()].filter((k) => k.startsWith('__cf_')).forEach((k) => u.searchParams.delete(k));
		u.hash = '';
		return u.toString();
	} catch {
		return url;
	}
}

/** The optional "Open in browser" button on every itch.io page: the user's own browser passes the check this one may not. */
function syncBrowser(doc: Document, bar: Element | null): void {
	const here = String(g.MainWindowBrowserManager?.m_URL ?? '');
	if (!getStorefrontMenu() || !bar || !ITCH_PAGE.test(here) || bar.classList.contains('gpe-store-bar')) {
		doc.querySelectorAll(`[${MARK_B}]`).forEach((n) => n.remove());
		bbtn = null;
		return;
	}
	if (!bbtn?.isConnected || bbtn.parentElement !== bar) {
		doc.querySelectorAll(`[${MARK_B}]`).forEach((n) => n.remove());
		const b = doc.createElement('div');
		bbtn = b;
		b.setAttribute(MARK_B, '');
		b.setAttribute('role', 'button');
		Object.assign(b.style, BAR_STYLE, { background: 'transparent', boxShadow: 'none', color: 'rgba(255,255,255,.7)', cursor: 'pointer' });
		b.addEventListener('click', () => openInBrowser({ currentTarget: null } as any, cleanUrl(String(g.MainWindowBrowserManager?.m_URL ?? ''))));
		b.addEventListener('mouseenter', () => (b.style.filter = 'brightness(1.3)'));
		b.addEventListener('mouseleave', () => (b.style.filter = ''));
		insertInBar(bar, b);
	}
	const login = ITCH_LOGIN.test(here);
	const label = login ? 'Login not loading? Open this page in your browser' : 'Open in browser';
	if (bbtn.textContent !== label) bbtn.textContent = label; // the bar is watched: writing the same text again would repaint forever
	bbtn.title = login
		? 'itch.io’s security check does not always pass inside Steam. Your own browser opens the same page. To use itch.io games in this plugin, sign in under Settings > Stores > Accounts.'
		: 'Opens this page in your own browser (for example to sign in, buy or claim a game). Nothing is changed in Steam.';
}

/** Steam's address bar: after its text; the store browser's own bar: after the store switch. */
function insertInBar(bar: Element, node: HTMLElement) {
	const own = bar.classList.contains('gpe-store-bar');
	bar.insertBefore(node, own ? bar.querySelector(':scope > .gpe-store-seg')?.nextSibling ?? null : bar.querySelector(`:scope > ${barTextClass()}`)?.nextSibling ?? null);
}
function sync(doc: Document, bar: Element | null): void {
	const own = !!bar?.classList.contains('gpe-store-bar');
	if (isStoreBrowserOpen() && !own) return; // Steam's address bar is not what shows the shop now: the store browser's own bar calls this
	if (own || !isStoreBrowserOpen()) {
		// the store browser's own bar draws the button itself (AddButton below); this only keeps the lookup for the page on show
		if (own) {
			const t = getStorefrontMenu() ? target() : null;
			if (!t) state = null;
			else if (state?.url !== t.url) void look(t);
			paint();
			return;
		}
	}
	syncBrowser(doc, bar);
	const t = getStorefrontMenu() ? target() : null;
	if (!t || !bar) {
		doc.querySelectorAll(`[${MARK}]`).forEach((n) => n.remove());
		btn = null;
		if (!t) state = null;
		return;
	}
	if (!btn?.isConnected || btn.parentElement !== bar) {
		doc.querySelectorAll(`[${MARK}]`).forEach((n) => n.remove());
		btn = doc.createElement('div');
		btn.setAttribute(MARK, '');
		btn.setAttribute('role', 'button');
		Object.assign(btn.style, BAR_STYLE);
		btn.addEventListener('click', () => void click());
		btn.addEventListener('mouseenter', () => btn && btn.style.cursor === 'pointer' && (btn.style.filter = 'brightness(1.12)'));
		btn.addEventListener('mouseleave', () => btn && (btn.style.filter = ''));
		insertInBar(bar, btn);
		paint();
	}
	if (state?.url !== t.url) void look(t);
}

export function startStoreAdd() {
	// installed, uninstalled or removed meanwhile: looked up again the next time the page shows
	onImportChange(() => {
		if (state && (state.phase === 'in' || state.phase === 'ready') && /\.itch\.io\//.test(state.url)) state = null;
	});
	onStoreBar(sync);
	// the store browser's own bar (storeBrowser.tsx): the same button, on every change of its page
	const own = () => {
		const doc = getLibraryDocument();
		sync(doc, isStoreBrowserOpen() ? doc.querySelector('.gpe-store-bar') : null);
	};
	onStoreBrowser(own);
}

// debugging aid (CDP)
/** Whether an address is itch.io's login or register page (those open in the system browser, see sync). */
export const isItchLogin = (url: string): boolean => ITCH_LOGIN.test(url);

(globalThis as any).__gpeStoreAdd = { target, state: () => state, click, isItchLogin, cleanUrl };

/** The store browser's own bar: the same button as Steam's address bar had, drawn by React from the same state. */
function AddButton() {
	const [, bump] = useState(0);
	useEffect(() => {
		const l = () => bump((n) => n + 1);
		addListeners.add(l);
		return () => void addListeners.delete(l);
	}, []);
	const s = state;
	if (!s || !s.text || !getStorefrontMenu()) return null;
	const chip = s.phase === 'look' || s.phase === 'busy' || (s.phase === 'no' && !s.retry);
	const filled = s.phase === 'ready' || s.phase === 'signin' || s.phase === 'claim';
	const icon = s.phase === 'look' || s.phase === 'busy' ? BAR_ICON.busy : s.phase === 'in' ? BAR_ICON.ok : s.phase === 'no' ? BAR_ICON.err : BAR_ICON.get;
	const style: Record<string, string> = {
		...(BAR_STYLE as Record<string, string>),
		position: 'relative', left: 'auto', top: 'auto', transform: 'none', margin: '0 4px',
		cursor: chip ? 'default' : 'pointer',
		background: filled ? BAR_STYLE.background! : 'transparent',
		boxShadow: filled ? BAR_STYLE.boxShadow! : 'none',
		color: filled ? BAR_STYLE.color! : s.phase === 'in' ? '#8fbf4a' : 'rgba(255,255,255,.6)',
	};
	return createElement(
		'div',
		{ role: 'button', 'aria-disabled': chip ? 'true' : 'false', style, onClick: () => void click() },
		createElement('span', { style: { display: 'inline-flex' }, dangerouslySetInnerHTML: { __html: `<svg viewBox="0 0 16 16" width="13" height="13" style="flex:none;display:block">${icon}</svg>` } }),
		createElement('span', null, s.text)
	);
}
storeBarExtras.push({ render: () => createElement(AddButton) });
