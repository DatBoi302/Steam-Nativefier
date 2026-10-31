import { useState } from 'react';
import { clearBrowserHistory } from './browserHistory';
import { FreeGamesRows } from './freeGamesPanel';
import { EngineChips } from './launchChips';
import { collectionChoices, pauseAllDownloads, resumeAllDownloads } from './libraryTools';
import { applyMenuItems } from './menuItems';
import {
	getAutoAcceptArgs,
	getBrowserHistory,
	getBrowserHistoryClick,
	getBrowserHistoryKeep,
	getDevRestartMenu,
	getDownloadMenu,
	getLaunchGlobal,
	getLaunchGlobalScope,
	getRandomFrom,
	getRandomMenu,
	getSteamMenuItems,
	getStoreMenuLinks,
	getValveInternal,
	setAutoAcceptArgs,
	setBrowserHistory,
	setBrowserHistoryClick,
	setBrowserHistoryKeep,
	setDevRestartMenu,
	setDownloadMenu,
	setLaunchGlobal,
	setLaunchGlobalScope,
	setRandomFrom,
	setRandomMenu,
	setSteamMenuItems,
	setStoreMenuLinks,
	setValveInternal,
	type LaunchScope,
} from './prefs';
import { SectionTitle, SettingRow } from './settings';
import { setValveFlags } from './steamTweaks';
import { Btn, Segmented, Select, Switch, TextInput } from './ui';

/**
 * Settings -> Steam: things that change Steam's own client rather than a game's page: extra entries in its menus, launch options for every
 * game, the library menu, free games, the browser history and a developer switch. Each piece lives in its own module.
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
	const [histClick, setHistClick] = useState(getBrowserHistoryClick());
	const [random, setRandom] = useState(getRandomMenu());
	const [randomFrom, setRandomFromState] = useState(getRandomFrom());
	const [dlMenu, setDlMenu] = useState(getDownloadMenu());
	return (
		<div>
			<SectionTitle hint="Entries added to Steam’s own menus. They follow your skin.">Steam Menus</SectionTitle>
			<SettingRow label="Plugins, Themes and Free Games in the Store Menu" description="Three extra entries in the Store tab’s drop-down.">
				<Switch
					label="Extra entries in the store menu"
					checked={storeMenu}
					onChange={(v) => {
						setStoreMenuLinks(v);
						setStoreMenu(v);
						applyMenuItems();
					}}
				/>
			</SettingRow>
			<SettingRow label="Restart and Reload in the Steam Menu" description="“Restart Steam” and “Reload UI” above “Exit”.">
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
			<SettingRow label="Restart in Developer Mode" description="Closes Steam and starts it again with -dev. Untested: if Steam stays closed, start it yourself.">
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

			<SectionTitle hint="Text Steam adds after a game’s exe.">Launch Options for Every Game</SectionTitle>
			<SettingRow label="Options Added to Every Game" description="Added while a game launches, removed afterwards. A game can opt out in its Page Settings.">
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
			<div style={{ padding: '0 0 8px' }}>
				<EngineChips
					value={launch}
					onChange={(next) => {
						setLaunch(next);
						setLaunchGlobal(next);
					}}
					label="Add flags of"
				/>
			</div>
			<SettingRow label="Which Games" description="Non-Steam games, Steam games, or both.">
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
			<SettingRow label="Accept the Custom Arguments Question" description="Presses “Continue” when Steam asks about launching with custom arguments.">
				<Switch
					label="Accept the custom arguments question"
					checked={accept}
					onChange={(v) => {
						setAutoAcceptArgs(v);
						setAccept(v);
					}}
				/>
			</SettingRow>

			<SectionTitle hint="Entries in the Library tab’s drop-down.">Library Menu</SectionTitle>
			<SettingRow label="Random Game" description="Opens the page of a random installed game.">
				<Switch
					label="Random game in the library menu"
					checked={random}
					onChange={(v) => {
						setRandomMenu(v);
						setRandom(v);
						applyMenuItems();
					}}
				/>
			</SettingRow>
			<SettingRow label="Random Game Comes From" description="All installed games, or one collection.">
				<div style={{ width: 240 }}>
					<Select<string>
						label="Pick from"
						options={[{ data: '', label: 'All installed games' }, ...collectionChoices().map((c) => ({ data: c.id, label: c.name }))]}
						value={randomFrom}
						onChange={(v) => {
							setRandomFrom(v);
							setRandomFromState(v);
						}}
					/>
				</div>
			</SettingRow>
			<SettingRow label="Pause and Resume Downloads" description="Two entries that pause or resume every download.">
				<Btn onClick={pauseAllDownloads}>Pause All</Btn>
				<Btn onClick={resumeAllDownloads}>Resume All</Btn>
				<Switch
					label="Pause and resume downloads in the library menu"
					checked={dlMenu}
					onChange={(v) => {
						setDownloadMenu(v);
						setDlMenu(v);
						applyMenuItems();
					}}
				/>
			</SettingRow>

			<SectionTitle hint="Games the store gives away for a while. They stay yours once added.">Free Games</SectionTitle>
			<FreeGamesRows />

			<SectionTitle hint="Steam’s own browser: the store and the community.">Browser</SectionTitle>
			<SettingRow label="Browser History" description="Left-click the address at the top of a store page to copy its link, right-click to see the last 20 pages. Ctrl+Shift+H shows them too (for themes that hide the address).">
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
			<SettingRow label="Left Click On The Address" description="What a left click does; the right click does the other one.">
				<Segmented<'copy' | 'menu'>
					label="Left click on the address"
					options={[
						{ data: 'copy', label: 'Copy link' },
						{ data: 'menu', label: 'Show history' },
					]}
					value={histClick}
					onChange={(v) => {
						setBrowserHistoryClick(v);
						setHistClick(v);
					}}
				/>
			</SettingRow>
			<SettingRow label="Keep History After Steam Restarts" description="The 20 newest pages. Off: the list starts empty each time.">
				<Switch
					label="Keep history after Steam restarts"
					checked={keep}
					onChange={(v) => {
						setBrowserHistoryKeep(v);
						setKeep(v);
					}}
				/>
			</SettingRow>

			<SectionTitle>Developer</SectionTitle>
			<SettingRow label="Valve Internal Menu" description="Shows Steam’s hidden developer menu. Turning it off needs “Reload UI”.">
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
