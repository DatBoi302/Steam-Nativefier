import { useState } from 'react';
import { applyMenuItems } from './menuItems';
import { clearBrowserHistory } from './browserHistory';
import { FreeGamesRows } from './freeGamesPanel';
import { getDevRestartMenu, getDownloadMenu, getRandomFrom, getRandomMenu, setDevRestartMenu, setDownloadMenu, setRandomFrom, setRandomMenu } from './prefs';
import { pauseAllDownloads, resumeAllDownloads } from './libraryTools';
import { applyMenuItems as refreshMenus } from './menuItems';
import { getBrowserHistory, getBrowserHistoryKeep, setBrowserHistory, setBrowserHistoryKeep, getAutoAcceptArgs, setAutoAcceptArgs, getLaunchGlobal, getLaunchGlobalScope, getSteamMenuItems, getStoreMenuLinks, getValveInternal, setLaunchGlobal, setLaunchGlobalScope, setSteamMenuItems, setStoreMenuLinks, setValveInternal, type LaunchScope } from './prefs';
import { SectionTitle, SettingRow } from './settings';
import { collectionChoices } from './libraryTools';
import { setValveFlags } from './steamTweaks';
import { Btn, Segmented, Select, Switch, TextInput } from './ui';

/**
 * Settings -> Steam: things that change Steam's own client rather than a game's page: extra entries in its menus, developer flags, launch
 * options for every game, browser history, library behaviour, downloads and the free games. Each piece lives in its own module.
 */

export function SteamToolsTab() {
	const [storeMenu, setStoreMenu] = useState(getStoreMenuLinks());
	const [steamMenu, setSteamMenu] = useState(getSteamMenuItems());
	const [devRestart, setDevRestart] = useState(getDevRestartMenu());
	const [valve, setValve] = useState(getValveInternal());
	const [launch, setLaunch] = useState(getLaunchGlobal());
	const [scope, setScope] = useState<LaunchScope>(getLaunchGlobalScope());
	const [accept, setAccept] = useState(getAutoAcceptArgs());
	const [history, setHistory] = useState(getBrowserHistory());
	const [keep, setKeep] = useState(getBrowserHistoryKeep());
	const [random, setRandom] = useState(getRandomMenu());
	const [randomFrom, setRandomFromState] = useState(getRandomFrom());
	const [dlMenu, setDlMenu] = useState(getDownloadMenu());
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
				description="Adds “Restart Steam” and “Reload UI” above “Exit” in the Steam menu (top left). The same entries the “Easy Restart / Reload” plugin adds, so that one can stay off."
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
			<SettingRow
				label="Restart in Developer Mode in the Steam Menu"
				description="Adds “Restart Steam in Developer Mode” to the Steam menu: closes Steam and starts it again with -dev, which Millennium needs for debugging. Off until you have tried it: if the helper that starts Steam again is stopped when Steam closes, Steam stays closed and you start it yourself."
			>
				<Switch
					label="Restart in developer mode in the steam menu"
					checked={devRestart}
					onChange={(v) => {
						setDevRestartMenu(v);
						setDevRestart(v);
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
			<SettingRow
				label="Accept Custom Arguments by Itself"
				description="When a game is started with arguments from outside (a link such as steam://run/…//-flag, a shortcut), Steam asks “Launch Game with custom arguments” first. With this on, “Continue” is pressed for you. The same thing the “Auto Accept Custom Launch Arguments” plugin does, so that one can stay off."
			>
				<Switch
					label="Accept custom arguments by itself"
					checked={accept}
					onChange={(v) => {
						setAutoAcceptArgs(v);
						setAccept(v);
					}}
				/>
			</SettingRow>
			<SectionTitle hint="Entries in the Library tab’s drop-down and a few switches for the library.">Library</SectionTitle>
			<SettingRow
				label="Random Game in the Library Menu"
				description="Adds “Random Game” to the Library tab’s drop-down: it opens the page of a random installed game (not a hidden one). It only opens the page; starting the game is up to you."
			>
				<Select<string>
					label="Pick from"
					options={[{ data: '', label: 'All installed games' }, ...collectionChoices().map((c) => ({ data: c.id, label: c.name }))]}
					value={randomFrom}
					onChange={(v) => {
						setRandomFrom(v);
						setRandomFromState(v);
					}}
				/>
				<Switch
					label="Random game in the library menu"
					checked={random}
					onChange={(v) => {
						setRandomMenu(v);
						setRandom(v);
						refreshMenus();
					}}
				/>
			</SettingRow>
			<SettingRow
				label="Pause and Resume Downloads in the Library Menu"
				description="Adds “Pause Downloads” and “Resume Downloads” to the Library tab’s drop-down: Steam’s switch for every download at once."
			>
				<Btn onClick={pauseAllDownloads}>Pause All</Btn>
				<Btn onClick={resumeAllDownloads}>Resume All</Btn>
				<Switch
					label="Pause and resume downloads in the library menu"
					checked={dlMenu}
					onChange={(v) => {
						setDownloadMenu(v);
						setDlMenu(v);
						refreshMenus();
					}}
				/>
			</SettingRow>
			<SectionTitle hint="Games the store gives away for a while: they stay yours once added.">Free Games</SectionTitle>
			<FreeGamesRows />
			<SectionTitle hint="Steam’s own browser: the store, the community, anything opened with “Open in Steam”.">Browser</SectionTitle>
			<SettingRow
				label="Browser History"
				description="Remembers the pages you open in Steam’s browser. Click the address text at the top of a store or community page to see the last ones and go back to one. The same idea as the “Browser History” plugin, so that one can stay off."
			>
				<Btn onClick={() => clearBrowserHistory()}>Clear</Btn>
				<Switch
					label="Browser history"
					checked={history}
					onChange={(v) => {
						setBrowserHistory(v);
						setHistory(v);
					}}
				/>
			</SettingRow>
			<SettingRow label="Remember After Steam Restarts" description="Keeps the list when Steam closes (the 40 newest pages). Off: it starts empty each time.">
				<Switch
					label="Remember history after Steam restarts"
					checked={keep}
					onChange={(v) => {
						setBrowserHistoryKeep(v);
						setKeep(v);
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
