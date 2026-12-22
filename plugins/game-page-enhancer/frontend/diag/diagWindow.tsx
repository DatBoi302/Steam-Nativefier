import { useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { asJson } from '../bridge';
import { openFolder, pickFailed, pickSaveFile } from '../backupFolder';
import { ensureStyles, getLibraryDocument } from '../dom';
import { ensureLibraryShown } from '../pageWatcher';
import { Btn } from '../ui';
import { control, runDiagnostics, type Progress, type RunResult } from './runner';
import { THROWAWAY, janitor } from './sandbox';
import type { Out } from './types';

declare const backend: any;

/**
 * "Run diagnostics": one window, one click. Ready -> Running (progress, Cancel) -> Cleaning up -> Done. Closing the window while it runs cancels:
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
	if (host) return;
	const path = String((globalThis as any).MainWindowBrowserManager?.m_lastLocation?.pathname ?? '');
	if (path && !path.startsWith('/library')) await ensureLibraryShown();
	if (host) return;
	const doc = getLibraryDocument();
	ensureStyles(doc);
	const h = doc.createElement('div');
	h.setAttribute(MARKER, '1');
	h.className = 'gpe-emu-page-host gpe-setup-host';
	doc.body.appendChild(h);
	host = h;
	keys = (e) => {
		if (e.key === 'Escape') {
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
	const saveAs = async (): Promise<void> => {
		if (!res?.zip) return;
		const dest = await pickSaveFile('Save the report', '', res.zip.name.replace(/\.zip$/i, ''), 'zip', 'Zip files');
		if (!dest) return setNote(pickFailed || 'Not saved.');
		const r = asJson<any>(await backend.diag_copy(dest.dir.replace(/[\\/]+$/, '') + '\\' + dest.stem + '.zip'));
		setNote(r?.ok ? 'Saved a copy there.' : (r?.error ?? 'It could not be saved there.'));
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

	return (
		<div className="gpe-emu-page gpe-setup" role="dialog" aria-label="Run diagnostics" style={{ width: 'min(560px, 100%)', height: 'auto', maxHeight: '92%' }}>
			<div className="gpe-setup-top">
				<span className="gpe-setup-brand">Run diagnostics</span>
				<span style={{ flex: 1 }} />
				<button type="button" className="gpe-emu-page-x" aria-label="Close (Esc)" title={phase === 'running' ? 'Close (stops the run)' : 'Close (Esc)'} onClick={closeDiagWindow}>
					<span />
					<span />
				</button>
			</div>
			<div className="gpe-setup-body" style={{ paddingBottom: 16 }}>
				{phase === 'ready' && (
					<>
						<p className="gpe-setup-intro">This tries every feature once, in the background, and saves one file you can send. It changes nothing of yours.</p>
						<p className="gpe-setup-intro" style={{ opacity: 0.8 }}>Don’t start a game or use Steam for a minute or two. Pages and windows open and close by themselves. A game, a download or a cover render that is going stops it from starting.</p>
						<div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
							<Btn variant="primary" onClick={start}>Start</Btn>
							<Btn onClick={closeDiagWindow}>Close</Btn>
						</div>
					</>
				)}
				{phase === 'running' && (
					<>
						<p className="gpe-setup-intro">Checking {GROUPS[prog?.group ?? ''] ?? 'the plugin'}… {prog?.done ?? 0} of {prog?.total ?? '?'}</p>
						<div style={{ height: 8, borderRadius: 4, background: 'rgba(255,255,255,.12)', overflow: 'hidden', margin: '8px 0 12px' }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
							<div style={{ width: pct + '%', height: '100%', background: 'var(--gpe-accent, #66c0f4)', transition: 'width .2s' }} />
						</div>
						<div style={{ fontSize: 12, opacity: 0.85, minHeight: 90 }}>
							{(prog?.last ?? []).map((o) => (
								<div key={o.id}>
									{GLYPH[o.status]} {o.title}
								</div>
							))}
						</div>
						<div style={{ marginTop: 12 }}>
							<Btn onClick={() => (control.cancel = true)}>Cancel</Btn>
						</div>
					</>
				)}
				{phase === 'cleaning' && <p className="gpe-setup-intro">{control.cancel ? 'Stopped. ' : ''}Putting everything back…</p>}
				{phase === 'done' && res && (
					<>
						{res.refused ? (
							<p className="gpe-setup-intro">{res.refused}</p>
						) : res.error && !res.zip ? (
							<p className="gpe-setup-intro">{res.error}</p>
						) : (
							<>
								<p className="gpe-setup-intro" style={{ fontWeight: 600 }}>{res.cancelled ? 'Stopped. Nothing was changed. A partial report was saved.' : 'Report saved.'}</p>
								<p className="gpe-setup-intro">
									{res.zip?.name} · {sz(res.zip?.bytes ?? 0)}
									<br />
									{(c.P ?? 0) + (c.I ?? 0)} ok, {c.W ?? 0} warnings, {c.F ?? 0} problems{c.S ? `, ${c.S} not checked` : ''}.
								</p>
								{res.error && <p className="gpe-setup-intro">{res.error}</p>}
								{bad.length > 0 && (
									<ul style={{ margin: '6px 0 10px 18px', padding: 0, fontSize: 12, lineHeight: 1.5 }}>
										{bad.slice(0, 8).map((o) => (
											<li key={o.id}>{o.title}: {o.detail}</li>
										))}
									</ul>
								)}
								<div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
									<Btn variant="primary" onClick={() => res.zip && openFolder(res.zip.path.replace(/[^/\\]+$/, ''))}>Show file</Btn>
										{res.zip && !res.zip.folder && <Btn onClick={() => void saveAs()}>Save as…</Btn>}
									<Btn onClick={() => res.issue && getLibraryDocument().defaultView?.open(res.issue)}>Open an issue</Btn>
									<Btn onClick={copy}>Copy summary</Btn>
									<Btn onClick={() => setInside(!inside)}>What is inside</Btn>
									<Btn onClick={closeDiagWindow}>Close</Btn>
								</div>
								{note && <p style={{ fontSize: 12, opacity: 0.8 }}>{note}</p>}
								{inside && (
									<div style={{ fontSize: 12, marginTop: 10, lineHeight: 1.55 }}>
										{WHAT_IS_INSIDE.map(([f, t]) => (
											<div key={f}><b>{f}</b>: {t}</div>
										))}
										<div style={{ opacity: 0.8, marginTop: 6 }}>{LEFT_OUT}</div>
									</div>
								)}
							</>
						)}
						{res.refused && <div style={{ marginTop: 12 }}><Btn onClick={closeDiagWindow}>Close</Btn></div>}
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
