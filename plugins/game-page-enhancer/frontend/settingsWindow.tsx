import { SafetyNotice } from './safetyNotice';
import { BrandLogo } from './brandIcon';
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { attachMagnet, attachSpotlight } from './magnetHover';
import { ensureStyles, getLibraryDocument } from './dom';
import { EmulatorProfileWindow } from './emulatorProfileWindow';
import { ensureLibraryShown } from './pageWatcher';
import { usePrefTick } from './prefBus';
import { PLUGIN_VERSION } from './prefs';
import { CHEV, ActBtn, InfoDot, NavCtx, ScopeCtl, Sw, SettingRow, Svg, UiCtx, useNav, type Ui } from './settingsKit';
import { masterChanged, rowChanged, searchText, type Area, type Card, type Confirm, type Row, type ScopeSel } from './settingsModel';
import { AREAS, ICONS, loadDynamic } from './settingsSchema';

/**
 * The plugin's own settings window (replaces the Millennium settings page, which is now a stub with an "Open settings" button).
 * An overlay in Steam's library window, like the Setup window: Esc or a click outside closes it, `/` searches. Built from the approved mock-up
 * (Docs/mockups/settings-v1/v3.html); the markup and the generated stylesheet (settingsWindowCss.ts) are the mock-up's own.
 * The whole thing is derived from the schema (settingsSchema.tsx): ONE navigation level (the sidebar), a page is a stack of cards,
 * a card is a list of rows, and a row reads and writes its real pref directly.
 */

const MARKER = 'data-gpe-settings';
let host: HTMLElement | null = null;
let root: Root | null = null;
let keys: ((e: KeyboardEvent) => void) | null = null;
let onOpenGoto: ((a: string, x?: string) => void) | null = null;
let onOpenProfile: ((t: 'profile' | 'diff' | 'check') => void) | null = null;
let pendingProfile: 'profile' | 'diff' | 'check' | null = null;

export function closeSettingsWindow() {
	const doc = getLibraryDocument();
	if (keys) doc.removeEventListener('keydown', keys, true);
	keys = null;
	onOpenGoto = null;
	onOpenProfile = null;
	const h = host;
	const r = root;
	host = null;
	root = null;
	if (!h) return;
	h.classList.add('leaving');
	setTimeout(() => {
		try {
			r?.unmount();
		} catch {
			/* already gone */
		}
		h.remove();
	}, 220);
}

/** Opens the window, optionally on a page and straight to a row or a card (by its id / title). */
export function openSettingsWindow(area?: string, target?: string) {
	// opened from the store (Steam menu): the store page is drawn over the library, so show the library first; also for a window
	// that is already open behind it (Settings > Free Games opens the store with the window still up)
	const path = String((globalThis as any).MainWindowBrowserManager?.m_lastLocation?.pathname ?? '');
	if (path && !path.startsWith('/library')) {
		void ensureLibraryShown().then(() => (host ? onOpenGoto?.(area ?? 'home', target) : mountWindow(area, target)));
		return;
	}
	if (host) onOpenGoto?.(area ?? 'home', target);
	else mountWindow(area, target);
}

function mountWindow(area?: string, target?: string) {
	const doc = getLibraryDocument();
	ensureStyles(doc);
	void loadDynamic();
	const h = doc.createElement('div');
	h.setAttribute(MARKER, '1');
	h.className = 'gpe-sw';
	doc.body.appendChild(h);
	host = h;
	h.addEventListener('mousedown', (e) => {
		if (e.target === h) closeSettingsWindow();
	});
	root = createRoot(h);
	attachMagnet(h);
	attachSpotlight(h);
	root.render(<SettingsApp host={h} area={area} target={target} bind={(f) => (onOpenGoto = f)} />);
}

/** Opens the emulator profile window (over the settings window, on its Emulators page): used by the Emulator widget on game pages. */
export function openEmulatorProfile(tab: 'profile' | 'diff' | 'check' = 'profile') {
	if (host && onOpenProfile) {
		onOpenGoto?.('emu');
		onOpenProfile(tab);
		return;
	}
	pendingProfile = tab;
	openSettingsWindow('emu');
}

(globalThis as any).__gpeSettings = { open: openSettingsWindow, close: closeSettingsWindow, profile: openEmulatorProfile };

// ---- navigation context (cards and the Overview jump to rows) ---------------------------------------------------------------------------


// ---- the app --------------------------------------------------------------------------------------------------------------------------

function SettingsApp({ host: layer, area: area0, target: target0, bind }: { host: HTMLElement; area?: string; target?: string; bind: (f: (a: string, x?: string) => void) => void }) {
	const tick = usePrefTick();
	const [area, setArea] = useState(area0 && AREAS.some((a) => a.id === area0) ? area0 : 'home');
	const [q, setQ] = useState('');
	const [flash, setFlash] = useState<string | null>(null);
	const [scopes, setScopes] = useState<Record<string, ScopeSel>>({});
	const [cf, setCf] = useState<(Confirm & { done: (ok: boolean) => void }) | null>(null);
	const [ep, setEp] = useState<'profile' | 'diff' | 'check' | null>(() => {
		const t = pendingProfile;
		pendingProfile = null;
		return t;
	});
	const [saved, setSaved] = useState(false);
	const [savedMsg, setSavedMsg] = useState('Saved');
	const body = useRef<HTMLDivElement>(null);
	const search = useRef<HTMLInputElement>(null);
	const savedT = useRef<number>(0);
	const query = q.trim().toLowerCase();

	const ui: Ui = useMemo(
		() => ({
			ask: (c) => new Promise<boolean>((done) => setCf({ ...c, done })),
			saved: (msg) => {
				setSavedMsg(msg ?? 'Saved');
				setSaved(true);
				clearTimeout(savedT.current);
				savedT.current = window.setTimeout(() => setSaved(false), 1100);
			},
			scope: (id, dflt) => scopes[id] ?? dflt ?? 'all',
			setScope: (id, s) => setScopes((o) => ({ ...o, [id]: s })),
			layer,
		}),
		[scopes, layer],
	);

	const go = useCallback((a: string, target?: string) => {
		setQ('');
		setArea(a);
		if (!target) {
			requestAnimationFrame(() => body.current?.scrollTo({ top: 0 }));
			return;
		}
		// wait for the page to render, then scroll to and light up the row (or the card with that title)
		setTimeout(() => {
			const b = body.current;
			const el = b?.querySelector<HTMLElement>(`[data-r="${CSS.escape(target)}"]`) ?? [...(b?.querySelectorAll<HTMLElement>('.gs-card') ?? [])].find((c) => c.querySelector('h2')?.textContent === target);
			if (!el) return;
			el.scrollIntoView({ block: 'center' });
			setFlash(target);
			// focus the control itself, never the info dot (it would pop its tooltip) or the hidden reset arrow
			el.querySelector<HTMLElement>('.gs-ctl .gs-sw, .gs-ctl .gs-seg button.on, .gs-ctl .gs-sel, .gs-ctl input, .gs-ctl .gs-btn:not(.gs-rst), .gs-card-h .gs-btn')?.focus({ preventScroll: true });
			setTimeout(() => setFlash(null), 1600);
		}, 60);
	}, []);
	useEffect(() => {
		bind(go);
		onOpenProfile = setEp;
		if (target0) go(area0 ?? 'home', target0);
		return () => bind(() => {});
	}, []); // eslint-disable-line react-hooks/exhaustive-deps

	// keys: Esc (menu > dialog > search > window), / for search
	useEffect(() => {
		const doc = layer.ownerDocument;
		keys = (e) => {
			if (e.key === 'Escape') {
				if (doc.querySelector('.gs-menu') || doc.querySelector('.ep-host') || doc.querySelector('.gpe-signin-host')) return; // the menu, the profile and the sign-in window close themselves
				e.stopPropagation();
				if (cf) return cf.done(false), setCf(null);
				if (q) return setQ('');
				closeSettingsWindow();
				return;
			}
			const t = e.target as HTMLElement;
			if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(t?.tagName ?? '')) {
				e.preventDefault();
				e.stopPropagation();
				search.current?.focus();
				search.current?.select();
			}
		};
		doc.addEventListener('keydown', keys, true);
		return () => doc.removeEventListener('keydown', keys!, true);
	}, [layer, cf, q]);

	// ---- search ---------------------------------------------------------------------------------------------------------------------
	const hits = useMemo(() => {
		if (!query) return null;
		const out: Array<{ a: Area; cards: Array<{ c: Card; rows: Row[] | null }> }> = [];
		for (const a of AREAS) {
			if (a.id === 'home') continue; // the Overview only repeats other pages
			const cards: Array<{ c: Card; rows: Row[] | null }> = [];
			for (const c of a.cards) {
				const cm = `${c.title} ${a.title}`.toLowerCase().includes(query);
				if (!c.rows) {
					if (cm || (c.keywords ?? '').toLowerCase().includes(query)) cards.push({ c, rows: null });
					continue;
				}
				const rows = cm ? c.rows : c.rows.filter((r) => searchText(r, c).includes(query));
				if (rows.length) cards.push({ c, rows });
			}
			if (cards.length) out.push({ a, cards });
		}
		return out;
	}, [query, tick]); // eslint-disable-line react-hooks/exhaustive-deps
	const total = hits?.reduce((n, h) => n + h.cards.length, 0) ?? 0;

	// ---- per-area counts for the sidebar --------------------------------------------------------------------------------------------
	const changedBy = useMemo(() => {
		const m: Record<string, number> = {};
		for (const a of AREAS) m[a.id] = a.cards.reduce((n, c) => n + (c.rows?.filter(rowChanged).length ?? 0) + (masterChanged(c) ? 1 : 0), 0);
		return m;
	}, [tick]); // eslint-disable-line react-hooks/exhaustive-deps

	const cur = AREAS.find((a) => a.id === area) ?? AREAS[0];
	const nav = useMemo(() => ({ go, flash, profile: (t: 'profile' | 'diff' | 'check') => setEp(t) }), [go, flash]);

	return (
		<UiCtx.Provider value={ui}>
			<NavCtx.Provider value={nav}>
				<div className={`gs ${query ? 'gs-searching' : ''} ${query && !total ? 'gs-empty' : ''}`} role="dialog" aria-label="Steam Nativefier settings">
					<aside className="gs-side">
						<div className="gs-brand">
							<BrandLogo />
							<div>
								<b>Steam Nativefier</b>
								<small>Settings</small>
							</div>
						</div>
						<Sidebar area={area} onPick={(id) => go(id)} counts={changedBy} hits={hits} />
						<div className="gs-side-foot">
							<span>v{PLUGIN_VERSION}</span>
							<span>
															</span>
						</div>
					</aside>
					<section className="gs-main">
						<div className="gs-head">
							<div>
								<span className="gs-crumb">{query ? 'Search' : cur.group ?? ''}</span>
								<h1>{query ? (total ? `Results for “${q.trim()}”` : 'No matches') : cur.title}</h1>
							</div>
							<div className="gs-head-sp" />
							<label className="gs-search">
								<svg viewBox="0 0 24 24">
									<circle cx="11" cy="11" r="7" />
									<path d="M20 20l-3.5-3.5" />
								</svg>
								<input
									ref={search}
									value={q}
									placeholder="Search all settings"
									spellCheck={false}
									autoComplete="off"
									onChange={(e) => setQ(e.target.value)}
									onKeyDown={(e) => {
										if (e.key !== 'Enter' || !hits?.length) return;
										// Enter: go to the first hit on its own page and light it up
										e.preventDefault();
										const h = hits[0];
										const first = h.cards[0];
										search.current?.blur();
										go(h.a.id, first.rows?.[0]?.id ?? first.c.title);
									}}
								/>
								{query && hits?.length ? <span className="gs-qhint">Enter ↵</span> : null}
								<kbd>/</kbd>
							</label>
							<button type="button" className="gs-x gpe-x" aria-label="Close" onClick={closeSettingsWindow}>
								<svg viewBox="0 0 24 24">
									<path d="M6 6l12 12M18 6L6 18" />
								</svg>
							</button>
						</div>
						<div className="gs-body" ref={body}>
							<SafetyNotice />
							{hits ? (
								<>
									{hits.map(({ a, cards }) => (
										<div className="gs-pane" key={a.id}>
											<h3 className="gs-res-h">{a.title}</h3>
											{cards.map(({ c, rows }) => (
												<CardView key={c.id} card={c} rows={rows ?? undefined} />
											))}
										</div>
									))}
									{!total && <div className="gs-none">Nothing matches that.</div>}
								</>
							) : (
								<div className="gs-pane" key={cur.id}>
									{cur.cards.map((c) => (
										<CardView key={c.id} card={c} />
									))}
								</div>
							)}
						</div>
					</section>
					{ep && <EmulatorProfileWindow tab={ep} onClose={() => setEp(null)} />}
					<div className={`gs-saved ${saved ? 'on' : ''}`} role="status">{savedMsg}</div>
					<div className={`gs-cf ${cf ? 'on' : ''}`} role="alertdialog" aria-modal="true" aria-labelledby="gs-cft" onMouseDown={(e) => e.target === e.currentTarget && (cf?.done(false), setCf(null))}>
						{cf && (
							<div className="gs-cf-box">
								<h3 id="gs-cft">{cf.title}</h3>
								<p>{cf.text}</p>
								<div className="gs-cf-b">
									<button type="button" className="gs-btn" onClick={() => (cf.done(false), setCf(null))}>
										Cancel
									</button>
									<button
										type="button"
										className={`gs-btn pri ${cf.danger ? 'dn' : ''}`}
										autoFocus
										onClick={() => {
											cf.done(true);
											setCf(null);
										}}
									>
										{cf.ok}
									</button>
								</div>
							</div>
						)}
					</div>
				</div>
				<Tip layer={layer} />
			</NavCtx.Provider>
		</UiCtx.Provider>
	);
}

// ---- sidebar --------------------------------------------------------------------------------------------------------------------------

function Sidebar({ area, onPick, counts, hits }: { area: string; onPick: (id: string) => void; counts: Record<string, number>; hits: Array<{ a: Area; cards: unknown[] }> | null }) {
	const nav = useRef<HTMLElement>(null);
	const ind = useRef<HTMLElement>(null);
	useLayoutEffect(() => {
		const on = nav.current?.querySelector<HTMLElement>('.gs-nav-i.on');
		const i = ind.current;
		if (!on || !i) return;
		i.style.height = on.offsetHeight + 'px';
		i.style.transform = `translateY(${on.offsetTop}px)`;
	});
	let last = '';
	return (
		<nav className="gs-nav" ref={nav as any} role="tablist" aria-orientation="vertical" onKeyDown={(e) => navKey(e, onPick)}>
			<i className="gs-nav-ind" ref={ind as any} />
			{AREAS.map((a, i) => {
				const lab = a.group && a.group !== last ? <div key={'g' + a.group} className="gs-nav-g">{a.group}</div> : null;
				last = a.group ?? '';
				const hit = hits?.find((h) => h.a.id === a.id)?.cards.length ?? 0;
				const n = counts[a.id] ?? 0;
				return (
					<NavItem key={a.id} lab={lab} a={a} on={!hits && a.id === area} first={i === 0} hit={hit} n={n} onPick={onPick} />
				);
			})}
		</nav>
	);
}

function NavItem({ lab, a, on, hit, n, onPick }: { lab: ReactNode; a: Area; on: boolean; first: boolean; hit: number; n: number; onPick: (id: string) => void }) {
	return (
		<>
			{lab}
			<button type="button" role="tab" aria-selected={on} className={`gs-nav-i ${on ? 'on' : ''} ${hit ? 'hit' : ''}`} data-a={a.id} title={n ? `${n} changed from default` : undefined} style={!a.group ? { marginTop: 0 } : undefined} onClick={() => onPick(a.id)}>
				<Svg d={ICONS[a.icon] ?? ''} />
				<span>{a.title}</span>
				<em>{hit || ''}</em>
				<i className="gs-nav-c">{n || ''}</i>
			</button>
		</>
	);
}

function navKey(e: React.KeyboardEvent, onPick: (id: string) => void) {
	if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
	const bs = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('.gs-nav-i')];
	const i = bs.indexOf(e.target as HTMLElement);
	if (i < 0) return;
	const n = bs[Math.max(0, Math.min(bs.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
	onPick(n.dataset.a!);
	n.focus();
	e.preventDefault();
}

/** The one-line explanation under each section title (the left gutter). */
const CARD_NOTES: Record<string, string> = {
	hdr: 'The picture and logo at the top of a game page.',
	widgets: 'The page buttons and the boxes under them.',
	pbitems: 'What the play bar shows, and in what order.',
	ptime: 'Hours for non-Steam games.',
	lkbox: 'Where the box of store and wiki links shows.',
	click: 'Open links inside Steam or in your browser.',
	mylinks: 'The buttons in the links box.',
	news: 'The news feed on non-Steam pages.',
	ach: 'The achievements box on game pages.',
	notify: 'What pops up when you unlock something.',
	sounds: 'What an unlock sounds like, by rarity.',
	profile: 'The player details your emulators use.',
	emugames: 'Games whose emulator files were found.',
	emuauto: 'What happens without you asking.',
	emuupd: 'New emulator builds.',
	statskey: 'Needed to fetch stat lists.',
	match: 'Which Steam game each non-Steam game is.',
	liblist: 'How non-Steam games look in the library.',
	artwork: 'Covers, heroes and logos.',
	stylizer: 'The VHS cover add-on.',
	menus: 'Extra entries in Steam menus.',
	launch: 'Options added when a game starts.',
	free: 'Alerts for free games.',
	freelist: 'Offers you can claim today.',
	browser: 'Inside Steam’s own web pages.',
	adv: 'Rarely needed.',
	setbk: 'Your settings and matches.',
	artbk: 'Your custom pictures.',
	emubk: 'Copies of games’ emulator files.',
	about: 'This plugin and this window.',
	attn: 'Things waiting on you.',
	health: 'Your library at a glance.',
	changed: 'What differs from a fresh install.',
	homebk: 'When you last backed up.',
};

// ---- a card ---------------------------------------------------------------------------------------------------------------------------

function CardView({ card, rows }: { card: Card; rows?: Row[] }) {
	const ui = useContext(UiCtx);
	const nav = useNav();
	const [shut, setShut] = useState(!!card.shut);
	const list = rows ?? card.rows;
	const Custom = card.custom;
	const head = !card.headless;
	return (
		<section className={`gs-card ${card.fold ? 'gs-fold' : ''} ${card.fold && shut ? 'shut' : ''}`} data-c={card.id}>
			{head && (
				<div className="gs-card-h" {...(card.fold ? { role: 'button', tabIndex: 0, onClick: () => setShut((s) => !s), onKeyDown: (e: React.KeyboardEvent) => e.key === 'Enter' && setShut((s) => !s) } : {})}>
					{card.fold && CHEV}
					<h2>{card.title}</h2>
					{CARD_NOTES[card.id] && <p className="gs-card-d">{CARD_NOTES[card.id]}</p>}
					<span className="gs-sp" />
					{card.scope && <ScopeCtl value={ui.scope(card.id, card.scopeDef ?? 'all')} onChange={(s) => ui.setScope(card.id, s)} two={card.scope === 2} />}
					{card.acts?.map((a) => (
						<ActBtn key={a.label} a={a} cls={`sm ${a.primary ? 'pri' : ''}`} />
					))}
					{card.master && (
						<span onClick={(e) => e.stopPropagation()}>
							<InfoDot tip={card.master.tip} />
							<Sw on={!!card.master.bind.get('steam')} onChange={(v) => (card.master!.bind.set(v, 'steam'), ui.saved())} label={card.title} />
						</span>
					)}
				</div>
			)}
			{Custom ? (
				<div className="gs-card-b">
					<Custom card={card} />
				</div>
			) : (
				<div className="gs-card-b">{list?.map((r) => <SettingRow key={r.id} r={r} card={card} flash={nav.flash === r.id} />)}</div>
			)}
		</section>
	);
}

// ---- tooltip (document-level pointerover so it can never stick) -------------------------------------------------------------------------

export function Tip({ layer }: { layer: HTMLElement }) {
	const el = useRef<HTMLDivElement>(null);
	const [text, setText] = useState('');
	const [on, setOn] = useState(false);
	useEffect(() => {
		const show = (t: HTMLElement) => {
			setText(t.dataset.tip ?? '');
			setOn(true);
			requestAnimationFrame(() => {
				const tip = el.current;
				if (!tip) return;
				const r = t.getBoundingClientRect();
				const w = tip.ownerDocument.defaultView!;
				tip.style.left = '0px';
				tip.style.top = '0px';
				const x = Math.min(Math.max(10, r.left + r.width / 2 - tip.offsetWidth / 2), w.innerWidth - tip.offsetWidth - 10);
				let y = r.top - tip.offsetHeight - 10;
				if (y < 10) y = r.bottom + 10;
				tip.style.left = x + 'px';
				tip.style.top = y + 'px';
			});
		};
		const hide = () => setOn(false);
		const over = (e: Event) => {
			const t = (e.target as HTMLElement)?.closest?.('[data-tip]') as HTMLElement | null;
			if (t && layer.contains(t)) show(t);
			else hide();
		};
		const focus = (e: Event) => {
			const t = (e.target as HTMLElement)?.closest?.('[data-tip]') as HTMLElement | null;
			if (t) show(t);
		};
		layer.addEventListener('pointerover', over);
		layer.addEventListener('focusin', focus);
		layer.addEventListener('focusout', hide);
		layer.addEventListener('pointerdown', hide, true);
		layer.addEventListener('scroll', hide, true);
		return () => {
			layer.removeEventListener('pointerover', over);
			layer.removeEventListener('focusin', focus);
			layer.removeEventListener('focusout', hide);
			layer.removeEventListener('pointerdown', hide, true);
			layer.removeEventListener('scroll', hide, true);
		};
	}, [layer]);
	return (
		<div ref={el} className={`gs-tip ${on && text ? 'on' : ''}`} role="tooltip" style={{ width: 'max-content', whiteSpace: text.length <= 36 ? 'nowrap' : undefined }}>
			{text}
		</div>
	);
}
