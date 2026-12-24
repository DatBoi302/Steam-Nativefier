import { ensureLibraryShown } from './pageWatcher';
import { escFor, openLayer, raiseLayer } from './layers';
import { useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ApiKeysCard } from './apiKeys';
import { runBackup } from './artBackup';
import { FolderField } from './backupFolder';
import { changeSnapshotFolder } from './emulatorSnapshot';
import { getEmuRoot } from './prefs';
import { ensureStyles, getLibraryDocument } from './dom';
import { scanFreeGames } from './freeGames';
import { StoreAccounts } from './storeAccounts';
import { notifyPrefChanged, usePrefTick } from './prefBus';
import {
	getArtBackupAuto,
	getArtBackupFolder,
	getEmuAuto,
	getEmuAutoSetup,
	getEmuProfile,
	getEmuSnapshots,
	getFreeGames,
	getSetBackupAuto,
	getSetBackupFolder,
	getToastFsMode,
	setArtBackupAuto,
	setArtBackupFolder,
	setEmuAuto,
	setEmuAutoSetup,
	setEmuProfile,
	setEmuSnapshots,
	setFreeGames,
	setSetBackupAuto,
	setSetBackupFolder,
	setSetupSeen,
	setToastFsMode,
	type ToastFsMode,
} from './prefs';
import { backupSettingsNow } from './settingsBackup';
import { Fold, Btn, Muted, Segmented, Switch, TextInput } from './ui';

/**
 * The Setup window: one place to say how much the plugin may do by itself, where the safe copies go, and which keys to use. Nothing here is
 * a second copy of a setting: every control reads and writes the SAME pref the Settings page uses (see prefBus.ts), so changing it in either
 * place shows in both. It opens by itself once (first run), from Settings (Emulators and Library & Backup tabs), and can be closed with Esc.
 */

const MARKER = 'data-gpe-setup';
let host: HTMLElement | null = null;
let root: Root | null = null;
let keys: ((e: KeyboardEvent) => void) | null = null;

export function closeSetupWindow() {
	const doc = getLibraryDocument();
	if (keys) doc.removeEventListener('keydown', keys, true);
	keys = null;
	const h = host;
	const r = root;
	host = null;
	root = null;
	setSetupSeen();
	if (h) {
		h.classList.add('leaving');
		setTimeout(() => {
			try {
				r?.unmount();
			} catch {
				/* already gone */
			}
			h.remove();
		}, 200);
	}
}

export function openSetupWindow() {
	// the store page is drawn over the library window, so a window opened while it shows would sit behind it: show the library first
	// (a fresh Steam often starts on the Store, and the first-run timer fires 25 s after start); also for a window already open behind it
	const path = String((globalThis as any).MainWindowBrowserManager?.m_lastLocation?.pathname ?? '');
	if (path && !path.startsWith('/library')) {
		void ensureLibraryShown().then(() => {
			if (!host) mountSetup();
		});
		return;
	}
	if (!host) mountSetup();
	else raiseLayer(host);
}

function mountSetup() {
	const doc = getLibraryDocument();
	ensureStyles(doc);
	const h = doc.createElement('div');
	h.setAttribute(MARKER, '1');
	h.className = 'gpe-emu-page-host gpe-setup-host';
	openLayer(h);
	host = h;
	keys = (e) => {
		if (e.key === 'Escape' && escFor(h, e)) {
			e.stopPropagation();
			closeSetupWindow();
		}
	};
	doc.addEventListener('keydown', keys, true);
	h.addEventListener('mousedown', (e) => {
		if (e.target === h) closeSetupWindow();
	});
	root = createRoot(h);
	root.render(<Setup />);
}

(globalThis as any).__gpeSetup = { open: openSetupWindow, close: closeSetupWindow };

// ---- presets ------------------------------------------------------------------------------------------------------------------------

type Preset = 'hands' | 'ask' | 'manual';
const PRESETS: Array<{ id: Preset; title: string; text: string }> = [
	{ id: 'hands', title: 'Hands-off', text: 'Heals, updates and backs up by itself' },
	{ id: 'ask', title: 'Ask me', text: 'Keeps copies, tells me, I press the button' },
	{ id: 'manual', title: 'Manual', text: 'Nothing runs unless I start it' },
];

function applyPreset(p: Preset) {
	const on = p === 'hands';
	setEmuSnapshots(p !== 'manual');
	setEmuAutoSetup(on);
	setEmuAuto(on);
	setArtBackupAuto(p !== 'manual');
	setSetBackupAuto(p !== 'manual');
	setFreeGames(p !== 'manual');
	notifyPrefChanged();
}

/** Which preset the switches add up to ('' = a mix). */
function currentPreset(): Preset | '' {
	const s = [getEmuSnapshots(), getEmuAutoSetup(), getEmuAuto(), getArtBackupAuto(), getSetBackupAuto(), getFreeGames()];
	if (s.every(Boolean)) return 'hands';
	if (!s[1] && !s[2] && s[0] && s[3] && s[4] && s[5]) return 'ask';
	if (s.every((x) => !x)) return 'manual';
	return '';
}

// ---- layout pieces -----------------------------------------------------------------------------------------------------------------------

function Block({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
	return (
		<section className="gpe-setup-block">
			<div className="gpe-setup-title">{title}</div>
			{hint && <div className="gpe-setup-hint">{hint}</div>}
			<div className="gpe-setup-card">{children}</div>
		</section>
	);
}

function Row({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
	return (
		<div className="gpe-setup-row">
			<div className="gpe-setup-label">
				<div>{label}</div>
				{help && <div className="gpe-setup-help">{help}</div>}
			</div>
			<div className="gpe-setup-ctl">{children}</div>
		</div>
	);
}

function Toggle({ label, help, checked, onChange }: { label: string; help: string; checked: boolean; onChange: (v: boolean) => void }) {
	return (
		<Row label={label} help={help}>
			<Switch
				label={label}
				checked={checked}
				onChange={(v) => {
					onChange(v);
					notifyPrefChanged();
				}}
			/>
		</Row>
	);
}

const lower = (p: string) => p.replace(/\//g, '\\');
const ART_SUB = 'Artworks';
const SET_SUB = 'Nativefier Settings';
const parentOf = (p: string) => lower(p).replace(/\\[^\\]+\\?$/, '');
const leafOf = (p: string) => lower(p).replace(/\\$/, '').split('\\').pop() ?? '';

/** The one backups folder the artwork and settings copies share, or '' when they are set apart (or left on the default). */
function sharedHome(): string {
	const a = getArtBackupFolder();
	const s = getSetBackupFolder();
	if (!a || !s) return '';
	const pa = parentOf(a);
	return pa === parentOf(s) && leafOf(a) === ART_SUB && leafOf(s) === SET_SUB ? pa : '';
}

/** The switches the presets set, in the order they are shown under "Fine-tune". */
const FINE: Array<{ label: string; help: string; get: () => boolean; set: (v: boolean) => void }> = [
	{ label: 'Keep a copy of each game’s emulator files', help: 'steam_settings, kept by the plugin so a game update cannot take them for good.', get: getEmuSnapshots, set: setEmuSnapshots },
	{ label: 'Heal by itself', help: 'Put back files a game update removed, and set up games that are waiting. Never touches the emulator DLL.', get: getEmuAutoSetup, set: setEmuAutoSetup },
	{ label: 'Apply my emulator profile when a game opens', help: 'Name, language and overlay choices from the emulator profile.', get: getEmuAuto, set: setEmuAuto },
	{ label: 'Back up artwork every day', help: 'In the background, a minute after Steam’s library loads.', get: getArtBackupAuto, set: setArtBackupAuto },
	{ label: 'Back up settings every day', help: 'Only when something changed. The newest 20 copies are kept.', get: getSetBackupAuto, set: setSetBackupAuto },
	{
		label: 'Tell me about free games',
		help: 'A notification when the store gives a game away.',
		get: getFreeGames,
		set: (v) => {
			setFreeGames(v);
			if (v) void scanFreeGames(false, false);
		},
	},
];

const Chev = () => (
	<svg className="gpe-setup-chev" viewBox="0 0 24 24" aria-hidden="true">
		<path d="M9 6l6 6-6 6" />
	</svg>
);

// ---- the window ------------------------------------------------------------------------------------------------------------------

function Setup() {
	usePrefTick(); // every value below is read fresh: a change made in Settings shows here
	const [busy, setBusy] = useState(false);
	const [msg, setMsg] = useState('');
	const preset = currentPreset();
	const [fine, setFine] = useState(preset === '');
	const [adv, setAdv] = useState(() => !sharedHome() && !!(getArtBackupFolder() || getSetBackupFolder()));
	const profile = getEmuProfile();
	const fsMode = getToastFsMode();
	const home = sharedHome();

	const useHome = (v: string) => {
		const h = lower(v.trim()).replace(/\\+$/, '');
		if (!h) {
			setArtBackupFolder('');
			setSetBackupFolder('');
			notifyPrefChanged();
			return setMsg('Artwork and settings copies go back to the plugin’s own folder.');
		}
		if (!/^[a-zA-Z]:/.test(h)) return setMsg('Type a full folder such as F:\\Steam.');
		setArtBackupFolder(`${h}\\${ART_SUB}`);
		setSetBackupFolder(`${h}\\${SET_SUB}`);
		notifyPrefChanged();
		setMsg(`Artwork and settings copies now go into ${h}. Copies already made stay where they were.`);
	};
	const backupNow = async () => {
		setBusy(true);
		setMsg('Backing up…');
		const a = await runBackup();
		const s = await backupSettingsNow(false);
		setBusy(false);
		setMsg(`${a.text} ${s.text}`);
	};

	return (
		<div className="gpe-emu-page gpe-setup" role="dialog" aria-label="User Config Panel">
			<div className="gpe-setup-top">
				<span className="gpe-setup-brand">User Config Panel</span>
				<span style={{ flex: 1 }} />
				<button type="button" className="gpe-emu-page-x" aria-label="Close (Esc)" title="Close (Esc)" onClick={closeSetupWindow}>
					<span />
					<span />
				</button>
			</div>
			<div className="gpe-setup-body">
				<p className="gpe-setup-intro">Steam emulator files, your artwork and your settings sit in places a game update, a mistake or a reinstall can wipe. This window decides how much the plugin looks after them by itself and where the safe copies go. Every switch here is the same switch as in Settings.</p>

				<section className="gpe-setup-block">
					<div className="gpe-setup-title">
						How much may it do by itself?
						{preset === '' && <span className="gpe-setup-tag">Custom</span>}
					</div>
					<div className="gpe-setup-card">
						<div className="gpe-setup-presets">
							{PRESETS.map((p) => (
								<button key={p.id} type="button" className={`gpe-setup-preset ${preset === p.id ? 'on' : ''}`} aria-pressed={preset === p.id} onClick={() => applyPreset(p.id)}>
									<b>{p.title}</b>
									<span>{p.text}</span>
								</button>
							))}
						</div>
						<button type="button" className="gpe-setup-fold" aria-expanded={fine} onClick={() => setFine(!fine)}>
							<Chev />
							Fine-tune
							<span className="gpe-setup-help">{FINE.filter((f) => f.get()).length} of {FINE.length} on</span>
						</button>
						<Fold>
							{fine && (
								<div className="gpe-setup-sub">
									{FINE.map((f) => (
										<Toggle key={f.label} label={f.label} help={f.help} checked={f.get()} onChange={f.set} />
									))}
								</div>
							)}
						</Fold>
					</div>
				</section>

				<Block title="Where the copies go" hint="Empty means the plugin’s own folder inside Steam. A folder on another drive survives a Steam reinstall.">
					<Row label="Backups folder" help={home ? `Holds ${ART_SUB}\\ and ${SET_SUB}\\.` : `Gets ${ART_SUB}\\ and ${SET_SUB}\\ inside it.`}>
						<FolderField value={home} title="Folder for your backups" placeholder={home || getArtBackupFolder() || getSetBackupFolder() ? 'Set apart below' : 'Default folder'} onCommit={useHome} />
					</Row>
					<button type="button" className="gpe-setup-fold" aria-expanded={adv} onClick={() => setAdv(!adv)}>
						<Chev />
						Advanced: a separate folder for each
					</button>
					<Fold>
						{adv && (
							<div className="gpe-setup-sub">
								<Row label="Artwork copies" help="Your custom pictures (about 800 MB, then only changes).">
									<FolderField
										value={getArtBackupFolder()}
										title="Folder for the artwork backup"
										placeholder="Default folder"
										onCommit={(v) => {
											setArtBackupFolder(v);
											notifyPrefChanged();
										}}
									/>
								</Row>
								<Row label="Settings copies" help="Your matches, links and preferences. API keys are never written into them.">
									<FolderField
										value={getSetBackupFolder()}
										title="Folder for the settings backups"
										placeholder="Default folder"
										onCommit={(v) => {
											setSetBackupFolder(v);
											notifyPrefChanged();
										}}
									/>
								</Row>
								<Row label="Steam emulator file copies" help="The steam_settings copy of each game. Changing it copies the existing copies over.">
									<FolderField
										value={getEmuRoot()}
										title="Folder for the emulator file copies"
										placeholder="Default folder"
										onCommit={(v) => {
											void changeSnapshotFolder(v).then((t) => {
												setMsg(t);
												notifyPrefChanged();
											});
										}}
									/>
								</Row>
							</div>
						)}
					</Fold>
				</Block>

				<Block title="Notifications">
					<Row label="When a game is fullscreen" help="A notification over a fullscreen game can knock it out of fullscreen.">
						<Segmented<ToastFsMode>
							label="When a game is fullscreen"
							options={[
								{ data: 'wait', label: 'Wait Until I Leave' },
								{ data: 'now', label: 'Show Right Away' },
							]}
							value={fsMode}
							onChange={(v) => {
								setToastFsMode(v);
								notifyPrefChanged();
							}}
						/>
					</Row>
				</Block>

				<Block title="Your name in emulated games" hint="Used by the emulator when a game asks who you are.">
					<Row label="Player name" help="Empty keeps each game’s own name.">
						<div style={{ width: 260 }}>
							<TextInput
								value={profile.username}
								placeholder="Keep each game’s name"
								spellCheck={false}
								onChange={(e) => {
									setEmuProfile({ ...profile, username: e.target.value });
									notifyPrefChanged();
								}}
								onClear={() => {
									setEmuProfile({ ...profile, username: '' });
									notifyPrefChanged();
								}}
							/>
						</div>
					</Row>
				</Block>

				<Block title="Games from other stores" hint="Optional. Sign in now, or later in Settings under Stores, Accounts.">
					<StoreAccounts />
				</Block>

				<Block title="API keys" hint="Optional. Each key stays on this PC and is only sent to its own service.">
					<div style={{ padding: '4px 12px' }}>
						<ApiKeysCard />
					</div>
				</Block>
			</div>
			<div className="gpe-setup-bottom">
				<Muted style={{ flex: 1 }}>{msg || 'Changes are saved as you make them.'}</Muted>
				<Btn disabled={busy} onClick={() => void backupNow()}>
					{busy ? 'Working…' : 'Back Up Now'}
				</Btn>
				<Btn variant="primary" onClick={closeSetupWindow}>
					Done
				</Btn>
			</div>
		</div>
	);
}

/** Opens the window once on a fresh install, a little after Steam's library has loaded. */
export function startSetupFirstRun(seen: () => boolean) {
	setTimeout(() => {
		if (!seen()) openSetupWindow();
	}, 25_000);
}
