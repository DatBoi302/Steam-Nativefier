import type { Family } from './emulators';

/**
 * What the keys of the emulator files mean, for the editor: a friendly label, a one-line explanation, and how to edit it.
 * Unknown keys still show up (as text boxes). Some sections / keys are listed but not editable here: DLC lists and unlock switches,
 * hashes, depots and interface versions belong to whoever built the emulator pack.
 */

export type FieldType = 'bool' | 'text' | 'number' | 'language' | 'position' | 'choice' | 'readonly';
export type FieldMeta = {
	label: string;
	desc?: string;
	type: FieldType;
	/** `choice` only: [value, label] pairs. Up to 5 are drawn as a segmented row of chips, more as a dropdown. */
	opts?: Array<[string, string]>;
	/** Free text with a few usual answers, offered as chips under the box: a value, a [value, label] pair, or a `@token` the editor fills in
	 *  from the logged-in account / the emulator profile (see `suggestionsFor` in emulatorEditor.tsx). */
	sugg?: Array<string | [string, string]>;
};

const f = (label: string, type: FieldType, desc?: string, sugg?: FieldMeta['sugg']): FieldMeta => ({ label, type, desc, sugg });
const ch = (label: string, opts: Array<[string, string]>, desc?: string): FieldMeta => ({ label, type: 'choice', opts, desc });

const META: Record<string, FieldMeta> = {
	// gbe: user
	account_name: f('Player name', 'text', 'The name the game shows for you.', ['@myName', '@profileName', 'Player']),
	account_steamid: f('SteamID64', 'text', 'The 17-digit Steam ID the game sees. 7656119796… is the emulator’s default.', ['@mySteamId', ['76561197960287930', 'Stock ID']]),
	language: f('Language', 'language', 'Language the game starts in.'),
	ip_country: f('Country', 'text', 'Two-letter country code the game sees (US, DE, ...).', ['US', 'GB', 'DE', 'FR', 'JP']),
	saves_folder_name: f('Saves folder name', 'text', 'Folder under %AppData% that holds this game’s saves and achievements.', ['@profileSaves', 'GSE Saves', ['Goldberg SteamEmu Saves', 'Older builds']]),
	local_save_path: f('Local save path', 'text', 'Keep saves next to the game instead (a path relative to the DLL).', ['./saves']),
	// gbe: main
	new_app_ticket: f('New app ticket', 'bool'),
	gc_token: f('GC token', 'bool'),
	block_unknown_clients: f('Block unknown clients', 'bool'),
	steam_deck: f('Report as Steam Deck (old)', 'bool', 'Deprecated upstream: use “Steam hardware” instead.'),
	enable_account_avatar: f('Show account avatar', 'bool', 'Use steam_settings/account_avatar.jpg|png as your picture.'),
	enable_voice_chat: f('Voice chat', 'bool'),
	immediate_gameserver_stats: f('Immediate game-server stats', 'bool'),
	matchmaking_server_list_actual_type: f('Real server list type', 'bool'),
	matchmaking_server_details_via_source_query: f('Server details via source query', 'bool'),
	crash_printer_location: f('Crash log file', 'text'),
	disable_networking: f('Disable networking', 'bool', 'Turns every online function off.'),
	offline: f('Offline mode', 'bool'),
	listen_port: f('Listen port', 'number', 'UDP port for LAN play.', ['47584']),
	disable_lan_only: f('Allow internet (not LAN only)', 'bool'),
	disable_source_query: f('Disable server query', 'bool'),
	share_leaderboards_over_network: f('Share leaderboards', 'bool'),
	disable_lobby_creation: f('Disable lobby creation', 'bool'),
	download_steamhttp_requests: f('Real HTTP requests', 'bool'),
	disable_sharing_stats_with_gameserver: f('Don’t share stats with game servers', 'bool'),
	achievements_bypass: f('Achievements bypass', 'bool', 'Make every achievement call succeed without recording anything.'),
	steam_game_stats_reports_dir: f('Game stats reports folder', 'text'),
	enable_steam_preowned_ids: f('Pre-owned IDs', 'bool'),
	free_weekend: f('Free weekend', 'bool'),
	disable_steamoverlaygameid_env_var: f('Skip SteamOverlayGameId variable', 'bool'),
	force_steamhttp_success: f('Force HTTP success', 'bool'),
	allow_unknown_stats: f('Allow unknown stats', 'bool'),
	disable_leaderboards_create_unknown: f('No new leaderboards', 'bool', 'Don’t create leaderboards the game asks for that are not in leaderboards.txt.'),
	stat_achievement_progress_functionality: f('Achievement progress from stats', 'bool'),
	save_only_higher_stat_achievement_progress: f('Keep only higher progress', 'bool'),
	paginated_achievements_icons: f('Icons loaded per page', 'number'),
	lazy_load_achievements_icons: f('Load achievement icons lazily', 'bool'),
	record_playtime: f('Record playtime', 'bool'),
	// gbe: overlay
	enable_experimental_overlay: f('In-game overlay', 'bool', 'The Shift+Tab overlay with achievements and friends (needs the experimental build).'),
	hook_delay_sec: f('Overlay hook delay (s)', 'number'),
	renderer_detector_timeout_sec: f('Renderer detection timeout (s)', 'number'),
	disable_achievement_notification: f('Hide achievement popups', 'bool', 'Turn on when this plugin’s own Steam-style toast should be the only one.'),
	disable_achievement_progress: f('Hide achievement progress popups', 'bool'),
	disable_friend_notification: f('Hide friend popups', 'bool'),
	disable_warning_any: f('Hide all warnings', 'bool'),
	disable_warning_bad_appid: f('Hide bad-AppID warning', 'bool'),
	disable_warning_local_save: f('Hide local-save warning', 'bool'),
	upload_achievements_icons_to_gpu: f('Icons on the GPU', 'bool'),
	fps_averaging_window: f('FPS averaging window', 'number'),
	overlay_always_show_fps: f('Always show FPS', 'bool'),
	overlay_always_show_frametime: f('Always show frame time', 'bool'),
	overlay_always_show_playtime: f('Always show playtime', 'bool'),
	overlay_always_show_user_info: f('Always show user info', 'bool'),
	font_override: f('Font file', 'text'),
	font_size: f('Font size', 'number'),
	icon_size: f('Icon size', 'number'),
	notification_rounding: f('Popup corner rounding', 'number'),
	notification_animation: f('Popup animation (s)', 'number'),
	notification_margin_x: f('Popup margin X', 'number'),
	notification_margin_y: f('Popup margin Y', 'number'),
	notification_duration_achievement: f('Achievement popup time (s)', 'number'),
	notification_duration_progress: f('Progress popup time (s)', 'number'),
	notification_duration_chat: f('Chat popup time (s)', 'number'),
	notification_duration_invitation: f('Invitation popup time (s)', 'number'),
	posachievement: f('Achievement popup position', 'position'),
	posinvitation: f('Invitation popup position', 'position'),
	poschatmsg: f('Chat popup position', 'position'),
	achievement_unlock_datetime_format: f('Unlock date format', 'text', 'strftime codes, e.g. %Y/%m/%d - %H:%M:%S', [['%Y/%m/%d - %H:%M:%S', 'Year first'], ['%d/%m/%Y %H:%M', 'Day first'], ['%m/%d/%Y %I:%M %p', 'US']]),

	// gbe: added after the first catalogue (checked against the gbe_fork source)
	ticket: f('Auth ticket', 'text', 'Base64 auth ticket. Leave empty unless you have one: a wrong one stops the game from signing in.'),
	alt_steamid: f('Alternate SteamID64', 'text', 'Swapped in after “Calls before the swap”. Used by games with encrypted saves. Wrong values can lose saves.'),
	alt_steamid_count: f('Calls before the swap', 'number', 'After this many calls the game sees the alternate SteamID. 0 = never.'),
	steam_hardware_type: ch('Steam hardware', [['0', 'None'], ['1', 'Steam Deck'], ['2', 'Steam Machine'], ['3', 'Steam Frame']], 'The device the game thinks it runs on. Replaces “Report as Steam Deck”.'),
	steam_hardware_default_config: ch('Hardware preset', [['0', 'Automatic'], ['1', 'Low'], ['2', 'Medium'], ['3', 'High'], ['4', 'Max'], ['5', 'Steam Deck'], ['6', 'Steam Machine'], ['7', 'Steam Frame']], 'Graphics preset the game is told to use. Automatic follows the hardware type.'),
	is_under_proton: f('Pretend to run on Proton', 'bool'),
	pause_total_when_unfocused: f('Pause total playtime when unfocused', 'bool', 'Needs “Record playtime”.'),
	pause_session_when_unfocused: f('Pause session playtime when unfocused', 'bool', 'Needs “Record playtime”.'),
	use_32bit_inventory_item_ids: f('32-bit inventory item IDs', 'bool', 'Old Team Fortress 2 workaround.'),
	enable_screenshot: f('Overlay screenshots', 'bool', 'The screenshot hotkey and gallery of the overlay.'),
	show_button_user_info: f('Show button: user info', 'bool'),
	show_button_achievements: f('Show button: achievements', 'bool'),
	show_button_test_achievement: f('Show button: test achievement', 'bool'),
	show_button_copy_id: f('Show button: copy ID', 'bool'),
	show_button_screenshots: f('Show button: screenshots', 'bool'),
	show_button_history: f('Show button: notification history', 'bool'),
	show_button_settings: f('Show button: settings', 'bool'),
	show_checkbox_fps: f('Show checkbox: FPS', 'bool'),
	show_checkbox_frametime: f('Show checkbox: frame time', 'bool'),
	show_checkbox_playtime: f('Show checkbox: playtime', 'bool'),
	key_combo: f('Overlay hotkey', 'text', 'Keys joined with + (shift + tab, ctrl + alt + f1). Empty = shift + tab.', ['shift + tab', 'shift + f2', 'ctrl + alt + o']),
	screenshot_combo: f('Screenshot hotkey', 'text', 'Same format as the overlay hotkey. Empty = f12.', ['f12', 'f11', 'shift + f12']),
	font_override_achievement_title: f('Achievement title font file', 'text', 'A font file; a bare name is looked up in steam_settings/fonts.'),
	font_override_achievement_description: f('Achievement description font file', 'text', 'A font file; a bare name is looked up in steam_settings/fonts.'),
	font_size_fps: f('FPS font size', 'number', '0 = same as the main font size.'),
	font_size_achievement_title: f('Achievement title font size', 'number', '0 = same as the main font size.'),
	font_size_achievement_description: f('Achievement description font size', 'number', '0 = same as the main font size.'),
	font_achievement_title_bold: f('Bold achievement title', 'bool'),
	notification_duration_screenshot: f('Screenshot popup time (s)', 'number'),
	achievement_notification_delay: f('Delay between achievement popups (s)', 'number'),
	screenshot_datetime_format: f('Screenshot date format', 'text', 'strftime codes, up to 79 characters.', [['%Y-%m-%d_%H-%M-%S', 'Year first'], ['%d-%m-%Y_%H-%M-%S', 'Day first']]),
	show_notification_history: f('Show notification history', 'bool'),
	show_achievement_list: f('Show achievement list', 'bool'),
	unlocked_expanded: f('Unlocked achievements expanded', 'bool'),
	locked_expanded: f('Locked achievements expanded', 'bool'),
	show_playtime_in_user_info: f('Show playtime in user info', 'bool', 'Needs “Record playtime”.'),
	steam_input: f('Steam Input', 'bool', 'Also switched on by any file in steam_settings/controller.'),
	// gbe: app
	build_id: f('Build ID', 'number'),
	branch_name: f('Branch', 'text', undefined, ['public', 'beta']),
	is_beta_branch: f('Beta branch', 'bool'),
	steam_id_remote_storage: f('Remote storage SteamID', 'text'),
	create_default_dir: f('Create default save folder', 'bool'),
	create_specific_dirs: f('Create specific save folders', 'bool'),
	unlock_all: f('Unlock every DLC', 'bool', 'Every DLC the game asks about counts as owned.'),
	dlcunlockall: f('Unlock every DLC', 'bool', 'Every DLC the game asks about counts as owned.'),
	unlockalldlc: f('Unlock every DLC', 'bool', 'Every DLC the game asks about counts as owned.'),
	unlocklisteddlconly: f('Unlock listed DLC only', 'bool', 'Only the DLC in this file’s list counts as owned.'),
	autodlc: f('Detect DLC automatically', 'bool'),
	appid: f('App ID', 'text', 'The game’s Steam App ID. A wrong one breaks achievements and saves.', ['@realAppId']),
	fakeappid: f('Fake App ID', 'text', undefined, [['480', 'Spacewar (480)']]),
	realappid: f('Real App ID', 'text', undefined, ['@realAppId']),
	appname: f('Game name', 'text'),
	// single-file emulators
	username: f('Player name', 'text', undefined, ['@myName', '@profileName', 'Player']),
	playername: f('Player name', 'text', undefined, ['@myName', '@profileName', 'Player']),
	overlays: f('Overlay', 'bool'),
	lobbyenabled: f('Lobbies', 'bool'),
	blockconnection: f('Block connection', 'bool'),
	legacycallbacks: f('Legacy callbacks', 'bool'),
	selfprotect: f('Self protection', 'bool'),
	savetype: f('Save type', 'number'),
	accountid: f('Account ID', 'text', 'The 32-bit part of the Steam ID.', ['@myAccountId']),
	appbuildid: f('Build ID', 'number'),
	enablecontroller: f('Controller support', 'bool'),
	controllertype: f('Controller type', 'text'),
	gamerootdir: f('Game root folder', 'text'),
	userdatafolder: f('Save location', 'text', 'MyDocuments, AppData, or a folder.', ['MyDocuments', 'AppData']),
	installdir: f('Install folder', 'text'),
	purchaseunixtime: f('Purchase time', 'number'),
	emulateticket: f('Emulate ticket', 'bool'),
	extraprotection: f('Extra protection', 'bool'),
	photonintegration: f('Photon integration', 'bool'),
	steamremoteplay: f('Remote Play', 'bool'),
};

/** Keys that exist in the files but are not edited here (DLC unlocking, identity of the pack). */
const READONLY_KEYS = new Set<string>(); // nothing is locked away any more: DLC switches, IDs and the pack's own sections are all editable
/** Sections the editor leaves out completely (none: every section of every file is shown). */
const HIDDEN_SECTIONS = new Set<string>();
/** Sections listed as a count only (none). */
const COUNT_SECTIONS = new Set<string>();

export function isHiddenSection(sec: string): boolean {
	return HIDDEN_SECTIONS.has(sec.toLowerCase());
}
export function isCountSection(sec: string): boolean {
	return COUNT_SECTIONS.has(sec.toLowerCase());
}

export function fieldMeta(key: string, sec: string, value: string): FieldMeta {
	const lower = key.toLowerCase().replace(/[^a-z0-9_:]/g, '');
	if (lower === 'type' && /^app::controller$/i.test(sec)) return ch('Controller type', [['XBOX360', 'Xbox 360'], ['XBOXONE', 'Xbox One'], ['PS3', 'PlayStation 3'], ['PS4', 'PlayStation 4'], ['PS5', 'PlayStation 5'], ['SWITCH', 'Switch']]);
	if (READONLY_KEYS.has(lower)) return { label: key, type: 'readonly', desc: 'Set by the emulator; not editable here.' };
	const m = META[lower] ?? META[key.toLowerCase()];
	if (m) return m;
	if (/^(background|element|elementactive|elementhovered|notification|stats_background|stats_text)_[rgba]$/i.test(key)) return f(key.replace(/_/g, ' '), 'number', 'Colour channel, 0 to 1.');
	const pretty = key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
	return { label: pretty, type: /^(true|false)$/i.test(value) ? 'bool' : 'text' };
}

const GROUPS: Array<[RegExp, string]> = [
	[/^user::general$/i, 'Profile'],
	[/^user::saves$/i, 'Saves'],
	[/^main::connectivity$/i, 'Network'],
	[/^main::general$/i, 'General'],
	[/^main::misc$/i, 'Misc'],
	[/^main::stats$/i, 'Achievements'],
	[/^overlay::general$/i, 'Overlay'],
	[/^overlay::appearance$/i, 'Overlay look'],
	[/^app::general$/i, 'App'],
	[/^app::cloud_save/i, 'Cloud saves'],
	[/^(settings|gamesettings|main)$/i, 'Settings'],
	[/^misc$/i, 'Misc'],
	[/^cloudsavefolders$/i, 'Cloud saves'],
	[/^app::dlcs$/i, 'DLC'],
	[/^app::controller$/i, 'Controller'],
	[/^overlay::hotkeys$/i, 'Hotkeys'],
	[/^steam$/i, 'Steam'],
	[/^steam_wrapper$/i, 'Wrapper'],
	[/^steam_misc$/i, 'Misc'],
];

export function groupOf(sec: string): string {
	for (const [re, name] of GROUPS) if (re.test(sec)) return name;
	return sec || 'Other';
}

/** `true`/`false` files keep that spelling, the rest use 1 / 0. */
export function boolString(current: string, on: boolean): string {
	return /^(true|false)$/i.test(current) ? (on ? 'true' : 'false') : on ? '1' : '0';
}

export const isOn = (v: string) => /^(1|true|yes|on)$/i.test(v.trim());

export const POSITIONS = ['top_left', 'top_center', 'top_right', 'bot_left', 'bot_center', 'bot_right'];

export const familyNote = (family: Family): string =>
	family === 'gbe'
		? 'Settings live in steam_settings next to the game’s steam_api DLL.'
		: family === 'cream'
			? 'A DLC unlocker: its list of DLC sits in cream_api.ini (open All settings to edit it).'
			: 'One settings file next to the game’s steam_api DLL.';
