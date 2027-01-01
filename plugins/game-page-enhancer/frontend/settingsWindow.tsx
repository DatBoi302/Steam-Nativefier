import { breaks } from './diag/breaks';
import { worthTelling } from './tooltip';
import { SafetyNotice } from './safetyNotice';
import { escFor, openLayer, raiseLayer, topLayer } from './layers';
import { BrandHover } from './brandIcon';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { attachMagnet, attachSpotlight } from './magnetHover';
import { Leaves, stage, type Way } from './glide';
import { moveTime, settle } from './moves';
import { drawOverview } from './libraryCards';
import { followOverview } from './overviewArt';
import { reveal, useLast, useSlider } from './motion';
import { nc } from './nativeClasses';
import { keepPictures } from './pics';
import { ensureStyles, getLibraryDocument } from './dom';
import { setGamesFilter, setProfileFocus } from './emuPages';
import { openCast } from './exampleGame';
import { ensureLibraryShown } from './pageWatcher';
import { usePrefTick } from './prefBus';
import { ActBtn, InfoDot, NavCtx, ScopeCtl, SettingRow, Svg, UiCtx, useUi, type Ui } from './settingsKit';
import { TitleRow, openSub, subNow } from './settingsGroup';
import { searchText, type Area, type Card, type Confirm, type ScopeSel, type Tab } from './settingsModel';
import { onEmulatorData } from './emulators';
import { GROUPS, ROWS as PROFILE_ROWS } from './profileRows';
import { AREAS, AREA_ALIAS, ICONS, loadDynamic } from './settingsSchema';
import { ACT_MS, EXTRAS } from './navActs';
import { SYMBOLS } from './symbols';
import { Backdrop, Foot } from './windowArt';
import { Nothing } from './nothing';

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

/** Runs `f` once, when the settings window that is open (or about to open) closes. */
let closed: (() => void)[] = [];
export const onSettingsClosed = (f: () => void): void => void closed.push(f);

const isSettingsOpen = (): boolean => !!host;
export function closeSettingsWindow() {
	const doc = getLibraryDocument();
	if (keys) doc.removeEventListener('keydown', keys, true);
	keys = null;
	onOpenGoto = null;
	const h = host;
	const r = root;
	host = null;
	root = null;
	if (!h) return;
	const after = closed;
	closed = [];
	after.forEach((f) => f());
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
		void ensureLibraryShown().then(() => (host ? comeBack(area, target) : mountWindow(area, target)));
		return;
	}
	if (host) comeBack(area, target);
	else mountWindow(area, target);
}

function comeBack(area?: string, target?: string) {
	raiseLayer(host!);
	onOpenGoto?.(area ?? 'home', target);
}

function mountWindow(area?: string, target?: string) {
	void openCast();
	drawOverview();
	followOverview();
	const doc = getLibraryDocument();
	ensureStyles(doc);
	void loadDynamic();
	const h = doc.createElement('div');
	h.setAttribute(MARKER, '1');
	h.className = 'gpe-sw';
	openLayer(h);
	host = h;
	h.addEventListener('mousedown', (e) => {
		if (e.target === h) closeSettingsWindow();
	});
	root = createRoot(h);
	attachMagnet(h);
	attachSpotlight(h);
	keepPictures(h);
	root.render(<SettingsApp host={h} area={area} target={target} bind={(f) => (onOpenGoto = f)} />);
}

/** Opens the emulator profile (the Emulators page, Profile tab: `profile`), the games that differ from it (`diff`) or the ones that need a fix (`check`). */
export function openEmulatorProfile(tab: 'profile' | 'diff' | 'check' = 'profile') {
	if (tab === 'diff') setGamesFilter('differ');
	else if (tab === 'check') setGamesFilter('fix');
	openSettingsWindow(tab === 'profile' ? 'emu.prof' : 'emu.egames');
}

(globalThis as any).__gpeSettings = { open: openSettingsWindow, close: closeSettingsWindow, isOpen: isSettingsOpen, profile: openEmulatorProfile };

// ---- navigation context (cards and the Overview jump to rows) ---------------------------------------------------------------------------


// ---- the app --------------------------------------------------------------------------------------------------------------------------

/** "area", "area.tab" or an old area id -> the area and tab it means. */
function resolve(spec: string): { a: Area; t: Tab } {
	const [a0, t0] = (AREA_ALIAS[spec] ?? spec).split('.');
	const a = AREAS.find((x) => x.id === a0) ?? AREAS[0];
	const t = a.tabs.find((x) => x.id === t0) ?? a.tabs[0];
	return { a, t };
}

interface Hit {
	key: string;
	label: string;
	where: string;
	spec: string;
	target: string;
	profile?: boolean;
}

/** A centred column keeps its top while something in it opens or grows (the page would otherwise slide back to the middle). */
function hold(pane: HTMLElement | null) {
	if (!pane || pane.dataset.held || !pane.classList.contains('gw-solo')) return;
	const first = pane.firstElementChild as HTMLElement | null;
	if (!first) return;
	settle(); // a page on its way is measured where it will stand
	const top = first.getBoundingClientRect().top - pane.getBoundingClientRect().top;
	pane.dataset.held = '1';
	pane.style.alignContent = 'start';
	pane.style.paddingTop = top + 'px';
}

function SettingsApp({ host: layer, area: area0, target: target0, bind }: { host: HTMLElement; area?: string; target?: string; bind: (f: (a: string, x?: string) => void) => void }) {
	const tick = usePrefTick();
	const start = resolve(area0 ?? 'home');
	const [area, setArea] = useState(start.a.id);
	const [tab, setTab] = useState(start.t.id);
	const [dir, setDir] = useState<Way>({ x: 0, y: 0 });
	const [q, setQ] = useState('');
	const [flash, setFlash] = useState<string | null>(null);
	const [scopes, setScopes] = useState<Record<string, ScopeSel>>({});
	const [cf, setCf] = useState<(Confirm & { done: (ok: boolean) => void }) | null>(null);
	const [saved, setSaved] = useState(false);
	const [savedMsg, setSavedMsg] = useState('Saved');
	const [savedBad, setSavedBad] = useState(false);
	const [, bump] = useState(0);
	const body = useRef<HTMLDivElement>(null);
	const search = useRef<HTMLInputElement>(null);
	const savedT = useRef<number>(0);
	const now = useRef({ area, tab });
	now.current = { area, tab };
	const query = q.trim().toLowerCase();
	const [ask, askLeaves] = useLast(cf);

	useEffect(() => () => clearTimeout(savedT.current), []);
	useEffect(() => onEmulatorData(() => bump((n) => n + 1)), []);

	const ui: Ui = useMemo(
		() => ({
			ask: (c) => new Promise<boolean>((done) => setCf({ ...c, done })),
			saved: (msg, answer) => {
				setSavedMsg(msg ?? 'Saved');
				setSavedBad(answer === 'bad');
				setSaved(true);
				clearTimeout(savedT.current);
				savedT.current = window.setTimeout(() => setSaved(false), answer ? 4500 : 1100);
			},
			scope: (id, dflt) => scopes[id] ?? dflt ?? 'all',
			setScope: (id, s) => setScopes((o) => ({ ...o, [id]: s })),
			layer,
		}),
		[scopes, layer],
	);

	const go = useCallback((spec: string, target?: string) => {
		const { a, t: first } = resolve(spec);
		// 'stores' + 'storage' means the page Install locations, not a row of the first page
		const page = spec.includes('.') ? undefined : a.tabs.find((x) => x.id === target);
		const t = page ?? first;
		if (page) target = undefined;
		const cur = now.current;
		const ca = AREAS.find((x) => x.id === cur.area)!;
		openSub('');
		setDir(a.id === cur.area ? { x: Math.sign(a.tabs.indexOf(t) - ca.tabs.findIndex((x) => x.id === cur.tab)), y: 0 } : { x: 0, y: Math.sign(AREAS.indexOf(a) - AREAS.indexOf(ca)) });
		setQ('');
		setArea(a.id);
		setTab(t.id);
		if (!target) {
			requestAnimationFrame(() => body.current?.scrollTo({ top: 0 }));
			return;
		}
		setFlash(target); // a folded setting opens by this, before it is looked for
		// wait for the page to render, then scroll to and light up the row (or the group with that title)
		setTimeout(() => {
			const b = body.current;
			const el = b?.querySelector<HTMLElement>(`[data-r="${CSS.escape(target)}"]`) ?? [...(b?.querySelectorAll<HTMLElement>('.gw-grp') ?? [])].find((c) => c.dataset.c === target || c.querySelector('h2')?.textContent === target);
			if (!el) return;
			reveal(el as HTMLElement, 'center');
			// focus the control itself, never the info dot (it would pop its tooltip) or the hidden reset arrow
			el.querySelector<HTMLElement>('.gs-ctl .gs-sw, .gs-ctl .gs-seg button.on, .gs-ctl .gs-pk button.on, .gs-ctl .gs-sel, .gs-ctl input, .gs-ctl .gs-btn:not(.gs-rst), h2 .gs-btn')?.focus({ preventScroll: true });
			setTimeout(() => setFlash(null), 1600);
		}, 80 + moveTime());
	}, []);
	useEffect(() => {
		bind(go);
		if (target0) go(area0 ?? 'home', target0);
		// a window opened again while this one still fades out keeps its own way in
		return () => void ((host === layer || !host) && bind(() => {}));
	}, []); // eslint-disable-line react-hooks/exhaustive-deps

	// keys: Esc (menu > dialog > search > window), / for search
	useEffect(() => {
		const doc = layer.ownerDocument;
		keys = (e) => {
			if (e.key === 'Escape') {
				if (!escFor(layer, e)) return; // a menu or a window over this one closes first
				e.stopPropagation();
				if (cf) return cf.done(false), setCf(null);
				if (q) return setQ('');
				closeSettingsWindow();
				return;
			}
			const t = e.target as HTMLElement;
			if (e.key === '/' && topLayer() === layer && !/INPUT|TEXTAREA|SELECT/.test(t?.tagName ?? '')) {
				e.preventDefault();
				e.stopPropagation();
				search.current?.focus();
				search.current?.select();
			}
		};
		const mine = keys; // not `keys` at the end: a window reopened while the old one fades out would lose its keys with it
		doc.addEventListener('keydown', mine, true);
		return () => doc.removeEventListener('keydown', mine, true);
	}, [layer, cf, q]);

	// ---- search: every row of every tab, the hand-made cards by their words, and the emulator profile's own settings ----------------------
	const hits = useMemo<Hit[] | null>(() => {
		if (!query) return null;
		const out: Hit[] = [];
		for (const a of AREAS) {
			for (const t of a.tabs) {
				const where = a.tabs.length > 1 ? `${a.title}, ${t.title}` : a.title;
				for (const c of t.cards) {
					if (c.nosearch) continue;
					const cm = `${c.title} ${t.title} ${a.title}`.toLowerCase().includes(query);
					if (!c.rows) {
						if (cm || (c.keywords ?? '').toLowerCase().includes(query)) out.push({ key: `${a.id}.${t.id}.${c.id}`, label: c.title || t.title, where, spec: `${a.id}.${t.id}`, target: c.id });
						continue;
					}
					for (const r of c.rows) if (cm || searchText(r, c).includes(query)) out.push({ key: `${a.id}.${t.id}.${r.id}`, label: r.label, where: c.title ? `${where}, ${c.title.toLowerCase()}` : where, spec: `${a.id}.${t.id}`, target: r.id });
				}
			}
		}
		const gOf = new Map<string, string>();
		for (const g of GROUPS) if (!g.emu) for (const id of g.rows) gOf.set(id, g.title);
		let n = 0;
		for (const r of Object.values(PROFILE_ROWS)) {
			if (n >= 40) break;
			if (!`${r.label} ${r.tip} ${gOf.get(r.id) ?? ''}`.toLowerCase().includes(query)) continue;
			n++;
			out.push({ key: 'ep.' + r.id, label: r.label, where: gOf.has(r.id) ? `Steam emulator, Profile, ${gOf.get(r.id)!.toLowerCase()}` : 'Steam emulator, Profile', spec: 'emu.prof', target: r.id, profile: true });
		}
		return out;
	}, [query, tick]); // eslint-disable-line react-hooks/exhaustive-deps
	const total = hits?.length ?? 0;
	const open = (h: Hit) => {
		if (h.profile) setProfileFocus(h.target ?? '');
		go(h.spec, h.target);
	};

	const cur = AREAS.find((a) => a.id === area) ?? AREAS[0];
	const curTab = cur.tabs.find((t) => t.id === tab) ?? cur.tabs[0];
	const sub = subNow();
	const Sub = curTab.subs?.[sub.sub];
	// in from the right, back from the left; nothing moves until a page was opened once
	const subs = useRef({ was: '', dir: 0 });
	if (subs.current.was !== sub.sub) subs.current = { was: sub.sub, dir: sub.sub ? 1 : -1 };
	const subDir = curTab.subs ? subs.current.dir : 0;
	// the page that goes moves the same way as the one that comes
	const way = useRef<Way>({ x: 0, y: 0 });
	const searching = useRef(false);
	const searched = !!hits || searching.current;
	searching.current = !!hits;
	Object.assign(stage, { body, way });
	// the results come down out of the search box and go back up
	way.current = searched ? { x: 0, y: hits ? -1 : 1 } : subDir ? { x: subDir, y: 0, deep: subDir } : dir;
	const nav = useMemo(() => ({ go, flash, profile: (t: 'profile' | 'diff' | 'check') => (t === 'diff' ? setGamesFilter('differ') : t === 'check' ? setGamesFilter('fix') : null, go(t === 'profile' ? 'emu.prof' : 'emu.egames')) }), [go, flash]);
	// one custom card alone on its tab is a page of its own (a list): it starts at the top and fills down, it is not centred
	const split = curTab.cards.some((c) => c.col);
	const page = curTab.cards.length > 0 && curTab.cards.every((c) => !!c.custom);

	return (
		<UiCtx.Provider value={ui}>
			<NavCtx.Provider value={nav}>
				<div className={`gs gw ${query ? 'gw-searching' : ''}`} role="dialog" aria-label="Steam Nativefier settings">
					<Backdrop />
					<aside className="gw-side">
						<div className="gw-brand">
							<BrandHover place="settings" />
							<b>Steam Nativefier</b>
						</div>
						<Sidebar area={area} off={!!hits} onPick={(id) => go(id)} />
						<Foot close={closeSettingsWindow} />
					</aside>
					<section className="gw-main">
						<div className="gw-head" style={breaks.topbar && cur.tabs.length < 2 ? { height: 84 } : undefined}>
							{/* which page this is stands at the left; the tabs have this place to themselves, so every page is equally high */}
							<h1 className="gw-h1">{query ? (total ? `Results for “${q.trim()}”` : 'No matches') : cur.title}</h1>
							<Tabs area={cur} tab={curTab.id} off={!!hits} onPick={(t) => go(`${cur.id}.${t}`)} />
							<label className="gw-find">
								<svg viewBox="0 0 24 24">
									<circle cx="11" cy="11" r="6" />
									<path d="M20 20l-4.5-4.5" />
								</svg>
								<input
									ref={search}
									value={q}
									placeholder="Search all settings"
									aria-label="Search all settings"
									spellCheck={false}
									autoComplete="off"
									onChange={(e) => setQ(e.target.value)}
									onKeyDown={(e) => {
										if (e.key !== 'Enter' || !hits?.length) return;
										// Enter: go to the first hit on its own page and light it up
										e.preventDefault();
										search.current?.blur();
										open(hits[0]);
									}}
								/>
								<kbd>/</kbd>
							</label>
							<button type="button" className="gw-x gpe-x" aria-label="Close" onClick={closeSettingsWindow}>
								<svg viewBox="0 0 24 24">
									<path d={SYMBOLS.x} />
								</svg>
							</button>
						</div>
						<div className={`gw-body ${hits ? '' : curTab.aside ? 'gw-split2' : curTab.cards.some((c) => c.fill) ? 'gw-fill' : ''}`} ref={body} onPointerDownCapture={() => hold(body.current?.querySelector('.gw-pane') as HTMLElement | null)}>
							<SafetyNotice />
							{hits ? (
								<div className="gw-pane gw-solo gw-res" key="res">
									<Leaves />
									{total ? (
										<section className="gw-grp">
											<h2>
												<span>{`Results for “${q.trim()}”`}</span>
											</h2>
											<div className="gw-sf">
												{hits.map((h) => (
													<div className="gs-row" key={h.key} data-hit={h.key}>
														<div className="gs-lab">
															<b className="t">{h.label}</b>
															<p className="gs-dd">{h.where}</p>
														</div>
														<div className="gs-ctl">
															<button type="button" className="gs-btn sm" onClick={() => open(h)}>
																Show
															</button>
														</div>
													</div>
												))}
											</div>
										</section>
									) : (
										<Nothing>No setting matches “{q.trim()}”. Try a shorter word.</Nothing>
									)}
								</div>
							) : (
								<div className={`gw-pane ${curTab.aside ? 'gw-pv' : curTab.cols ? 'gw-page gw-c2' : page ? 'gw-page' : 'gw-solo'}`} key={cur.id + '.' + (curTab.aside && !breaks.pvstay ? 'pv' : curTab.morph && !breaks.tabjump ? 'morph' : curTab.id)}>
									<Leaves />
									{curTab.aside ? (
										<>
											<div className={`gw-pvl ${Sub ? 'gwo-sub' : ''}`} key={curTab.id + (Sub ? sub.sub : '')}>
												<Leaves part=".gw-pvl" />
												{Sub ? <Sub /> : curTab.cards.map((c) => <Group key={c.id} card={c} flash={flash} />)}
											</div>
											<aside className="gw-pva">
												<curTab.aside tab={curTab.id} />
											</aside>
										</>
									) : (
										<>
											{curTab.cards.filter((c) => !split || c.full).map((c) => <Group key={c.id} card={c} flash={flash} />)}
											{split &&
												[1, 2].map((n) => (
													<div className="gw-cl" key={n}>
														{curTab.cards.filter((c) => !c.full && (c.col ?? 1) === n).map((c) => <Group key={c.id} card={c} flash={flash} />)}
													</div>
												))}
										</>
									)}
								</div>
							)}
						</div>
					</section>
					<div className={`gs-saved ${saved ? 'on' : ''} ${savedBad ? 'bad' : ''}`} role="status">{savedMsg}</div>
					<div className={`gs-cf ${ask ? 'on' : ''} ${askLeaves ? 'leaving' : ''}`} role="alertdialog" aria-modal="true" aria-labelledby="gs-cft" onMouseDown={(e) => e.target === e.currentTarget && (cf?.done(false), setCf(null))}>
						{ask && (
							<div className="gs-cf-box">
								<h3 id="gs-cft">{ask.title}</h3>
								<p>{ask.text}</p>
								<div className="gs-cf-b">
									<button type="button" className="gs-btn" autoFocus={!!ask.danger} onClick={() => (cf?.done(false), setCf(null))}>
										Cancel
									</button>
									<button
										type="button"
										className={`gs-btn pri ${ask.danger ? 'dn' : ''}`}
										autoFocus={!ask.danger}
										onClick={() => {
											cf?.done(true);
											setCf(null);
										}}
									>
										{ask.ok}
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

function Sidebar({ area, off, onPick }: { area: string; off: boolean; onPick: (id: string) => void }) {
	const { box, bar } = useSlider(undefined, true);
	let last = '';
	return (
		<nav className="gw-nav" ref={box as any} role="tablist" aria-orientation="vertical" onKeyDown={(e) => navKey(e, onPick)}>
			<i className="gw-ind" ref={bar as any} />
			{AREAS.map((a) => {
				const lab = a.group && a.group !== last ? <p key={'g' + a.group}>{a.group}</p> : null;
				if (a.group) last = a.group;
				return (
					<NavItem key={a.id} lab={lab} a={a} on={!off && a.id === area} onPick={onPick} />
				);
			})}
		</nav>
	);
}

/** The icon with each of its strokes on its own, so the bell's clapper can swing and the bag's handle can lift (extra.css, .gw-ni.act svg). */
const partsOf = (icon: string): string => (ICONS[icon] ?? '').replace(/<path d="([^"]+)"\/>/g, (_, d: string) => d.split(/(?=M)/).map((p) => `<path${icon === 'art' && p.startsWith('M4 16') ? ' class="hill" pathLength="1"' : ''} d="${p}"/>`).join(''));

function NavItem({ lab, a, on, onPick }: { lab: React.ReactNode; a: Area; on: boolean; onPick: (id: string) => void }) {
	// the act goes on when another page is opened, or a pile of fallen lines would jump back into an icon
	const [act, setAct] = useState(on);
	const btn = useRef<HTMLButtonElement>(null);
	const icon = useMemo(() => <Svg d={partsOf(a.icon) + (EXTRAS[a.id] ?? '')} />, [a]); // the same element: drawn again its strokes are new ones, and the act starts over
	useEffect(() => void (on && setAct(true)), [on]);
	useEffect(() => {
		if (!act) return undefined;
		// as long as this icon's own act lasts: from then on a click plays it again, before that a click leaves it alone
		const ends = (btn.current?.querySelector('svg')?.getAnimations({ subtree: true }) ?? []).map((x) => Number(x.effect?.getComputedTiming().endTime) || 0);
		const t = setTimeout(() => setAct(false), Math.min(ACT_MS, Math.max(0, ...ends) + 40));
		return () => clearTimeout(t);
	}, [act]);
	return (
		<>
			{lab}
			{a.sep && <hr />}
			<button ref={btn} type="button" role="tab" aria-selected={on} className={`gw-ni ${on ? 'on' : ''} ${act && !breaks.iconstill ? 'act' : ''}`} data-a={a.id} onClick={() => (on && setAct(true), onPick(a.id))}>
				{icon}
				{a.title}
			</button>
		</>
	);
}

function navKey(e: React.KeyboardEvent, onPick: (id: string) => void) {
	if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
	const bs = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('.gw-ni')];
	const i = bs.indexOf(e.target as HTMLElement);
	if (i < 0) return;
	const n = bs[Math.max(0, Math.min(bs.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
	onPick(n.dataset.a!);
	n.focus();
	e.preventDefault();
}

// ---- tabs: real tabs on the page panel, the active one slides ---------------------------------------------------------------------------

function Tabs({ area, tab, off, onPick }: { area: Area; tab: string; off: boolean; onPick: (t: string) => void }) {
	const { box, bar } = useSlider(area.id);
	if (area.tabs.length < 2) return <div className="gw-tabs" />;
	const key = (e: React.KeyboardEvent) => {
		if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
		const bs = [...(box.current?.querySelectorAll<HTMLElement>('button') ?? [])];
		const i = bs.indexOf(e.target as HTMLElement);
		if (i < 0) return;
		const to = e.key === 'Home' ? 0 : e.key === 'End' ? bs.length - 1 : i + (e.key === 'ArrowRight' ? 1 : -1);
		const n = bs[Math.max(0, Math.min(bs.length - 1, to))];
		onPick(n.dataset.tab!);
		n.focus();
		e.preventDefault();
	};
	return (
		<div className={`gw-tabs ${breaks.tabwide ? 'loose' : ''}`} ref={box} role="tablist" onKeyDown={key} key={area.id}>
			{area.tabs.map((t) => {
				const on = !off && t.id === tab;
				const n = t.n?.();
				return (
					<button key={t.id} type="button" role="tab" aria-selected={on} tabIndex={on || (off && t.id === tab) ? 0 : -1} className={on ? 'on' : ''} data-tab={t.id} onClick={() => onPick(t.id)}>
						{t.title}
						{n != null && <small>{n}</small>}
					</button>
				);
			})}
			<i className="gw-bar" ref={bar as any} />
		</div>
	);
}

// ---- a group (a titled card of rows) --------------------------------------------------------------------------------------------------------

function Group({ card, flash }: { card: Card; flash: string | null }) {
	const ui = useUi();
	const Custom = card.custom;
	return (
		<section className={`gw-grp ${Custom ? 'gw-cg' : ''} ${card.lines && !card.headless ? 'gw-lines' : ''} ${card.full ? 'gw-full' : ''}`} data-c={card.id}>
			{!card.headless && (
				<h2>
					<span>{card.title}</span>
					<InfoDot tip={card.tip} />
					{card.titleRow ? (
						<TitleRow r={card.titleRow} />
					) : card.lines && card.scope ? (
						<span className="gw-tl">
							<i className="gs-sp" />
							<ScopeCtl view value={ui.scope(card.id, card.scopeDef ?? 'all')} onChange={(s) => ui.setScope(card.id, s)} two={card.scope === 2} />
						</span>
					) : (
						<i className="gs-sp" />
					)}
					{card.acts?.map((a) => (
						<ActBtn key={a.label} a={a} cls={`sm ${a.primary ? 'pri' : 'gh'}`} />
					))}
				</h2>
			)}
			<div className="gw-sf">
				{Custom ? (
					<Custom card={card} />
				) : (
					<>
						{card.scope && (
							<div className="gs-row">
								<div className="gs-lab">
									<b className="t">For</b>
								</div>
								<div className="gs-ctl">
									<ScopeCtl view value={ui.scope(card.id, card.scopeDef ?? 'all')} onChange={(s) => ui.setScope(card.id, s)} two={card.scope === 2} />
								</div>
							</div>
						)}
						{card.rows?.map((r) => (
							<SettingRow key={r.id} r={r} card={card} flash={flash === r.id} />
						))}
					</>
				)}
			</div>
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
			if (t && layer.contains(t) && worthTelling(t, t.dataset.tip ?? '')) show(t);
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
		<div ref={el} className={`${nc('tip', 'TextToolTip')} gs-tip ${on && text ? 'on' : ''}`} role="tooltip" style={{ width: 'max-content', whiteSpace: text.length <= 36 ? 'nowrap' : undefined }}>
			{text}
		</div>
	);
}
