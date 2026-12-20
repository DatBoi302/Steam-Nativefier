import { useState } from 'react';
import { getLogoBox, setLogoBox } from './logoPosition';
import { openLogoEditor } from './logoEditor';
import { getSectionClasses } from './dom';
import { getOverride, isShortcutApp } from './matchStore';
import { makeLinkHandlers } from './openLink';
import { getRow } from './emulators';
import { getCollapsePersist, getEmuShow, getEmuShowDefault, getFeatureOverride, getOwnLogo, getPagePersist, scopeApplies, setEmuShow, setFeatureOverride, setPagePersist, type PagePersist, type ScopeFeature } from './prefs';
import { refreshCurrentPage } from './pageWatcher';
import { addPreset, getLinksForApp, getPresetCache, isPresetEnabledFor, presetLabel, readLink, setPresetForGame, TOKEN_PATTERN } from './presetStore';
import { Fold, Btn, LinkPreview, Muted, Section, Switch, TextInput, UrlTemplateField } from './ui';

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

export function openPluginSettings() {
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

export function LinksGrid({ appid, displayName, columns }: { appid: number; displayName: string; columns: number }) {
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

/** One per-game setting as a switch: it shows the global default and says "As in settings" until the game gets its own choice, which Reset takes back. */
export function GameSwitch({ label, value, dflt, onSet }: { label: string; value: PagePersist; dflt: boolean; onSet: (v: PagePersist) => void }) {
	const on = value === 'default' ? dflt : value === 'on';
	return (
		<div className="gm-sw">
			<span>{label}</span>
			{value === 'default' ? (
				<small>As in settings</small>
			) : (
				<button type="button" className="gm-rst" onClick={() => onSet('default')}>
					Reset
				</button>
			)}
			<Switch label={label} checked={on} onChange={(v) => onSet(v === dflt ? 'default' : v ? 'on' : 'off')} />
		</div>
	);
}

function FeatureSwitch({ appid, feature, label }: { appid: number; feature: ScopeFeature; label: string }) {
	const [v, setV] = useState(getFeatureOverride(appid, feature));
	return (
		<GameSwitch
			label={label}
			value={v}
			dflt={scopeApplies(feature, isShortcutApp(appid))}
			onSet={(x) => {
				setFeatureOverride(appid, feature, x);
				setV(x);
				refreshCurrentPage();
			}}
		/>
	);
}

/** "Adjust Logo" / "Reset Logo" (and a note when the page has no logo): the buttons only, to sit in a row of other buttons. */
export function LogoButtons({ appid }: { appid: number }) {
	const [custom, setCustom] = useState(!!getLogoBox(appid));
	const [msg, setMsg] = useState('');
	if (!getOwnLogo()) return <Muted>To move the logo, right-click it on the page and choose Steam’s own item.</Muted>;
	return (
		<>
			<Btn
				onClick={() => {
					void openLogoEditor(appid).then((ok) => {
						setMsg(ok ? '' : 'This page has no logo to move.');
						if (ok) setTimeout(() => setCustom(!!getLogoBox(appid)), 400);
					});
				}}
			>
				Move logo
			</Btn>
			<Btn
				disabled={!custom}
				onClick={() => {
					setLogoBox(appid, null);
					setCustom(false);
				}}
				title={custom ? undefined : 'Already in Steam’s own position'}
			>
				Reset logo position
			</Btn>
			{msg && <Muted style={{ flexBasis: '100%' }}>{msg}</Muted>}
		</>
	);
}

export type MenuPart = 'links' | 'widgets';
export function ManagePanel({ appid, displayName, part, onChange }: { appid: number; displayName: string; part: MenuPart; onChange: () => void }) {
	const [name, setName] = useState('');
	const [adding, setAdding] = useState(false);
	const [template, setTemplate] = useState('');
	const [message, setMessage] = useState('');
	const presets = getPresetCache();
	const shortcut = isShortcutApp(appid);
	const [persist, setPersist] = useState<PagePersist>(getPagePersist(appid));

	// presets are read fresh on every render, so a plain re-render is enough (re-injecting the page would close this panel)
	const apply = (p: Promise<unknown>) => p.then(onChange);

	const add = () => {
		const n = name.trim();
		const t = readLink(template);
		if (!n) return setMessage('Give the link a name.');
		if (!t) return setMessage('That is not a web address. Paste one like https://example.com/page.');
		// a plain address is about this game (a manual, a map); one with a {token} is filled in for every game
		const everyGame = TOKEN_PATTERN.test(t);
		if (!everyGame && getPresetCache().some((p) => p.name.toLowerCase() === n.toLowerCase())) return setMessage(`There is already a link called “${n}”. Give this one another name.`);
		apply(addPreset(n, t, everyGame, appid)).then(() => {
			setName('');
			setTemplate('');
			setMessage(everyGame ? `Added “${n}” to every game.` : `Added “${n}” to this game.`);
		});
	};

	const hasEmulator = shortcut && !!getRow(appid)?.installs.length;
	const [emuShow, setEmuShowState] = useState<PagePersist>(getEmuShow(appid));

	return (
		<div className="gpe-collapse-pad gm-old">
			{part === 'links' && (
				<>
					<div className="gm-lead">
						<p className="gm-mut">Click to show or hide. Watch the Links box below.</p>
						<button type="button" className="gm-btn2" aria-expanded={adding} onClick={() => setAdding((x) => !x)}>
							{adding ? 'Cancel' : 'Add a link'}
						</button>
					</div>
					<div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
						{presets.map((p) => {
							const on = isPresetEnabledFor(appid, p);
							return (
								<button key={p.name} type="button" className={`gm-chip${on ? ' on' : ''}`} aria-pressed={on} onClick={() => apply(setPresetForGame(appid, p.name, !on))}>
									{on ? '✓ ' : ''}
									{presetLabel(p.name)}
								</button>
							);
						})}
					</div>
					<Fold>
						{adding && (
							<div style={{ marginTop: 8 }}>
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
							</div>
						)}
					</Fold>
				</>
			)}
			{part === 'widgets' && (
				<>
					<FeatureSwitch appid={appid} feature="fold" label="Foldable widgets" />
					<GameSwitch
						label="Remember folded widgets"
						value={persist}
						dflt={getCollapsePersist()}
						onSet={(v) => {
							setPagePersist(appid, v);
							setPersist(v);
						}}
					/>
					<FeatureSwitch appid={appid} feature="tidy" label="Tidy page buttons" />
					<FeatureSwitch appid={appid} feature="savemenu" label="Save location in the menu" />
					{hasEmulator && (
						<GameSwitch
							label="Emulator widget on the page"
							value={emuShow}
							dflt={getEmuShowDefault()}
							onSet={(v) => {
								setEmuShow(appid, v);
								setEmuShowState(v);
								window.dispatchEvent(new Event('gpe-emu-show'));
							}}
						/>
					)}
				</>
			)}
		</div>
	);
}

/** The Links box on the page. The page menu (pageMenu.tsx) is its own row under the tabs now; nothing here folds away for it. */
export function LinksSection({ appid, displayName, columns }: { appid: number; displayName: string; columns: number }) {
	return (
		<Section title="Links" rightColumn>
			<LinksGrid appid={appid} displayName={displayName} columns={columns} />
		</Section>
	);
}
