import { breaks } from './diag/breaks';
import { getLibraryDocument } from './dom';
import { onNavigate } from './pageWatcher';
import { steamSel } from './steamSelectors';

/**
 * The address bar of Steam's own store view (`.URLBar`, part of the library window, so nothing is injected into the web page and no `[webkit]`
 * entry is needed): the look of a button in it, and a call whenever the bar or the address may have changed. Used by storeAdd.ts. The bar is
 * found by the hashed class of Steam's own CSS module (the readable name is added at run time by theme support and is missing without a theme).
 */

const g = globalThis as any;
const barClasses = (): { bar: string; text: string } => ({ bar: steamSel('browser', 'URLBar'), text: steamSel('browser', 'URLBarText') });
const findBar = (doc: Document) => doc.querySelector(barClasses().bar);
export const barTextClass = () => barClasses().text;

// Steam's own green "Install" button, sized to the address bar and centred in it (out of the flex flow, so the extensions icon keeps its place on the right)
const GREEN = 'linear-gradient(to right, #75b022 5%, #588a1b 95%)';
export const BAR_STYLE: Partial<CSSStyleDeclaration> = {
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
export const BAR_ICON = {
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
	if (!breaks.barfill && (b as any).__gpeFill === key && b.childElementCount === 2) return;
	(b as any).__gpeFill = key;
	b.innerHTML = `<svg viewBox="0 0 16 16" width="13" height="13" style="flex:none;display:block;pointer-events:none">${icon}</svg><span style="pointer-events:none"></span>`;
	(b.lastChild as HTMLElement).textContent = text;
}

const listeners = new Set<(doc: Document, bar: Element | null) => void>();
export const onStoreBar = (f: (doc: Document, bar: Element | null) => void): void => void listeners.add(f);
function sync() {
	const doc = getLibraryDocument();
	const bar = findBar(doc);
	listeners.forEach((f) => f(doc, bar));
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

export function startStoreBar() {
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
				if (u !== last) {
					last = u;
					sync();
				}
			}, 700);
		}
	};
	onNavigate(onRoute);
	onRoute(); // the plugin may load while the store view is already open (a reload): no route change will come to start the watch
}
