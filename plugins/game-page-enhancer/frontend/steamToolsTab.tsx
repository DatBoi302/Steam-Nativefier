import { useState } from 'react';
import { applyMenuItems } from './menuItems';
import { getLaunchGlobal, getLaunchGlobalScope, getSteamMenuItems, getStoreMenuLinks, getValveInternal, setLaunchGlobal, setLaunchGlobalScope, setSteamMenuItems, setStoreMenuLinks, setValveInternal, type LaunchScope } from './prefs';
import { SectionTitle, SettingRow } from './settings';
import { setValveFlags } from './steamTweaks';
import { Segmented, Switch, TextInput } from './ui';

/**
 * Settings -> Steam: things that change Steam's own client rather than a game's page: extra entries in its menus, developer flags, launch
 * options for every game, browser history, library behaviour, downloads and the free games. Each piece lives in its own module.
 */

export function SteamToolsTab() {
	const [storeMenu, setStoreMenu] = useState(getStoreMenuLinks());
	const [steamMenu, setSteamMenu] = useState(getSteamMenuItems());
	const [valve, setValve] = useState(getValveInternal());
	const [launch, setLaunch] = useState(getLaunchGlobal());
	const [scope, setScope] = useState<LaunchScope>(getLaunchGlobalScope());
	return (
		<div>
			<SectionTitle hint="Entries this plugin adds to Steam’s own menus. They look like the rest of the menu and follow your skin.">Steam Menus</SectionTitle>
			<SettingRow
				label="Plugins and Themes in the Store Menu"
				description="Adds “Plugins” and “Themes” to the Store tab’s drop-down: they open Millennium’s plugin and theme directory (steambrew.app) in Steam’s store view. The same two entries the “Millennium Pages Integration” plugin adds, so that one can stay off."
			>
				<Switch
					label="Plugins and themes in the store menu"
					checked={storeMenu}
					onChange={(v) => {
						setStoreMenuLinks(v);
						setStoreMenu(v);
						applyMenuItems();
					}}
				/>
			</SettingRow>
			<SettingRow
				label="Restart and Reload in the Steam Menu"
				description="Adds “Restart Steam”, “Reload UI” and “Restart Steam in Developer Mode” above “Exit” in the Steam menu (top left). The same entries the “Easy Restart / Reload” plugin adds, so that one can stay off. The developer-mode restart closes Steam and starts it again with -dev, which Millennium needs for debugging."
			>
				<Switch
					label="Restart and reload in the Steam menu"
					checked={steamMenu}
					onChange={(v) => {
						setSteamMenuItems(v);
						setSteamMenu(v);
						applyMenuItems();
					}}
				/>
			</SettingRow>
			<SectionTitle hint="Text Steam adds after a game’s exe, for every game.">Launch Options for Every Game</SectionTitle>
			<SettingRow
				label="Options Added to Every Game"
				description="Added to a game’s own launch options while it launches, and taken off again afterwards, so a game’s Properties never show it. Words before %command% wrap the game, words after it are arguments; words a game already has are not added twice. A game can opt out in its Page Settings > Launch Options."
			>
				<div style={{ width: 340 }}>
					<TextInput
						value={launch}
						placeholder="None"
						spellCheck={false}
						onChange={(e) => setLaunch(e.target.value)}
						onBlur={() => setLaunchGlobal(launch)}
						onKeyDown={(e) => {
							if (e.key === 'Enter') setLaunchGlobal(launch);
						}}
						onClear={() => {
							setLaunch('');
							setLaunchGlobal('');
						}}
					/>
				</div>
			</SettingRow>
			<SettingRow label="Which Games" description="Games added to Steam by hand (non-Steam) and games bought on Steam are told apart.">
				<Segmented<LaunchScope>
					label="Which games get the options"
					options={[
						{ data: 'all', label: 'All' },
						{ data: 'nonsteam', label: 'Non-Steam' },
						{ data: 'steam', label: 'Steam' },
					]}
					value={scope}
					onChange={(v) => {
						setLaunchGlobalScope(v);
						setScope(v);
					}}
				/>
			</SettingRow>
			<SectionTitle>Developer</SectionTitle>
			<SettingRow
				label="Valve Internal Menu"
				description="Turns on Steam’s hidden Valve Internal menu and developer entries (the two flags Steam keeps for its own staff). The same switch the “Valve Internal Enabler” plugin flips, so that one can stay off. Turning it off takes effect after “Reload UI”."
			>
				<Switch
					label="Valve internal menu"
					checked={valve}
					onChange={(v) => {
						setValveInternal(v);
						setValve(v);
						setValveFlags(v);
					}}
				/>
			</SettingRow>
		</div>
	);
}
