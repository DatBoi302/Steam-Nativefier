import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { openFolder } from '../backupFolder';
import { ensureStyles, getLibraryDocument } from '../dom';
import { escFor, openLayer, raiseLayer } from '../layers';
import { ensureLibraryShown } from '../pageWatcher';
import { Btn } from '../ui';
import { PaperBelt } from '../belt';
import { control, runDiagnostics, type Progress, type RunResult } from './runner';
import { THROWAWAY, janitor } from './sandbox';
import type { Out } from './types';

/**
 * "Run Diagnostics": one window, one click. Ready -> Running (progress, Cancel) -> Cleaning up -> Done. Closing the window while it runs cancels:
 * the run itself goes on until it has put everything back, so a closed window never leaves anything behind.
 */
const MARKER = 'data-gpe-diag';
let host: HTMLElement | null = null;
let root: Root | null = null;
let keys: ((e: KeyboardEvent) => void) | null = null;
let current: Promise<RunResult> | null = null;

export function closeDiagWindow(): void {
	if (current) control.cancel = true; // a run in progress: stop after the current check, clean up, and carry on in the background
	const doc = getLibraryDocument();
	if (keys) doc.removeEventListener('keydown', keys, true);
	keys = null;
	const h = host;
	const r = root;
	host = null;
	root = null;
	h?.classList.add('leaving');
	setTimeout(() => {
		try {
			r?.unmount();
		} catch {
			/* gone */
		}
		h?.remove();
	}, 200);
}

export async function openDiagWindow(): Promise<void> {
	if (host) return raiseLayer(host);
	const path = String((globalThis as any).MainWindowBrowserManager?.m_lastLocation?.pathname ?? '');
	if (path && !path.startsWith('/library')) await ensureLibraryShown();
	if (host) return;
	const doc = getLibraryDocument();
	ensureStyles(doc);
	const h = doc.createElement('div');
	h.setAttribute(MARKER, '1');
	h.className = 'gpe-emu-page-host gpe-setup-host';
	openLayer(h, { stay: true });
	host = h;
	keys = (e) => {
		if (e.key === 'Escape' && escFor(h, e)) {
			e.stopPropagation();
			closeDiagWindow();
		}
	};
	doc.addEventListener('keydown', keys, true);
	root = createRoot(h);
	root.render(<DiagWindow />);
}
(globalThis as any).__gpeDiagWindow = { open: openDiagWindow, close: closeDiagWindow };

const GROUPS: Record<string, string> = { environment: 'this PC', selectors: "Steam's page structure", settings: 'saved settings', performance: 'speed', helpers: 'helper programs', artwork: 'artwork', pages: 'game pages', dialogs: 'folder windows', errors: 'errors' };
const GLYPH: Record<string, string> = { P: '✓', I: 'i', W: '!', F: '✕', S: '–' };
const WHAT_IS_INSIDE: Array<[string, string]> = [
	['summary.md', 'what an agent reads first: the verdict and every failure or warning'],
	['report.json', 'every check with its status, timing and small facts'],
	['manifest.json', 'the file list and which parts were scrubbed (counts only)'],
	['log/run.log', 'one line per check'],
	['log/timeline.log', 'what was done and what went wrong before the run: kinds of pages opened, buttons of this plugin pressed, errors'],
	['log/plugin.log', 'what the plugin wrote down in this session'],
	['log/history.log', 'warnings and errors of the sessions before'],
	['log/millennium.log', 'Millennium\'s crash notes and the few settings that matter (it keeps no log file of its own)'],
	['log/other-plugins.log', 'the error lines of your other plugins\' logs (last 20 each)'],
	['data/calls.json', 'how often the plugin\'s helper calls ran, failed and how long they took'],
	['data/settings.json', 'which features are on or off and their modes (no paths, names or keys)'],
	['data/*.json', 'the plugin data folder’s file sizes; page structure without text where a part was missing'],
];
const LEFT_OUT = 'Left out: your Windows name, Steam ID, account names, e-mail, tokens and keys, game names and any text from game pages. Nothing is uploaded.';

const sz = (b: number): string => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');

function DiagWindow() {
	const [phase, setPhase] = useState<'ready' | 'running' | 'cleaning' | 'done'>('ready');
	const [prog, setProg] = useState<Progress | null>(null);
	const [res, setRes] = useState<RunResult | null>(null);
	const [inside, setInside] = useState(false);
	const [note, setNote] = useState('');
	const alive = useRef(true);
	useEffect(
		() => () => {
			alive.current = false;
		},
		[],
	);

	const start = (): void => {
		setPhase('running');
		current = runDiagnostics((p) => {
			if (alive.current) {
				setProg(p);
				setPhase(p.phase);
			}
		});
		void current.then((r) => {
			current = null;
			if (alive.current) {
				setRes(r);
				setPhase('done');
			}
		});
	};
	const copy = (): void => {
		const doc = getLibraryDocument();
		const ta = doc.createElement('textarea');
		ta.value = res?.summaryText ?? '';
		ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
		doc.body.appendChild(ta);
		ta.select();
		try {
			setNote(doc.execCommand('copy') ? 'Summary copied.' : 'Could not copy it.');
		} finally {
			ta.remove();
		}
	};
	const bad: Out[] = (res?.out ?? []).filter((o) => o.status === 'F' || o.status === 'W');
	const pct = prog && prog.total ? Math.round((prog.done / prog.total) * 100) : 0;
	const c = res?.counts ?? {};

	const zip = res?.zip;
	const folder = (zip?.path ?? '').replace(/[^/\\]+$/, '');
	const count = (n: number, one: string, many: string, cls = ''): ReactNode => (
		<span className={n ? cls : ''}>
			<b>{n}</b>
			{n === 1 ? one : many}
		</span>
	);

	return (
		<div className="gpe-emu-page gpe-setup gpe-dg" role="dialog" aria-label="Run Diagnostics">
			<div className="gpe-setup-top">
				<span className="gpe-setup-brand">Run Diagnostics</span>
				<span className="gpe-dg-at">{prog?.done ?? 0} of {prog?.total ?? '?'}</span>
				<span style={{ flex: 1 }} />
				<button type="button" className="gpe-emu-page-x" aria-label="Close (Esc)" title={phase === 'running' ? 'Close (stops the run)' : 'Close (Esc)'} onClick={closeDiagWindow}>
					<span />
					<span />
				</button>
			</div>
			<div className="gpe-setup-body">
				{phase === 'ready' && (
					<>
						<div className="gpe-dg-h">Something not working?</div>
						<div className="gpe-dg-p">This tries every feature once and saves one file you can send. It changes nothing of yours.</div>
						<div className="gpe-dg-p">Leave Steam alone for a minute or two: pages and windows open and close by themselves. It does not start while a game, a download or a cover render is running.</div>
						<div className="gpe-dg-row">
							<Btn variant="primary" onClick={start}>Start</Btn>
						</div>
					</>
				)}
				{phase === 'running' && (
					<>
						<PaperBelt />
						<div className="gpe-dg-h">Checking {GROUPS[prog?.group ?? ''] ?? 'the plugin'}…</div>
						<div className="gpe-dg-p">{prog?.done ?? 0} of {prog?.total ?? '?'}</div>
						<div className="gpe-dg-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
							<i style={{ width: pct + '%' }} />
						</div>
						<div className="gpe-dg-last">
							{(prog?.last ?? []).map((o) => (
								<div key={o.id}>
									{GLYPH[o.status]} {o.title}
								</div>
							))}
						</div>
						<div className="gpe-dg-row">
							<Btn onClick={() => (control.cancel = true)}>Cancel</Btn>
						</div>
					</>
				)}
				{phase === 'cleaning' && <div className="gpe-dg-h">{control.cancel ? 'Stopped. ' : ''}Putting everything back…</div>}
				{phase === 'done' && res && (
					<>
						{!zip ? (
							<div className="gpe-dg-p">{res.refused || res.error}</div>
						) : (
							<>
								<div className="gpe-dg-h">{res.cancelled ? 'Stopped' : 'Report saved'}</div>
								{res.cancelled && <div className="gpe-dg-p">Nothing was changed. What was checked so far is in the report.</div>}
								{res.error && <div className="gpe-dg-p">{res.error}</div>}
								<div className="gpe-dg-n">
									{count((c.P ?? 0) + (c.I ?? 0), 'ok', 'ok')}
									{count(c.W ?? 0, 'warning', 'warnings', 'w')}
									{count(c.F ?? 0, 'problem', 'problems', 'f')}
									{!!c.S && count(c.S, 'not checked', 'not checked')}
								</div>
								{bad.length > 0 && (
									<div className="gpe-dg-box gpe-dg-list">
										{bad.slice(0, 8).map((o) => (
											<div key={o.id}>
												<b>{o.title}:</b> {o.detail}
											</div>
										))}
									</div>
								)}
								<div className="gpe-dg-box gpe-dg-path">
									<b>{zip.name}</b> · {sz(zip.bytes ?? 0)}
									<span>{folder.replace(/\//g, '\\').replace(/\\$/, '')}</span>
								</div>
								<div className="gpe-dg-row">
									<Btn variant="primary" onClick={() => openFolder(folder)}>Show in folder</Btn>
									<Btn onClick={() => res.issue && getLibraryDocument().defaultView?.open(res.issue)}>Open an issue</Btn>
									<Btn onClick={copy}>Copy summary</Btn>
									<Btn aria-expanded={inside} onClick={() => setInside(!inside)}>What is inside</Btn>
								</div>
								{note && <div className="gpe-dg-p" style={{ margin: '12px auto 0' }}>{note}</div>}
								{inside && (
									<div className="gpe-dg-box gpe-dg-list" style={{ marginTop: 14 }}>
										{WHAT_IS_INSIDE.map(([f, t]) => (
											<div key={f}><b>{f}</b>: {t}</div>
										))}
										<div>{LEFT_OUT}</div>
									</div>
								)}
							</>
						)}
						<Leftovers />
					</>
				)}
			</div>
		</div>
	);
}

/** Shown only when a test shortcut is still in the library (a failed clean-up): a button that removes it. */
function Leftovers() {
	const [gone, setGone] = useState(true);
	const [msg, setMsg] = useState('');
	useEffect(() => {
		const apps: any[] = (globalThis as any).appStore?.allApps ?? [];
		setGone(!apps.some((a) => String(a.display_name ?? '').startsWith(THROWAWAY)));
	}, []);
	if (gone) return null;
	return (
		<p style={{ fontSize: 12, marginTop: 12 }}>
			A test shortcut is still in your library (“{THROWAWAY} …”). <Btn onClick={() => void janitor().then((r) => setMsg(r))}>Remove it</Btn> {msg}
		</p>
	);
}
