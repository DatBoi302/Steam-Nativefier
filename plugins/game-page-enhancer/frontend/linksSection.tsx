import { useEffect, useRef, useState } from 'react';
import { getLogoBox, setLogoBox } from './logoPosition';
import { openLogoEditor } from './logoEditor';
import { openHeroEditor } from './heroEditor';
import { getHeroPos, setHeroPos } from './heroPosition';
import { getSectionClasses } from './dom';
import { applyTheme, checkFaint } from './themeColors';
import { getOverride, isShortcutApp } from './matchStore';
import { forgetAbout } from './aboutStore';
import { refreshSocial } from './libraryLinks';
import { LinkIcon } from './linkIcon';
import { makeLinkHandlers } from './openLink';
import { getRow } from './emulators';
import { getCollapsePersist, getEmuShow, getEmuShowDefault, getFeatureOverride, getNonSteamWidgets, getOwnLogo, getPagePersist, scopeApplies, setEmuShow, setFeatureOverride, setPagePersist, type PagePersist, type ScopeFeature } from './prefs';
import { refreshCurrentPage } from './pageWatcher';
import { breaks } from './diag/breaks';
import { Grow, useSlider } from './motion';
import { tidyNow } from './pageButtons';
import { applyFold } from './widgetCollapse';
import { Sym, type SymbolName } from './symbols';
import { getLinksForApp, getPresetCache, isPresetEnabledFor, needsMatch, prepareLinks, presetLabel, setPresetForGame } from './presetStore';
import { Btn, Muted, Section } from './ui';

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

/**
 * A theme that gives the links row buttons but has never heard of our Links box left it with bare words and Steam's blue-grey square under the
 * mouse (SpaceTheme, Glass Dusk). There the box takes the theme's button look; where the theme dresses it itself nothing is touched.
 */
function dressLinks(grid: HTMLElement) {
	if (breaks.barelinks || !bareLinks(grid)) return;
	const row = grid.ownerDocument.querySelector('[data-gpe-links] [role="link"]');
	grid.dataset.dress = row && [row, row.parentElement, row.firstElementChild].some(painted) ? 'full' : 'hover';
	// the small page in the settings copies the links: read once more when they are dressed and their colours have faded in
	if (grid.dataset.dress === 'full') setTimeout(() => grid.isConnected && applyTheme(grid.ownerDocument, true), 400);
}

const painted = (e: Element | null): boolean => {
	const c = e?.ownerDocument.defaultView?.getComputedStyle(e);
	const clear = (v: string) => /^rgba\(.*, 0\)$|transparent/.test(v);
	return !!c && (c.backgroundImage !== 'none' || !clear(c.backgroundColor) || (parseFloat(c.borderTopWidth) > 0 && !clear(c.borderTopColor)) || c.boxShadow !== 'none');
};

/** No fill, edge or shadow on a link of the box. Asked with our own look off. */
export function bareLinks(grid: HTMLElement): boolean {
	const was = grid.dataset.dress;
	delete grid.dataset.dress;
	const cell = grid.querySelector('.gpe-cell');
	const bare = !!cell && ![cell, ...Array.from(cell.querySelectorAll('div'))].some(painted);
	if (was) grid.dataset.dress = was;
	return bare;
}

export function LinksGrid({ appid, displayName, columns }: { appid: number; displayName: string; columns: number }) {
	const c = getSectionClasses();
	const [drawn, again] = useState(0);
	useEffect(() => {
		const on = (): void => void prepareLinks(appid, displayName).then(() => (breaks.replay ? undefined : again((n) => n + 1)));
		window.addEventListener('gpe-links', on);
		return () => window.removeEventListener('gpe-links', on);
	}, [appid, displayName]);
	const grid = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const t = setTimeout(() => grid.current && (dressLinks(grid.current), checkFaint(grid.current.ownerDocument)), 60);
		return () => clearTimeout(t);
	}, [appid]);
	const links = getLinksForApp(appid, displayName);
	if (links.length === 0) return <Muted>No links enabled for this game.</Muted>;
	return (
		<div ref={grid} className={`gpe-grid${drawn ? ' live' : ''}`} style={{ ['--gpe-cols' as string]: String(columns) }}>
			{links.map((l) => (
				<div key={l.label} className="gpe-cell">
					<div className={`${c.Anchor} Panel`} role="link" tabIndex={0} style={{ display: 'block' }} {...makeLinkHandlers(l)}>
						<div className={c.Link}>
							<span className={c.Text}>
								{(l.file ?? l.from) && <LinkIcon link={(l.file ?? l.from)!} />}
								{l.label}
							</span>
						</div>
					</div>
				</div>
			))}
		</div>
	);
}

/** The three states of a per-game setting, by sign and colour: grey minus = nothing set here, green tick = on, red cross = off. */
const STATES: [PagePersist, string, SymbolName][] = [
	['default', 'Global default', 'dash'],
	['on', 'On for this game', 'check'],
	['off', 'Off for this game', 'x'],
];
const StateSign = ({ k }: { k: PagePersist }) => <Sym name={STATES.find((x) => x[0] === k)![2]} size={15} />;

/** One per-game setting: it follows the global default, or is fixed on or off for this game. */
export function GameSwitch({ label, value, dflt, onSet }: { label: string; value: PagePersist; dflt: boolean; onSet: (v: PagePersist) => void }) {
	const { box, bar } = useSlider(undefined, false, true);
	const keys = STATES.map((x) => x[0]);
	const arrow = (e: React.KeyboardEvent) => {
		const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
		const next = keys[keys.indexOf(value) + step];
		if (!step || !next) return;
		e.preventDefault();
		onSet(next);
		(box.current?.querySelector(`[data-k=${next}]`) as HTMLElement | null)?.focus();
	};
	return (
		<div className="gm-tri">
			<span>{label}</span>
			<span ref={box} role="radiogroup" aria-label={label} onKeyDown={arrow}>
				<i ref={bar} data-k={value} />
				{STATES.map(([k, text]) => {
					const tip = k === 'default' ? `${text}: ${dflt ? 'on' : 'off'} now` : text;
					const on = value === k && !breaks.tri;
					return (
						<button key={k} type="button" role="radio" aria-checked={on} aria-label={tip} tabIndex={value === k ? 0 : -1} data-k={k} className={on ? 'on' : ''} onClick={() => value !== k && onSet(k)}>
							<StateSign k={k} />
						</button>
					);
				})}
			</span>
		</div>
	);
}

/** What a change needs: only its own part of the page. Playing the whole page again (refreshCurrentPage) flashes. */
const APPLY: Partial<Record<ScopeFeature, (appid: number) => void>> = { fold: applyFold, tidy: tidyNow, about: forgetAbout, activity: () => refreshSocial(), friends: () => refreshSocial() };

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
				if (breaks.replay) refreshCurrentPage();
				else APPLY[feature]?.(appid);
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
				Move Logo
			</Btn>
			{custom && (
				<Btn
					onClick={() => {
						setLogoBox(appid, null);
						setCustom(false);
					}}
				>
					Reset logo position
				</Btn>
			)}
			{msg && <Muted style={{ flexBasis: '100%' }}>{msg}</Muted>}
		</>
	);
}

/** "Move Header" / "Reset header position": which part of the header picture shows. */
export function HeroButtons({ appid }: { appid: number }) {
	const [custom, setCustom] = useState(!!getHeroPos(appid));
	const [none, setNone] = useState(false);
	useEffect(() => {
		const on = () => setCustom(!!getHeroPos(appid));
		window.addEventListener('gpe-hero-changed', on);
		return () => window.removeEventListener('gpe-hero-changed', on);
	}, [appid]);
	return (
		<>
			<Btn onClick={() => setNone(!openHeroEditor(appid))}>Move Header</Btn>
			{custom && <Btn onClick={() => setHeroPos(appid, null)}>Reset header position</Btn>}
			{none && <Muted style={{ flexBasis: '100%' }}>This page has no header picture to move.</Muted>}
		</>
	);
}

export type MenuPart = 'links' | 'widgets';
export function ManagePanel({ appid, part, onChange }: { appid: number; part: MenuPart; onChange: () => void }) {
	const presets = getPresetCache();
	const shortcut = isShortcutApp(appid);
	const [persist, setPersist] = useState<PagePersist>(getPagePersist(appid));

	// presets are read fresh on every render, so a plain re-render is enough (re-injecting the page would close this panel)
	const apply = (p: Promise<unknown>) => p.then(onChange);

	const hasEmulator = shortcut && !!getRow(appid)?.installs.length;
	const [emuShow, setEmuShowState] = useState<PagePersist>(getEmuShow(appid));

	return (
		<div className="gpe-collapse-pad gm-old">
			{part === 'links' && (
				<>
					<div className="gm-links">
						{presets.map((p) => {
							const none = needsMatch(appid, p.url_template); // it cannot be on this page, whatever is chosen
							const on = !none && isPresetEnabledFor(appid, p);
							return (
								<button key={p.name} type="button" className={`gm-chip${on ? ' on' : ''}${none ? ' none' : ''}`} aria-disabled={none || undefined} title={none ? 'Needs a Steam match, and this game has none' : undefined} aria-pressed={on} onClick={() => !none && void apply(setPresetForGame(appid, p.name, !on))}>
									{presetLabel(p.name)}
								</button>
							);
						})}
					</div>
				</>
			)}
			{part === 'widgets' && (
				<>
					<div className="gm-tris">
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
					{shortcut && !!getOverride(appid) && getNonSteamWidgets() && (
						<>
							<FeatureSwitch appid={appid} feature="activity" label="Activity" />
							<FeatureSwitch appid={appid} feature="friends" label="Friends who play" />
						</>
					)}
					<FeatureSwitch appid={appid} feature="about" label="About starts open" />
					<FeatureSwitch appid={appid} feature="tidy" label="Tidy page buttons" />
					<FeatureSwitch appid={appid} feature="savemenu" label="Save location in the menu" />
					{hasEmulator && (
						<GameSwitch
							label="Steam emulator box"
							value={emuShow}
							dflt={getEmuShowDefault()}
							onSet={(v) => {
								setEmuShow(appid, v);
								setEmuShowState(v);
								window.dispatchEvent(new Event('gpe-emu-show'));
							}}
						/>
					)}
					</div>
				</>
			)}
		</div>
	);
}

/** The Links box on the page. The page menu (pageMenu.tsx) is its own row under the tabs now; nothing here folds away for it. */
export function LinksSection({ appid, displayName, columns }: { appid: number; displayName: string; columns: number }) {
	return (
		<Section title="Links" rightColumn>
			<Grow>
				<LinksGrid appid={appid} displayName={displayName} columns={columns} />
			</Grow>
		</Section>
	);
}
