import { ChromeDevToolsProtocol } from 'millennium';
import { escFor, openLayer } from './layers';
import { createElement, useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { loadAccounts, STORE_NAMES, type StoreId } from './accounts';
import { asJson } from './bridge';
import { ensureStyles, getLibraryDocument } from './dom';
import { openInBrowser } from './openLink';
import { breaks } from './diag/breaks';
import { onNavigate } from './pageWatcher';
import { XBOX_HOME } from './xbox';
import { xboxLiveWhy } from './xboxLive';
import { Btn } from './ui';
import { askBrowser, browserGo, isStoreBrowserOpen, onStoreBrowser, onStoreRedirect, openStoreBrowser, setStoreBanner, storeBrowserNav, closeStoreBrowser, storeBarExtras } from './storeBrowser';
import { SYMBOLS } from './symbols';

/**
 * The sign-in window: the store's OWN login page in a Steam browser view laid over our card, the header showing the page's real host.
 * The one-time code is taken from the redirect (GOG and itch: the address; Epic: a JSON page, read over DevTools), handed to the backend
 * and the window closes itself. Nothing is typed by us and no address with a code is ever logged.
 * It opens with a choice: here (the store browser, storeBrowser.tsx), the user's own browser, or itch.io's API key.
 * "Use my browser" is the same sign-in in the system browser (saved passwords; Cloudflare's check can fail in Steam's view). The
 * redirect can't reach us from there, so the backend's helper reads it off the browser (signinwatch.lua); pasting it by hand stays
 * as the way that always works.
 * The view draws above all HTML, so it is hidden whenever the card shows something of its own.
 */

type Phase = 'choose' | 'loading' | 'page' | 'browser' | 'key' | 'working' | 'done' | 'error';

const GOG_DONE = 'https://embed.gog.com/on_login_success';
const EPIC_DONE = 'https://www.epicgames.com/id/api/redirect';
export const COOKIE_DOMAINS: Record<StoreId, string> = { epic: 'epicgames.com', gog: 'gog.com', itch: 'itch.io', xbox: 'live.com' };
/** Where itch.io and Microsoft send the answer: an address of this PC, caught before anything opens it. */
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost):17854(\/|$)/;
const isBack = (store: StoreId, u: URL): boolean => (store === 'itch' ? u.host === '127.0.0.1:17854' && u.pathname === '/itch' : store === 'xbox' && u.host === 'localhost:17854' && u.pathname === '/');
const refusedLine = (store: StoreId) => `${STORE_NAMES[store]} was not given access. Nothing was changed.`;
/** Xbox names its reason, the others send a sentence. */
const whyNot = (r: { error?: string; xbox?: boolean }) => (r.xbox ? xboxLiveWhy(r.error) : (r.error ?? 'The sign-in did not work.'));

const log: string[] = [];
const note = (s: string) => {
	log.push(`${new Date().toISOString().slice(11, 19)} ${s}`);
	if (log.length > 400) log.shift();
};
export const signInLog = () => log.slice();
/** Which way to sign in: 'here' = the store browser, 'page' = Steam's own view inside the card (when that browser cannot start), none = the card asks. */
type Way = 'here' | 'page' | 'key';
/** An address without its query or fragment (those carry the codes). */
const bare = (url: string) => String(url).split(/[?#]/)[0].slice(0, 120);
const parse = (url: string): URL | null => {
	try {
		return new URL(url);
	} catch {
		return null;
	}
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const sc = () => (globalThis as any).SteamClient;

function makeView(name: string): any {
	const win = getLibraryDocument().defaultView as any;
	const bv = sc().BrowserView.Create({ parentPopupBrowserID: win.SteamClient.Browser.GetBrowserID(), strInitialURL: 'about:blank', strName: name });
	bv.SetVisible(false);
	return bv;
}

/** Runs `fn` with a DevTools session on the page showing an address that starts with `prefix`. */
async function withPage<T>(prefix: string, fn: (session: string) => Promise<T>): Promise<T | undefined> {
	const { targetInfos } = await ChromeDevToolsProtocol.send('Target.getTargets');
	const target = targetInfos.find((t: { type: string; url: string }) => t.type === 'page' && t.url.startsWith(prefix));
	if (!target) return undefined;
	const { sessionId } = await ChromeDevToolsProtocol.send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
	try {
		return await fn(sessionId);
	} finally {
		await ChromeDevToolsProtocol.send('Target.detachFromTarget', { sessionId }).catch(() => undefined);
	}
}

/** Sign-out also forgets the store's cookies in Steam's browser, or the next sign-in would pick the same account by itself. */
export async function dropStoreCookies(store: StoreId): Promise<number> {
	let dropped = 0;
	let bv: any;
	const marker = `about:blank#gpe-cookies-${store}`;
	try {
		bv = makeView('gpe-cookies');
		bv.LoadURL(marker);
		await sleep(700);
		await withPage(marker, async (session) => {
			const { cookies } = await ChromeDevToolsProtocol.send('Network.getAllCookies', undefined, session);
			const domain = COOKIE_DOMAINS[store];
			for (const c of cookies) {
				const d = c.domain.replace(/^\./, '');
				if (d !== domain && !d.endsWith('.' + domain)) continue;
				await ChromeDevToolsProtocol.send('Network.deleteCookies', { name: c.name, domain: c.domain, path: c.path }, session);
				dropped++;
			}
		});
	} catch (e) {
		note('cookies: ' + String(e));
	} finally {
		if (bv) sc().BrowserView.Destroy(bv);
	}
	note(`cookies dropped for ${store}: ${dropped}`);
	return dropped;
}

/** The cookie a store's website keeps for a signed-in visitor. */
export const SESSION_COOKIES: Record<StoreId, RegExp> = { epic: /^EPIC_(SSO|BEARER_TOKEN|EG1)$/, gog: /^gog-al$/, itch: /^itchio$/, xbox: /^(WLSSC|MSPAuth|__Host-MSAAUTHP?)$/ };

/** Whether the store's website is signed in in Steam's browser (looks at cookie names only). */
export async function hasStoreSession(store: StoreId): Promise<boolean> {
	let bv: any;
	const marker = `about:blank#gpe-session-${store}`;
	try {
		bv = makeView('gpe-session');
		bv.LoadURL(marker);
		await sleep(500);
		const found = await withPage(marker, async (session) => {
			const { cookies } = await ChromeDevToolsProtocol.send('Network.getAllCookies', undefined, session);
			const domain = COOKIE_DOMAINS[store];
			return cookies.some((c: { name: string; domain: string }) => {
				const d = c.domain.replace(/^\./, '');
				return (d === domain || d.endsWith('.' + domain)) && SESSION_COOKIES[store].test(c.name);
			});
		});
		return !!found;
	} catch (e) {
		note('session: ' + String(e));
		return false;
	} finally {
		if (bv) sc().BrowserView.Destroy(bv);
	}
}

/**
 * Signs GOG's website in in Steam's browser: a hidden page asks GOG's site who is signed in, with the launcher sign-in on the request, and GOG
 * answers with its normal login cookie. The header lives only in this page's DevTools session and goes to that one address.
 */
export async function setGogSession(token: string): Promise<void> {
	let bv: any;
	const marker = 'about:blank#gpe-gog-session';
	try {
		bv = makeView('gpe-gog-session');
		bv.LoadURL(marker);
		await sleep(500);
		await withPage(marker, async (session) => {
			await ChromeDevToolsProtocol.send('Network.enable', undefined, session);
			await ChromeDevToolsProtocol.send('Network.setExtraHTTPHeaders', { headers: { Authorization: `Bearer ${token}` } }, session);
			await ChromeDevToolsProtocol.send('Page.navigate', { url: 'https://www.gog.com/userData.json' }, session);
			for (let i = 0; i < 20; i++) {
				await sleep(300);
				const { cookies } = await ChromeDevToolsProtocol.send('Network.getAllCookies', undefined, session);
				if (cookies.some((c: { name: string; domain: string }) => SESSION_COOKIES.gog.test(c.name) && c.domain.endsWith('gog.com'))) break;
			}
		});
	} catch {
		note('gog session: could not be set'); // never the token
	} finally {
		if (bv) sc().BrowserView.Destroy(bv);
	}
}

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => b64url(crypto.getRandomValues(new Uint8Array(48)));

/** What the user copied from their browser: the address, Epic's page of text, or the bare code. Never logged or shown. */
function pastedCode(store: StoreId, raw: string, state: string): { code: string } | { problem: string } {
	const s = raw.trim();
	if (store === 'epic') {
		const m = s.match(/"authorizationCode"\s*:\s*"([\w-]+)"/);
		if (m) return { code: m[1] };
		if (s.includes('"authorizationCode"')) return { problem: 'Epic has not given a code yet. Sign in there, then use “Open the page again” and copy the new text.' };
	} else {
		const u = parse(s);
		const right = u && (store === 'gog' ? u.origin + u.pathname === GOG_DONE : isBack(store, u));
		const code = right ? u.searchParams.get('code') : null;
		if (code) {
			if (store !== 'gog' && u!.searchParams.get('state') !== state) return { problem: 'That address is from an earlier try. Use “Open the page again”.' };
			return { code };
		}
	}
	if (/^[\w-]{24,}$/.test(s)) return { code: s };
	return { problem: store === 'epic' ? 'That is not Epic’s text. It contains “authorizationCode”.' : 'That is not the address. Copy the one in the address bar after you have signed in.' };
}

function Way({ d, title, text, main, disabled, onClick }: { d: string; title: string; text: string; main?: boolean; disabled?: boolean; onClick: () => void }) {
	return (
		<button type="button" className={`gpe-signin-way ${main ? 'main' : ''}`} disabled={disabled} onClick={onClick}>
			<svg viewBox="0 0 24 24" aria-hidden="true">
				<path d={d} />
			</svg>
			<span>
				<b>{title}</b>
				<small>{text}</small>
			</span>
		</button>
	);
}
const PASTE_HELP: Record<StoreId, string> = {
	epic: 'When you see a page of plain text, select all of it and copy it (Ctrl+A, Ctrl+C).',
	gog: 'When the sign-in ends on a page of GOG’s (it can be blank), copy its address (Ctrl+L, Ctrl+C).',
	itch: 'Copy the address of the page you end on (Ctrl+L, Ctrl+C).',
	xbox: 'Copy the address of the page you end on (Ctrl+L, Ctrl+C).',
};

function SignIn({ store, startWith }: { store: StoreId; startWith?: Way }) {
	const [phase, setPhase] = useState<Phase>(startWith ? 'loading' : 'choose');
	const [host, setHost] = useState('');
	const [text, setText] = useState('');
	const [attempt, setAttempt] = useState(0);
	const [ready, setReady] = useState(false);
	/** whether the answer is being picked up from the browser by itself */
	const [auto, setAuto] = useState(true);
	const [problem, setProblem] = useState('');
	const [paste, setPaste] = useState('');
	/** what the running attempt offers the buttons (its address, verifier and state live in the effect) */
	const act = useRef<{ browser: () => void; paste: (text: string) => void; key: () => void } | null>(null);
	const body = useRef<HTMLDivElement | null>(null);
	const view = useRef<any>(null);
	/** itch.io only: an API key the user made on itch.io, the optional way in */
	const [keyText, setKeyText] = useState('');
	const useKey = async () => {
		const key = keyText;
		const mine = body.current?.closest('.gpe-signin-host');
		setKeyText('');
		setProblem('');
		setPhase('working');
		const r = asJson<{ ok: boolean; name?: string; error?: string }>(await backend.accounts_itch_key(key).catch(() => '{}'));
		await Promise.resolve(loadAccounts()).catch(() => undefined);
		if (!r.ok) {
			setProblem(r.error ?? 'The key did not work.');
			setKeyText(key); // not to be looked up again
			return setPhase('key');
		}
		setText(r.name ?? '');
		setPhase('done');
		setTimeout(() => isOpenCard(mine) && closeSignIn(), 2500); // not the card of another store opened since
	};
	const name = STORE_NAMES[store];
	current.phase = phase;
	current.host = host;

	useEffect(() => {
		let dead = false;
		let caught = false;
		let shown = false;
		let epicNudged = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const verifier = random();
		const state = random();
		setText('');
		setHost('');
		setReady(false);
		setProblem('');
		setPaste('');
		if (startWith === 'key' && store === 'itch' && attempt === 0) return void setPhase('key'); // the key card needs no page
		const choose = attempt > 0 || !startWith; // "Back" and "Try again" lead to the choice
		setPhase(choose ? 'choose' : 'loading');
		let address = '';
		/** counts the trips to the browser: a newer one ends the wait of the one before */
		let round = 0;
		const stopWatch = () => {
			if (round) void backend.accounts_browser_stop();
		};

		const dropView = () => {
			const bv = view.current;
			view.current = null;
			current.view = null;
			if (!bv) return;
			bv.SetVisible(false);
			sc().BrowserView.Destroy(bv);
		};

		const fail = (why: string) => {
			if (dead) return;
			note('failed: ' + why);
			setText(why);
			setPhase('error');
		};
		const finish = async (code: string) => {
			if (dead || caught) return;
			caught = true;
			clearTimeout(timer);
			stopWatch();
			note('code received');
			// leave the redirect page before it runs: Steam's own logs keep a page's console lines with its full address, code included
			view.current?.LoadURL('about:blank');
			setPhase('working');
			const r = asJson<{ ok: boolean; name?: string; error?: string; xbox?: boolean }>(await backend.accounts_finish(store, code, verifier).catch(() => '{}'));
			await Promise.resolve(loadAccounts()).catch(() => undefined);
			if (dead) return;
			if (!r.ok) return fail(whyNot(r));
			setText(r.name ?? '');
			setPhase('done');
			setTimeout(() => !dead && closeSignIn(), 2500);
		};
		/** Epic answers the redirect with JSON in the page: a code once the user is signed in. */
		const readEpic = async (): Promise<void> => {
			for (let i = 0; i < 4 && !dead && !caught; i++) {
				const json = await withPage(EPIC_DONE, async (session): Promise<string> => {
					const r = await ChromeDevToolsProtocol.send('Runtime.evaluate', { expression: 'document.body ? document.body.innerText : ""', returnByValue: true }, session);
					return String(r.result?.value ?? '');
				}).catch((e): undefined => void note('read: ' + String(e)));
				try {
					const code = JSON.parse(json ?? '').authorizationCode;
					if (typeof code === 'string' && code) return void finish(code);
					return; // signed out: Epic's login page takes over
				} catch {
					await sleep(500);
				}
			}
		};
		const seen = (url: string, done: boolean) => {
			const u = parse(url);
			if (dead || caught || !u) return;
			const at = u.origin + u.pathname;
			if (store === 'gog' && at === GOG_DONE) {
				const code = u.searchParams.get('code');
				if (code) void finish(code);
			} else if (isBack(store, u)) {
				if (u.searchParams.get('error')) return fail(refusedLine(store));
				const code = u.searchParams.get('code');
				if (!code) return;
				if (u.searchParams.get('state') !== state) return fail('The answer did not belong to this sign-in. Try again.');
				void finish(code);
			} else if (store === 'epic' && done) {
				if (at === EPIC_DONE) void readEpic();
				else if (u.host === 'www.epicgames.com' && !u.pathname.startsWith('/id/') && !epicNudged) {
					// signed in but Epic went to its own site instead of back: ask for the code once
					epicNudged = true;
					view.current?.LoadURL(`${EPIC_DONE}?clientId=34a02cf8f4414e29b15921876da36f9a&responseType=code`);
				}
			}
		};

		const onStart = (url: string) => {
			note('start ' + bare(url));
			seen(url, false);
		};
		const onDone = (url: string) => {
			if (!url || url.startsWith('about:')) return;
			note('loaded ' + bare(url));
			const u = parse(url);
			if (u && !LOCAL.test(url)) setHost(u.host);
			seen(url, true);
			if (!caught && !dead) {
				shown = true;
				clearTimeout(timer);
				setPhase((p) => (p === 'loading' ? 'page' : p));
			}
		};
		const onError = (code: number | string, url: string) => {
			note(`load error ${code} ${bare(url)}`);
			// -3: a navigation replaced this one; -102 on the loopback address is the itch redirect itself
			if (!shown && !caught && Number(code) !== -3 && !LOCAL.test(String(url))) fail('The sign-in page could not be loaded.');
		};

		const start = async () => {
			const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
			const r = asJson<{ ok: boolean; url?: string; error?: string }>(await backend.accounts_auth_url(store, b64url(new Uint8Array(digest)), state));
			if (dead) return;
			if (!r.ok || !r.url) return fail(r.error ?? 'The sign-in could not be started.');
			address = r.url;
			setReady(true);
			if (choose) return;
			const bv = makeView('gpe-signin');
			view.current = bv;
			current.view = bv;
			bv.on('start-request', onStart);
			bv.on('finished-request', onDone);
			bv.on('load-error', onError);
			bv.LoadURL(r.url);
			timer = setTimeout(() => !shown && fail('The sign-in page did not load in time.'), 30_000);
		};
		void start().catch((e) => fail(String(e)));

		const paste = (text: string) => {
			const r = pastedCode(store, text, state);
			if ('code' in r) void finish(r.code);
			else setProblem(r.problem);
		};
		const poll = async () => asJson<{ ready?: boolean; answer?: string }>(await backend.accounts_browser_poll());
		const browser = async () => {
			if (dead || caught || !address) return;
			// the user takes as long as they like over there: no load timeout, and the same verifier and state stay
			shown = true;
			clearTimeout(timer);
			dropView();
			note('system browser');
			setProblem('');
			setAuto(true);
			setPhase('browser');
			const mine = ++round;
			const stale = () => dead || caught || mine !== round;
			// watch first, then open: the helper takes stock of what is open already, so an old tab is not taken for the answer
			let watching = false;
			try {
				if (asJson<{ ok: boolean }>(await backend.accounts_browser_watch(store)).ok)
					for (let i = 0; i < 25 && !watching && !stale(); i++) {
						await sleep(300);
						watching = !!(await poll()).ready;
					}
			} catch (e) {
				note('watch: ' + String(e));
			}
			if (stale()) return;
			openInBrowser({ currentTarget: null } as any, address);
			setAuto(watching);
			const until = Date.now() + 5 * 60_000;
			while (watching && !stale() && Date.now() < until) {
				await sleep(1000);
				const got = (await poll().catch(() => ({ answer: undefined }))).answer;
				if (!got || stale()) continue;
				note('answer read from the browser');
				(getLibraryDocument().defaultView as any)?.SteamClient?.Window?.BringToFront?.();
				return paste(got);
			}
			if (!stale()) setAuto(false);
		};
		// the key card needs no page: its load timeout may not throw the user out while they type
		const key = () => {
			shown = true;
			clearTimeout(timer);
			dropView();
			setProblem('');
			setPhase('key');
		};
		act.current = { browser: () => void browser(), paste, key };

		return () => {
			dead = true;
			clearTimeout(timer);
			stopWatch();
			dropView();
		};
	}, [store, attempt]);

	// the view follows the card's body while the store's page is what should be seen
	useEffect(() => {
		const el = body.current;
		const win = el?.ownerDocument.defaultView;
		if (!el || !win) return undefined;
		const place = (): void => {
			const bv = view.current;
			if (!bv) return;
			if (phase !== 'page') return void bv.SetVisible(false);
			const r = el.getBoundingClientRect();
			bv.SetBounds(Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height));
			bv.SetWindowStackingOrder(1); // Top
			bv.SetVisible(true);
			bv.SetFocus(true);
		};
		place();
		win.addEventListener('resize', place);
		const ro = new win.ResizeObserver(place);
		ro.observe(el);
		return () => {
			win.removeEventListener('resize', place);
			ro.disconnect();
		};
	}, [phase]);

	return (
		<div className={`gpe-signin ${phase === 'loading' || phase === 'page' ? '' : 'fit'}`} role="dialog" aria-label={`Sign in to ${name}`}>
			<div className="gpe-signin-top">
				<svg viewBox="0 0 24 24" aria-hidden="true">
					<path d={SYMBOLS.lock} />
				</svg>
				<div className="gpe-signin-title">
					<b>Sign in to {name}</b>
					<span>{phase === 'choose' ? 'On the store’s own page; the plugin never sees your password' : phase === 'browser' ? 'Waiting for you in your browser' : host ? `${host} · the store’s own page` : 'Opening the store’s page…'}</span>
				</div>
				<button type="button" className="gpe-emu-page-x" aria-label="Close (Esc)" title="Close (Esc)" onClick={closeSignIn}>
					<span />
					<span />
				</button>
			</div>
			<div className="gpe-signin-body" ref={body}>
				{phase === 'choose' && (
					<div className="gpe-signin-ways">
						<Way d="M3 5h18v14H3zM3 9h18" title="Sign in here" text="Name and password inside Steam. The shop is signed in as well." main onClick={() => (closeSignIn(), openSignIn(store, 'here'))} />
						<Way d="M14 4h6v6M20 4l-9 9M18 14v5H5V6h5" title="Use my browser" text="With the passwords and sign-ins saved there." disabled={!ready} onClick={() => act.current?.browser()} />
						{store === 'itch' && <Way d="M8 19a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM11 12l8-8M16 7l3 3" title="Use an API key" text="Paste a key you made on itch.io." onClick={() => act.current?.key()} />}
					</div>
				)}
				{phase === 'browser' && (
					<>
						{auto ? (
							<>
								<div className="gpe-signin-ring" />
								<div>Sign in on the page that opens in your browser. Steam picks up the answer by itself.</div>
								<div className="gpe-signin-dim">
									{store === 'itch' || store === 'xbox'
										? `${name} sends the answer straight back to the plugin.`
										: `While this waits, the plugin reads your browser’s address bar${store === 'epic' ? ' and Epic’s answer page' : ''} to find the answer.`}
								</div>
								<div className="gpe-signin-dim">Not picked up? {PASTE_HELP[store]} Then paste it here.</div>
							</>
						) : (
							<ol className="gpe-signin-steps">
								<li>Sign in on the page that opened in your browser.</li>
								<li>{PASTE_HELP[store]}</li>
								<li>Paste it here.</li>
							</ol>
						)}
						<input
							className="gpe-signin-paste"
							type="password"
							autoComplete="off"
							spellCheck={false}
							aria-label="Paste what you copied"
							placeholder="Ctrl+V"
							value={paste}
							onChange={(e) => setPaste(e.target.value)}
							onPaste={(e) => {
								e.preventDefault();
								const text = e.clipboardData.getData('text');
								setPaste(text);
								act.current?.paste(text);
							}}
							onKeyDown={(e) => e.key === 'Enter' && act.current?.paste(paste)}
						/>
						{problem && <div role="alert">{problem}</div>}
						<div className="gpe-signin-row">
							<Btn variant="primary" disabled={!paste.trim()} onClick={() => act.current?.paste(paste)}>
								Continue
							</Btn>
							<Btn variant="ghost" onClick={() => act.current?.browser()}>
								Open the page again
							</Btn>
							<Btn variant="ghost" onClick={() => setAttempt((n) => n + 1)}>
								Back
							</Btn>
						</div>
					</>
				)}
				{phase === 'key' && (
					<>
						<div>Make a key on itch.io (Settings, API keys) in your browser, copy it and paste it here. The plugin keeps it encrypted on this PC.</div>
						<div className="gpe-signin-dim">A key is not limited: itch.io gives it the same access as you have. The plugin only reads your name, the games you own and their downloads. Keep it private; you can delete it on itch.io whenever you like. Signing in with the button instead gives the plugin only that access and is removed under itch.io’s Authorized applications.</div>
						<input
							className="gpe-signin-paste"
							type="password"
							autoComplete="off"
							spellCheck={false}
							aria-label="itch.io API key"
							placeholder="Ctrl+V"
							value={keyText}
							onChange={(e) => setKeyText(e.target.value)}
							onKeyDown={(e) => e.key === 'Enter' && keyText.trim() && void useKey()}
						/>
						{problem && <div role="alert">{problem}</div>}
						<div className="gpe-signin-row">
							<Btn variant="primary" disabled={!keyText.trim()} onClick={() => void useKey()}>
								Continue
							</Btn>
							<Btn variant="ghost" onClick={() => openInBrowser({ currentTarget: null } as any, 'https://itch.io/user/settings/api-keys')}>
								Open itch.io’s key page
							</Btn>
							<Btn variant="ghost" onClick={() => setAttempt((n) => n + 1)}>
								Back
							</Btn>
						</div>
					</>
				)}
				{(phase === 'loading' || phase === 'working') && (
					<>
						<div className="gpe-signin-ring" />
						<div>{phase === 'loading' ? 'Loading…' : 'Signing you in…'}</div>
					</>
				)}
				{phase === 'done' && (
					<>
						<div className="gpe-signin-tick">✓</div>
						<div>{text ? `Signed in as ${text}` : 'Signed in'}</div>
						<Btn variant="primary" onClick={closeSignIn}>
							Done
						</Btn>
					</>
				)}
				{phase === 'error' && (
					<>
						<div>{text}</div>
						<div className="gpe-signin-dim">Nothing was changed.</div>
						<Btn variant="primary" onClick={() => setAttempt((n) => n + 1)}>
							Try again
						</Btn>
					</>
				)}
			</div>
			{(phase === 'loading' || phase === 'page' || phase === 'error') && (
				<div className="gpe-signin-foot">
					<span>Password saved in your browser, or a check failing here?</span>
					<Btn disabled={!ready} onClick={() => act.current?.browser()}>
						Use my browser
					</Btn>
					{store === 'itch' && (
						<Btn onClick={() => act.current?.key()}>Use an API key</Btn>
					)}
				</div>
			)}
		</div>
	);
}

let host: HTMLElement | null = null;
const isOpenCard = (h: unknown): boolean => !!h && h === host;
let root: Root | null = null;
let keys: ((e: KeyboardEvent) => void) | null = null;
const current: { store: StoreId | null; phase: Phase | null; host: string; view: any } = { store: null, phase: null, host: '', view: null };

export function closeSignIn() {
	const h = host;
	const r = root;
	if (!h) return;
	if (keys) h.ownerDocument.removeEventListener('keydown', keys, true);
	keys = null;
	host = null;
	root = null;
	current.store = null;
	current.view?.SetVisible(false); // at once: the view does not fade with the card
	try {
		r?.unmount();
	} catch {
		/* already gone */
	}
	h.remove();
}

/**
 * Signs a store in INSIDE the store browser (storeBrowser.tsx): the user signs in on the store's own page once and that session stays in the
 * browser's profile, so the shop is signed in as well. The same authorisation as the card below (PKCE: verifier and state stay here); the answer
 * is caught from the address (itch.io, Xbox: the helper stops the loopback redirect and passes it on; GOG: the success page; Epic: a JSON page read
 * through the helper). Resolves false when the browser cannot be used (the card takes over).
 */
let endBefore: (() => void) | undefined; // a sign-in still open in the store browser: another one takes its place
let keyWay: (() => void) | undefined; // set while itch.io's sign-in is open in the store browser: its bar offers the API key
storeBarExtras.push({
	render: () =>
		keyWay ? (
			<button type="button" className="gpe-store-key" title="Paste an API key you made on itch.io. A key gives the same access as you have, so keep it private" onClick={() => keyWay?.()}>
				Use A Key
			</button>
		) : null,
});
async function signInInBrowser(store: StoreId): Promise<boolean> {
	endBefore?.();
	const verifier = random();
	const state = random();
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
	const r = asJson<{ ok: boolean; url?: string }>(await backend.accounts_auth_url(store, b64url(new Uint8Array(digest)), state));
	if (!r.ok || !r.url) return false;
	let done = false;
	let opened = false; // while it starts there is no window yet: that is not "closed by the user"
	let off: Array<() => void> = [];
	const end = () => {
		done = true;
		off.forEach((f) => f());
		off = [];
		if (endBefore === end) endBefore = undefined;
		keyWay = undefined;
		setStoreBanner('');
	};
	endBefore = end;
	const finish = async (code: string) => {
		if (done) return;
		end();
		setStoreBanner('Finishing the sign-in…');
		browserGo(`https://${store === 'epic' ? 'store.epicgames.com/en-US/' : store === 'gog' ? 'www.gog.com/en/' : store === 'xbox' ? XBOX_HOME.slice(8) : 'itch.io/'}`); // leave the answer's address at once
		const a = asJson<{ ok: boolean; name?: string; error?: string; xbox?: boolean }>(await backend.accounts_finish(store, code, verifier).catch(() => '{}'));
		await Promise.resolve(loadAccounts()).catch(() => undefined);
		setStoreBanner('');
		note(a.ok ? 'signed in (store browser)' : 'sign-in failed (store browser)');
		toastLine(a.ok ? `Signed in to ${STORE_NAMES[store]}${a.name ? ` as ${a.name}` : ''}.` : whyNot(a));
	};
	const look = async () => {
		if (done) return;
		if (!isStoreBrowserOpen()) return opened || breaks.signin ? end() : undefined; // closed: the sign-in is over
		const u = parse(storeBrowserNav().url);
		if (!u) return;
		const at = u.origin + u.pathname;
		if (store === 'gog' && at === GOG_DONE) {
			const code = u.searchParams.get('code');
			if (code) void finish(code);
		} else if (store === 'epic' && at === EPIC_DONE && !storeBrowserNav().loading) {
			const t = await askBrowser({ t: 'text' });
			try {
				const code = JSON.parse(t?.text ?? '').authorizationCode;
				if (typeof code === 'string' && code) void finish(code);
			} catch {
				/* not the answer yet */
			}
		}
	};
	off.push(onStoreBrowser(() => void look()));
	off.push(
		onStoreRedirect((url) => {
			const u = parse(url);
			if (done || !u || !isBack(store, u)) return;
			if (u.searchParams.get('error')) {
				end();
				return toastLine(refusedLine(store));
			}
			const code = u.searchParams.get('code');
			if (code && u.searchParams.get('state') === state) void finish(code);
			else note('an answer that is not for this sign-in');
		})
	);
	const started = await openStoreBrowser(store, r.url);
	opened = true;
	note(`store browser ${started.ok ? 'open' : 'not started'}`);
	if (!started.ok) {
		end();
		return started.reason === 'closed'; // the user closed it while it started: no other window in its place
	}
	if (done) return true;
	if (store === 'itch')
		keyWay = () => {
			end();
			closeStoreBrowser();
			openCard('itch', 'key');
		};
	setStoreBanner(`Sign in to ${STORE_NAMES[store]}`);
	return true;
}
function toastLine(text: string) {
	((globalThis as any).__TOASTER_INSTANCE as { toast: (d: Record<string, unknown>) => unknown } | undefined)?.toast({ title: 'Steam Nativefier', body: createElement('span', null, text), duration: 6000, showNewIndicator: false });
}
export function openSignIn(store: StoreId, startWith?: Way) {
	if (startWith === 'here') {
		void signInInBrowser(store)
			.then((ok) => ok || openCard(store, 'page'))
			.catch(() => openCard(store, 'page'));
		return;
	}
	openCard(store, startWith);
}
function openCard(store: StoreId, startWith?: Way) {
	closeSignIn();
	const doc = getLibraryDocument();
	ensureStyles(doc);
	const h = doc.createElement('div');
	h.className = 'gpe-emu-page-host gpe-signin-host';
	openLayer(h);
	host = h;
	current.store = store;
	keys = (e) => {
		if (e.key === 'Escape' && escFor(h, e)) {
			e.stopPropagation();
			closeSignIn();
		}
	};
	doc.addEventListener('keydown', keys, true);
	root = createRoot(h);
	root.render(<SignIn store={store} startWith={startWith} />);
}

// Steam's own navigation (a top-bar click) would leave the view floating over the next page
onNavigate((_appid, info) => void ((!info.refresh || breaks.refreshclose) && closeSignIn())); // not when the open page is only drawn again (new achievements, a setting)

(globalThis as any).__gpeSignIn = {
	open: openSignIn,
	close: closeSignIn,
	state: () => ({ store: current.store, phase: current.phase, host: current.host }),
	log: () => log.slice(),
	dropCookies: dropStoreCookies,
};
