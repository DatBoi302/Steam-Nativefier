import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { escFor, openLayer } from './layers';
import { BrandLogo } from './brandIcon';
import { createRoot, type Root } from 'react-dom/client';
import { EmulatorEditor } from './emulatorEditor';
import { getRow, onEmulatorData, type Family } from './emulators';
import { getLibraryDocument, ensureStyles } from './dom';
import { attachMagnet, attachSpotlight } from './magnetHover';
import { onNavigate } from './pageWatcher';
import { InfoDot, UiCtx, type Ui } from './settingsKit';
import { Tip } from './settingsWindow';
import { SYMBOLS } from './symbols';

/**
 * The dedicated window for every setting of one game's emulator: categories on the left, the settings of the chosen one on the right, one
 * Save for the whole window. It wears the settings window's frame (the same host, stylesheet, markup and controls as the emulator profile
 * window), so a restyle of those carries over by itself. Esc, the X or a click outside closes it; so does leaving the page.
 */

const MARKER = 'data-gpe-emu-page';
let host: HTMLElement | null = null;
let root: Root | null = null;
let keys: ((e: KeyboardEvent) => void) | null = null;
let watching = false;

export function closeEmulatorEditor() {
	if (keys) getLibraryDocument().removeEventListener('keydown', keys, true);
	keys = null;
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

export function openEmulatorEditor(appid: number, dir: string, family: Family) {
	const doc = getLibraryDocument();
	ensureStyles(doc);
	if (host) closeEmulatorEditor();
	if (!watching) {
		watching = true;
		onNavigate((_appid, info) => void (!info.refresh && closeEmulatorEditor())); // not when the open page is only drawn again
	}
	const h = doc.createElement('div');
	h.setAttribute(MARKER, String(appid));
	h.className = 'gpe-sw';
	openLayer(h);
	host = h;
	h.addEventListener('mousedown', (e) => {
		if (e.target === h) closeEmulatorEditor();
	});
	keys = (e) => {
		if (e.key !== 'Escape' || !escFor(h, e)) return;
		e.stopPropagation();
		e.preventDefault();
		closeEmulatorEditor();
	};
	doc.addEventListener('keydown', keys, true);
	root = createRoot(h);
	attachMagnet(h);
	attachSpotlight(h);
	root.render(<Window host={h} appid={appid} dir={dir} family={family} />);
}

function Window({ host: layer, appid, dir, family }: { host: HTMLElement; appid: number; dir: string; family: Family }) {
	const [, bump] = useState(0);
	useEffect(() => onEmulatorData(() => bump((n) => n + 1)), []);
	// the settings controls ask this context where their dropdowns go; nothing here needs a confirm box or per-kind scopes
	const ui: Ui = useMemo(() => ({ ask: async () => true, saved: () => {}, scope: (_id, d) => d ?? 'all', setScope: () => {}, layer }), [layer]);
	const found = getRow(appid)?.installs.some((i) => i.dir === dir && i.family === family);
	useEffect(() => {
		if (!found) closeEmulatorEditor();
	}, [found]);
	return (
		<UiCtx.Provider value={ui}>
			<EmulatorEditor appid={appid} dir={dir} family={family} layout="window" onClose={closeEmulatorEditor} />
			<Tip layer={layer} />
		</UiCtx.Provider>
	);
}

export function WinInfo({ tip }: { tip?: string }) {
	return <InfoDot tip={tip} />;
}

/** The frame: the emulator profile window's markup (top bar, side list with the sliding accent bar, one card of rows, footer). */
export function EditorWindow(p: {
	title: string;
	sub: string;
	subTip: string;
	query: string;
	onQuery: (q: string) => void;
	groups: Array<{ id: string; set: number; total: number }>;
	active: string;
	onGroup: (id: string) => void;
	onClose: () => void;
	foot: ReactNode;
	children: ReactNode;
}) {
	const nav = useRef<HTMLElement>(null);
	const ind = useRef<HTMLElement>(null);
	const mid = useRef<HTMLDivElement>(null);
	const q = p.query.trim();
	useLayoutEffect(() => {
		const on = nav.current?.querySelector<HTMLElement>('.ep-ni.on');
		const i = ind.current;
		if (!i) return;
		i.style.opacity = on ? '1' : '0';
		if (!on) return;
		i.style.height = on.offsetHeight + 'px';
		i.style.transform = `translateY(${on.offsetTop}px)`;
	});
	useEffect(() => void mid.current?.scrollTo({ top: 0 }), [p.active, q]);
	return (
		<div className="ep-host on" onMouseDown={(e) => e.target === e.currentTarget && p.onClose()}>
			<div className="ep" role="dialog" aria-label="Steam emulator settings">
				<div className="ep-top">
					<div className="ep-top-l">
						<BrandLogo />
						<div style={{ minWidth: 0 }}>
							<h1 style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.title}</h1>
							<div className="gs-mut" style={{ fontSize: 12 }} data-tip={p.subTip}>
								{p.sub}
							</div>
						</div>
					</div>
					<span />
					<div className="ep-top-r">
						<label className="gs-search">
							<svg viewBox="0 0 24 24">
								<path d={SYMBOLS.search} />
							</svg>
							<input value={p.query} onChange={(e) => p.onQuery(e.target.value)} placeholder="Search settings" spellCheck={false} autoComplete="off" />
						</label>
						<button type="button" className="gs-x gpe-x" aria-label="Close" onClick={p.onClose}>
							<svg viewBox="0 0 24 24">
								<path d={SYMBOLS.x} />
							</svg>
						</button>
					</div>
				</div>
				<div className="ep-main" style={{ gridTemplateColumns: '236px minmax(0, 1fr)' }}>
					<nav className="ep-nav" ref={nav as any}>
						<i className="ep-ind" ref={ind as any} />
						{p.groups.map((g) => (
							<button key={g.id} type="button" className={`ep-ni ${!q && g.id === p.active ? 'on' : ''}`} onClick={() => p.onGroup(g.id)}>
								<span>{g.id}</span>
								<em className={g.set ? 'set' : ''} title={g.set ? `${g.set} of ${g.total} settings are written in the file` : `${g.total} settings`}>
									{g.set || g.total}
								</em>
							</button>
						))}
					</nav>
					<div className="ep-mid" ref={mid}>
						<div className="ep-mid-h">
							<h2>{q ? 'Search' : p.active}</h2>
						</div>
						{p.children}
					</div>
				</div>
				<div className="ep-foot">{p.foot}</div>
			</div>
		</div>
	);
}
