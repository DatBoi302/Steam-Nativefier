import { useEffect } from 'react';
import { BrandLogo } from './brandIcon';
import { ensureStyles, getLibraryDocument } from './dom';
import { getRows, lastScan } from './emulators';
import { usePrefTick } from './prefBus';
import { SafetyNotice } from './safetyNotice';
import { getSetBackupLastRun, PLUGIN_VERSION } from './prefs';
import { masterChanged, rowChanged } from './settingsModel';
import { AREAS } from './settingsSchema';
import { openSettingsWindow } from './settingsWindow';

/**
 * What Millennium's own settings page for the plugin shows now: a short card with one big button that opens the plugin's own settings window,
 * the version, and a few numbers. Everything you can change lives in that window.
 */

const when = (t: number) => (t ? new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }) : 'never');

export const SettingsStub = () => {
	const tick = usePrefTick();
	useEffect(() => ensureStyles(getLibraryDocument()), []);
	const changed = AREAS.reduce((n, a) => n + a.tabs.flatMap((t) => t.cards).reduce((m, c) => m + (c.rows?.filter(rowChanged).length ?? 0) + (masterChanged(c) ? 1 : 0), 0), 0);
	void tick;
	return (
		<div className="ms" style={{ position: 'static', width: 'auto', maxWidth: 560, background: 'none', border: 0, padding: '20px 4px', overflow: 'visible', ['--gpe-accent' as string]: 'var(--minimal_dark_color, var(--SystemAccentColor, #1a9fff))' }}>
			<div className="ms-hero">
				<BrandLogo />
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
			<SafetyNotice />
			<div className="ms-sec">At a glance</div>
			<div className="ms-grid">
				<div className="ms-t">
					<b>{lastScan() > 0 ? getRows().length : '—'}</b>
					<span>games with the Steam emulator</span>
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
		</div>
	);
};
