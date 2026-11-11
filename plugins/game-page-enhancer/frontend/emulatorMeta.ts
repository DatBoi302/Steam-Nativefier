import type { Family } from './emulators';

/**
 * What the keys of the emulator files mean, for the editor: a friendly label, a one-line explanation, and how to edit it.
 * Unknown keys still show up (as text boxes). Some sections / keys are listed but not editable here: DLC lists and unlock switches,
 * hashes, depots and interface versions belong to whoever built the emulator pack.
 */

export type FieldType = 'bool' | 'text' | 'number' | 'language' | 'position' | 'readonly';
export type FieldMeta = { label: string; desc?: string; type: FieldType };

const f = (label: string, type: FieldType, desc?: string): FieldMeta => ({ label, type, desc });

const META: Record<string, FieldMeta> = {
	// gbe: user
	account_name: f('Player name', 'text', 'The name the game shows for you.'),
	account_steamid: f('SteamID64', 'text', 'The 17-digit Steam ID the game sees. 7656119796… is the emulator’s default.'),
	language: f('Language', 'language', 'Language the game starts in.'),
	ip_country: f('Country', 'text', 'Two-letter country code the game sees (US, DE, ...).'),
	saves_folder_name: f('Saves folder name', 'text', 'Folder under %AppData% that holds this game’s saves and achievements.'),
	local_save_path: f('Local save path', 'text', 'Keep saves next to the game instead (a path relative to the DLL).'),
	// gbe: main
	new_app_ticket: f('New app ticket', 'bool'),
	gc_token: f('GC token', 'bool'),
	block_unknown_clients: f('Block unknown clients', 'bool'),
	steam_deck: f('Report as Steam Deck', 'bool'),
	enable_account_avatar: f('Show account avatar', 'bool', 'Use steam_settings/account_avatar.jpg|png as your picture.'),
	enable_voice_chat: f('Voice chat', 'bool'),
	immediate_gameserver_stats: f('Immediate game-server stats', 'bool'),
	matchmaking_server_list_actual_type: f('Real server list type', 'bool'),
	matchmaking_server_details_via_source_query: f('Server details via source query', 'bool'),
	crash_printer_location: f('Crash log file', 'text'),
	disable_networking: f('Disable networking', 'bool', 'Turns every online function off.'),
	offline: f('Offline mode', 'bool'),
	listen_port: f('Listen port', 'number', 'UDP port for LAN play.'),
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
	achievement_unlock_datetime_format: f('Unlock date format', 'text', 'strftime codes, e.g. %Y/%m/%d - %H:%M:%S'),
	// gbe: app
	build_id: f('Build ID', 'number'),
	branch_name: f('Branch', 'text'),
	is_beta_branch: f('Beta branch', 'bool'),
	steam_id_remote_storage: f('Remote storage SteamID', 'text'),
	create_default_dir: f('Create default save folder', 'bool'),
	create_specific_dirs: f('Create specific save folders', 'bool'),
	unlock_all: f('Unlock every DLC', 'bool', 'Every DLC the game asks about counts as owned.'),
	dlcunlockall: f('Unlock every DLC', 'bool', 'Every DLC the game asks about counts as owned.'),
	unlockalldlc: f('Unlock every DLC', 'bool', 'Every DLC the game asks about counts as owned.'),
	unlocklisteddlconly: f('Unlock listed DLC only', 'bool', 'Only the DLC in this file’s list counts as owned.'),
	autodlc: f('Detect DLC automatically', 'bool'),
	appid: f('App ID', 'text', 'The game’s Steam App ID. A wrong one breaks achievements and saves.'),
	fakeappid: f('Fake App ID', 'text'),
	realappid: f('Real App ID', 'text'),
	appname: f('Game name', 'text'),
	// single-file emulators
	username: f('Player name', 'text'),
	playername: f('Player name', 'text'),
	overlays: f('Overlay', 'bool'),
	lobbyenabled: f('Lobbies', 'bool'),
	blockconnection: f('Block connection', 'bool'),
	legacycallbacks: f('Legacy callbacks', 'bool'),
	selfprotect: f('Self protection', 'bool'),
	savetype: f('Save type', 'number'),
	accountid: f('Account ID', 'text', 'The 32-bit part of the Steam ID.'),
	appbuildid: f('Build ID', 'number'),
	enablecontroller: f('Controller support', 'bool'),
	controllertype: f('Controller type', 'text'),
	gamerootdir: f('Game root folder', 'text'),
	userdatafolder: f('Save location', 'text', 'MyDocuments, AppData, or a folder.'),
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

export function fieldMeta(key: string, _sec: string, value: string): FieldMeta {
	const lower = key.toLowerCase().replace(/[^a-z0-9_:]/g, '');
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
			? 'Only a DLC list; nothing for the plugin to manage.'
			: 'One settings file next to the game’s steam_api DLL.';
