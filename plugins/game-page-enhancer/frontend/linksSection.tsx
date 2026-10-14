import { useEffect, useRef, useState } from 'react';
import { AchievementLocator } from './achievementLocator';
import { ArtworkEditor } from './artworkPanel';
import { getLibraryDocument, getSectionClasses } from './dom';
import { getOverride, isShortcutApp } from './matchStore';
import { MatchEditor } from './matchPanel';
import { makeLinkHandlers } from './openLink';
import { onPageSettingsRequest } from './pageSettingsStore';
import { getAchievementColumn, getAchievementsEnabled, getCollapsePersist, getPagePersist, setAchievementColumn, setPagePersist, type AchievementColumn, type PagePersist } from './prefs';
import { refreshAchievementsSection } from './libraryLinks';
import { addPreset, getLinksForApp, getPresetCache, isPresetEnabledFor, setPresetForGame, TOKEN_PATTERN } from './presetStore';
import { Btn, Collapse, GearIcon, LinkPreview, Muted, Section, Segmented, TextInput, UrlTemplateField } from './ui';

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

function ManagePanel({ appid, displayName, onChange }: { appid: number; displayName: string; onChange: () => void }) {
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

	return (
		<div className="gpe-collapse-pad">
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
			<SubTitle>Widgets on this page</SubTitle>
			<div className="gpe-row" style={{ margin: 0, justifyContent: 'space-between' }}>
				<span title="Whether the widgets you fold on this page stay folded the next time you open it">Widget State Persistence</span>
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

			{(shortcut ? !!getOverride(appid) : true) && (
				<>
					<div className="gpe-divider" style={{ margin: '14px 0' }} />
					<SubTitle>Game Artwork</SubTitle>
					<ArtworkEditor appid={appid} real={shortcut ? (getOverride(appid) as number) : appid} native={!shortcut} />
				</>
			)}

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
		</div>
	);
}

export function LinksSection({ appid, displayName, columns }: { appid: number; displayName: string; columns: number }) {
	const c = getSectionClasses();
	const [managing, setManaging] = useState(false);
	const [everOpened, setEverOpened] = useState(false);
	const hostRef = useRef<HTMLDivElement | null>(null);
	const [, bump] = useState(0);
	const links = getLinksForApp(appid, displayName);

	// Esc closes the settings (listener goes on the library window's document, not this module's)
	useEffect(() => {
		if (!managing) return undefined;
		const doc = getLibraryDocument();
		const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setManaging(false);
		doc.addEventListener('keydown', onKey);
		return () => doc.removeEventListener('keydown', onKey);
	}, [managing]);

	// "Page Settings..." in the Manage menu
	useEffect(
		() =>
			onPageSettingsRequest(() => {
				setEverOpened(true);
				setManaging(true);
				setTimeout(() => hostRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' }), 120);
			}),
		[],
	);

	return (
		<div ref={hostRef}>
			<Section
				title="Links"
				rightColumn
				headerRight={
					<button
						type="button"
						className={`gpe-gear ${managing ? 'open' : ''}`}
						title="Page settings: links, widgets, artwork and more for this game"
						aria-label="Page settings"
						aria-expanded={managing}
						onClick={() => {
							setEverOpened(true);
							setManaging((m) => !m);
						}}
					>
						<GearIcon />
					</button>
				}
			>
				{links.length === 0 ? (
					<Muted>No links enabled for this game.</Muted>
				) : (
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
				)}
			</Section>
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
							<ManagePanel appid={appid} displayName={displayName} onChange={() => bump((n) => n + 1)} />
						</Section>
					</div>
				</Collapse>
			)}
		</div>
	);
}
