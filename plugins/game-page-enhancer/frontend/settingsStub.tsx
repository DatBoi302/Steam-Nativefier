import { useEffect, useState } from 'react';
import { ensureStyles, getLibraryDocument } from './dom';
import { getRows, lastScan } from './emulators';
import { usePrefTick } from './prefBus';
import { getSetBackupLastRun, PLUGIN_VERSION } from './prefs';
import { SettingsContent } from './settings';
import { masterChanged, rowChanged } from './settingsModel';
import { AREAS } from './settingsSchema';
import { openSettingsWindow } from './settingsWindow';

/**
 * What Millennium's own settings page for the plugin shows now: a short card with one big button that opens the plugin's own settings window,
 * the version, and a few numbers. Everything you can change lives in that window. The old tabbed page stays reachable underneath until the new
 * window has been through a round of use (then it goes).
 */

const when = (t: number) => (t ? new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }) : 'never');

export const SettingsStub = () => {
	const tick = usePrefTick();
	const [classic, setClassic] = useState(false);
	useEffect(() => ensureStyles(getLibraryDocument()), []);
	const changed = AREAS.reduce((n, a) => n + a.cards.reduce((m, c) => m + (c.rows?.filter(rowChanged).length ?? 0) + (masterChanged(c) ? 1 : 0), 0), 0);
	void tick;
	return (
		<div className="ms" style={{ position: 'static', width: 'auto', maxWidth: 560, background: 'none', border: 0, padding: '20px 4px', overflow: 'visible', ['--gpe-accent' as string]: 'var(--minimal_dark_color, var(--SystemAccentColor, #df600c))' }}>
			<div className="ms-hero">
				<div className="gs-logo">N</div>
				<div>
					<h1>Steam Nativefier</h1>
					<span>Version {PLUGIN_VERSION}</span>
				</div>
			</div>
			<button type="button" className="ms-open" onClick={() => openSettingsWindow()}>
				<svg viewBox="0 0 24 24">
					<path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />
					<path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
				</svg>
				Open Settings
			</button>
			<div className="ms-sec">At a glance</div>
			<div className="ms-grid">
				<div className="ms-t">
					<b>{lastScan() > 0 ? getRows().length : '—'}</b>
					<span>games with an emulator</span>
				</div>
				<div className="ms-t">
					<b>{changed}</b>
					<span>settings changed from default</span>
				</div>
				<div className="ms-t">
					<b>{when(getSetBackupLastRun())}</b>
					<span>last settings backup</span>
				</div>
			</div>
			<div className="ms-note" style={{ marginTop: 22 }}>
				The old tabbed page is still here for now.{' '}
				<button type="button" className="gs-link" onClick={() => setClassic((c) => !c)} style={{ color: 'var(--gpe-accent, #df600c)', background: 'none', border: 0, cursor: 'pointer', padding: 0, fontWeight: 600 }}>
					{classic ? 'Hide it' : 'Show it'}
				</button>
			</div>
			{classic && (
				<div style={{ marginTop: 16, marginLeft: -4 }}>
					<SettingsContent />
				</div>
			)}
		</div>
	);
};
