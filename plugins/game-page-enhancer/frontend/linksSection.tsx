import { useEffect, useRef, useState } from 'react';
import { getLogoBox, setLogoBox } from './logoPosition';
import { openLogoEditor } from './logoEditor';
import { PlaytimeRow, VersionRow } from './playtimeUi';
import { AchievementLocator } from './achievementLocator';
import { ArtworkEditor } from './artworkPanel';
import { getLibraryDocument, getSectionClasses } from './dom';
import { getOverride, isShortcutApp } from './matchStore';
import { MatchEditor } from './matchPanel';
import { makeLinkHandlers } from './openLink';
import { isPageSettingsOpen, onPageSettingsRequest, setPageSettingsOpen, subscribePageSettings } from './pageSettingsStore';
import { getRow } from './emulators';
import { getAchievementColumn, getAchievementsEnabled, getCollapsePersist, getEmuShow, getEmuShowDefault, getFeatureOverride, getPagePersist, scopeApplies, setAchievementColumn, setEmuShow, setFeatureOverride, setPagePersist, type AchievementColumn, type PagePersist, type ScopeFeature } from './prefs';
import { refreshCurrentPage } from './pageWatcher';
import { originalName, renamedTo, setRename } from './renamer';
import { refreshAchievementsSection } from './libraryLinks';
import { addPreset, getLinksForApp, getPresetCache, isPresetEnabledFor, setPresetForGame, TOKEN_PATTERN } from './presetStore';
import { Btn, Collapse, LinkPreview, Muted, Section, Segmented, TextInput, UrlTemplateField } from './ui';

export const ACH_COLUMN_OPTIONS: Array<{ data: AchievementColumn; label: string }> = [
	{ data: 'left', label: 'Left' },
	{ data: 'right', label: 'Right' },
];

/**
 * Right-column "Links" section (and, opened by its gear, the separate "Page Settings" section under it): the non-Steam-native quick links (Nexus,
 * SteamDB, PCGamingWiki, CS.RIN.RU, anything the user adds) as a grid of the
 * same themed buttons the native links row uses, plus a gear that slides open
 * a manager -- for non-Steam games the Steam match comes first (it's what the
 * whole plugin hangs off), then which links show on this game, then adding a
 * link -- so the common settings are one click away from the game page.
 */

/**
 * Millennium exposes `window.MILLENNIUM_API.openQuickAccess({ plugin: <id> })`
 * (found in its frontend bundle, same call its own "Configure" menu item
 * makes) -- opens THIS plugin's settings panel directly.
 */
const PLUGIN_ID = 'dev.hudock.gamepageenhancer';

function openPluginSettings() {
	try {
		const api = (window as any).MILLENNIUM_API;
		if (typeof api?.openQuickAccess === 'function') {
			api.openQuickAccess({ plugin: PLUGIN_ID });
			return;
		}
		(window as any).SteamUIStore?.Navigate?.('/millennium/settings');
	} catch (e) {
		console.warn('[GamePageEnhancer] could not open settings: ' + String(e));
	}
}

function SubTitle({ children }: { children: string }) {
	return <div style={{ fontSize: 11, letterSpacing: 1, textTransform: 'uppercase', opacity: 0.7, margin: '0 0 6px' }}>{children}</div>;
}

function LinksGrid({ appid, displayName, columns }: { appid: number; displayName: string; columns: number }) {
	const c = getSectionClasses();
	const links = getLinksForApp(appid, displayName);
	if (links.length === 0) return <Muted>No links enabled for this game.</Muted>;
	return (
		<div className="gpe-grid" style={{ ['--gpe-cols' as string]: String(columns) }}>
			{links.map((l) => (
				<div key={l.label} className="gpe-cell">
					<div className={`${c.Anchor} Panel`} role="link" tabIndex={0} style={{ display: 'block' }} {...makeLinkHandlers(l)}>
						<div className={c.Link}>
							<span className={c.Text}>{l.label}</span>
						</div>
					</div>
				</div>
			))}
		</div>
	);
}

function RenameRow({ appid }: { appid: number }) {
	const [name, setName] = useState(renamedTo(appid) ?? originalName(appid) ?? '');
	const [, bump] = useState(0);
	const real = originalName(appid) ?? '';
	const changed = renamedTo(appid) !== undefined;
	const apply = () => {
		setRename(appid, name);
		bump((n) => n + 1);
	};
	return (
		<div>
			<div className="gpe-row" style={{ margin: 0 }} onKeyDown={(e) => e.key === 'Enter' && apply()}>
				<TextInput value={name} onChange={(e) => setName(e.target.value)} onClear={() => setName('')} placeholder="Name in your library" />
				<Btn variant="primary" disabled={!name.trim() || name.trim() === (renamedTo(appid) ?? real)} onClick={apply}>
					Rename
				</Btn>
				<Btn
					disabled={!changed}
					onClick={() => {
						setRename(appid, null);
						setName(real);
						bump((n) => n + 1);
					}}
				>
					Reset
				</Btn>
			</div>
			<Muted style={{ marginTop: 4 }}>{changed ? `Steam calls it “${real}”.` : 'Only changes how it is shown in your library.'}</Muted>
		</div>
	);
}

function FeatureRow({ appid, feature, label }: { appid: number; feature: ScopeFeature; label: string }) {
	const [v, setV] = useState(getFeatureOverride(appid, feature));
	const dflt = scopeApplies(feature, isShortcutApp(appid));
	return (
		<div className="gpe-row" style={{ margin: '8px 0 0', justifyContent: 'space-between' }}>
			<span>{label}</span>
			<Segmented<'default' | 'on' | 'off'>
				label={label}
				options={[
					{ data: 'default', label: `Default (${dflt ? 'On' : 'Off'})` },
					{ data: 'on', label: 'On' },
					{ data: 'off', label: 'Off' },
				]}
				value={v}
				onChange={(x) => {
					setFeatureOverride(appid, feature, x);
					setV(x);
					refreshCurrentPage();
				}}
			/>
		</div>
	);
}

function LogoRow({ appid }: { appid: number }) {
	const [custom, setCustom] = useState(!!getLogoBox(appid));
	const [msg, setMsg] = useState('');
	return (
		<div>
			<div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
				<Btn
					onClick={() => {
						void openLogoEditor(appid).then((ok) => {
							setMsg(ok ? '' : 'This page has no logo to move.');
							if (ok) setTimeout(() => setCustom(!!getLogoBox(appid)), 400);
						});
					}}
					title="Drag the logo on the page header: nine snap points, side handles to stretch"
				>
					Move and Resize the Logo
				</Btn>
				<Btn
					disabled={!custom}
					onClick={() => {
						setLogoBox(appid, null);
						setCustom(false);
					}}
					title="Back to Steam's own logo position"
				>
					Reset
				</Btn>
				<span style={{ fontSize: 12, opacity: 0.6 }}>{custom ? 'Custom position' : 'Steam’s own position'}</span>
			</div>
			{msg && <Muted style={{ marginTop: 4 }}>{msg}</Muted>}
		</div>
	);
}

function ManagePanel({ appid, displayName, columns, onChange }: { appid: number; displayName: string; columns: number; onChange: () => void }) {
	const [name, setName] = useState('');
	const [template, setTemplate] = useState('');
	const [message, setMessage] = useState('');
	const presets = getPresetCache();
	const shortcut = isShortcutApp(appid);
	const [achColumn, setAchColumn] = useState<AchievementColumn>(getAchievementColumn());
	const [persist, setPersist] = useState<PagePersist>(getPagePersist(appid));

	// presets are read fresh on every render, so a plain re-render is enough (re-injecting the page would close this panel)
	const apply = (p: Promise<unknown>) => p.then(onChange);

	const add = () => {
		const n = name.trim();
		const t = template.trim();
		if (!n) return setMessage('Give the link a name.');
		if (!TOKEN_PATTERN.test(t)) return setMessage('Click a {token} above to put it in the URL.');
		apply(addPreset(n, t, true, appid)).then(() => {
			setName('');
			setTemplate('');
			setMessage(`Added “${n}”.`);
		});
	};

	const hasEmulator = shortcut && !!getRow(appid)?.installs.length;
	const [emuShow, setEmuShowState] = useState<PagePersist>(getEmuShow(appid));

	return (
		<div className="gpe-collapse-pad">
			<SubTitle>Library Name</SubTitle>
			<RenameRow appid={appid} />
			<div className="gpe-divider" style={{ margin: '14px 0' }} />
			{(shortcut ? !!getOverride(appid) : true) && (
				<>
					<SubTitle>Game Artwork</SubTitle>
					<ArtworkEditor appid={appid} real={shortcut ? (getOverride(appid) as number) : appid} native={!shortcut} />
					<div className="gpe-divider" style={{ margin: '14px 0' }} />
				</>
			)}

			{shortcut && (
				<>
					<SubTitle>Play Time</SubTitle>
					<PlaytimeRow appid={appid} />
					<div className="gpe-divider" style={{ margin: '14px 0' }} />
					<SubTitle>Game Version</SubTitle>
					<VersionRow appid={appid} />
					<div className="gpe-divider" style={{ margin: '14px 0' }} />
				</>
			)}
			<SubTitle>Logo</SubTitle>
			<LogoRow appid={appid} />
			<div className="gpe-divider" style={{ margin: '14px 0' }} />
			<SubTitle>Links</SubTitle>
			<LinksGrid appid={appid} displayName={displayName} columns={columns} />

			<div className="gpe-divider" style={{ margin: '14px 0' }} />
			<SubTitle>Links on this game</SubTitle>
			<div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
				{presets.map((p) => {
					const on = isPresetEnabledFor(appid, p);
					return (
						<button key={p.name} type="button" className={`gpe-toggle ${on ? 'on' : ''}`} onClick={() => apply(setPresetForGame(appid, p.name, !on))}>
							{p.name}
						</button>
					);
				})}
			</div>

			<div className="gpe-divider" style={{ margin: '14px 0' }} />
			<SubTitle>Add a Link</SubTitle>
			<div className="gpe-row" style={{ margin: 0 }}>
				<TextInput value={name} onChange={(e) => setName(e.target.value)} onClear={() => setName('')} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="Name" />
				<Btn variant="primary" onClick={add}>
					Add
				</Btn>
			</div>
			<div style={{ marginTop: 8 }}>
				<UrlTemplateField value={template} onChange={setTemplate} placeholder="Link" gameName={displayName} appid={getOverride(appid) ?? appid} />
			</div>
			<LinkPreview template={template} gameName={displayName} appid={getOverride(appid) ?? appid} />
			{message && <Muted style={{ marginTop: 4 }}>{message}</Muted>}

			{shortcut && getOverride(appid) && getAchievementsEnabled() && (
				<>
					<div className="gpe-divider" style={{ margin: '14px 0' }} />
					<SubTitle>Achievements</SubTitle>
					<div className="gpe-row" style={{ margin: '0 0 10px', justifyContent: 'space-between' }}>
						<span>Display Column</span>
						<Segmented
							label="Achievements column"
							options={ACH_COLUMN_OPTIONS}
							value={achColumn}
							onChange={(v) => {
								setAchievementColumn(v);
								setAchColumn(v);
								refreshAchievementsSection();
							}}
						/>
					</div>
					<AchievementLocator resolved={getOverride(appid) as number} shortcutAppid={appid} />
				</>
			)}

			<div className="gpe-divider" style={{ margin: '14px 0' }} />
			<SubTitle>Widgets on this page</SubTitle>
			<div className="gpe-row" style={{ margin: 0, justifyContent: 'space-between' }}>
				<span title="Keep folded widgets folded">Widget State Persistence</span>
				<Segmented<PagePersist>
					label="Widget state persistence"
					options={[
						{ data: 'default', label: `Default (${getCollapsePersist() ? 'On' : 'Off'})` },
						{ data: 'on', label: 'On' },
						{ data: 'off', label: 'Off' },
					]}
					value={persist}
					onChange={(v) => {
						setPagePersist(appid, v);
						setPersist(v);
					}}
				/>
			</div>
			<FeatureRow appid={appid} feature="fold" label="Foldable Widgets" />
				<FeatureRow appid={appid} feature="tidy" label="Tidy Button Row" />
				<FeatureRow appid={appid} feature="savemenu" label="Save-Location Menu" />
				{hasEmulator && (
				<div className="gpe-row" style={{ margin: '8px 0 0', justifyContent: 'space-between' }}>
					<span title="Always show the Emulator widget">Display Emulator Widget</span>
					<Segmented<PagePersist>
						label="Display emulator widget"
						options={[
							{ data: 'default', label: `Default (${getEmuShowDefault() ? 'On' : 'Off'})` },
							{ data: 'on', label: 'On' },
							{ data: 'off', label: 'Off' },
						]}
						value={emuShow}
						onChange={(v) => {
							setEmuShow(appid, v);
							setEmuShowState(v);
							window.dispatchEvent(new Event('gpe-emu-show'));
						}}
					/>
				</div>
			)}
		</div>
	);
}

export function LinksSection({ appid, displayName, columns }: { appid: number; displayName: string; columns: number }) {
	const [managing, setManaging] = useState(isPageSettingsOpen());
	const [everOpened, setEverOpened] = useState(isPageSettingsOpen());
	const hostRef = useRef<HTMLDivElement | null>(null);
	const [, bump] = useState(0);

	// the hamburger button, the Manage menu and Esc all go through pageSettingsStore
	useEffect(
		() =>
			subscribePageSettings(() => {
				const open = isPageSettingsOpen();
				if (open) setEverOpened(true);
				setManaging(open);
			}),
		[],
	);

	// Esc closes the settings (listener goes on the library window's document, not this module's)
	useEffect(() => {
		if (!managing) return undefined;
		const doc = getLibraryDocument();
		const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPageSettingsOpen(false);
		doc.addEventListener('keydown', onKey);
		return () => doc.removeEventListener('keydown', onKey);
	}, [managing]);

	// "Page Settings..." in the Manage menu
	useEffect(
		() =>
			onPageSettingsRequest(() => {
				setTimeout(() => hostRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' }), 120);
			}),
		[],
	);

	return (
		<div ref={hostRef}>
			{/* the Links widget makes room while the settings are open: its buttons are shown inside the panel, between the game match and the link list */}
			<Collapse open={!managing}>
				<Section title="Links" rightColumn>
					<LinksGrid appid={appid} displayName={displayName} columns={columns} />
				</Section>
			</Collapse>
			{everOpened && (
				<Collapse open={managing}>
					<div className="gpe-settings-section">
						<Section
							title="Page Settings"
							rightColumn
							headerRight={
								<button type="button" className="gpe-btn ghost" onClick={openPluginSettings}>
									All plugin settings ›
								</button>
							}
						>
							{isShortcutApp(appid) && (
								<div className="gpe-collapse-pad" style={{ paddingBottom: 4 }}>
									<SubTitle>Game match</SubTitle>
									<MatchEditor appid={appid} displayName={displayName} />
									<div className="gpe-divider" style={{ margin: '14px 0 0' }} />
								</div>
							)}
							<ManagePanel appid={appid} displayName={displayName} columns={columns} onChange={() => bump((n) => n + 1)} />
						</Section>
					</div>
				</Collapse>
			)}
		</div>
	);
}
