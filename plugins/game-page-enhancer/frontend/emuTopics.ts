import { ALL_ROWS, ROWS } from './profileRows';

/**
 * The emulator profile's "everything else", by topic instead of by file. Every setting the emulators' files can hold already has a row
 * (profileRows.tsx, one per stored key, ids unchanged); this file only says where each is shown: in which topic and part, with what name,
 * and which rows share one control (four colour channels are one colour, two numbers are one position). A setting no topic names lands under
 * "Advanced" with the file's own name, so none can be lost (the `emu.options` check counts them).
 */

export type TopicItem =
	| { k: 'row'; ids: [string]; label: string; help?: string; rng?: [number, number, number, string] }
	| { k: 'col'; ids: [string, string, string, string]; label: string }
	| { k: 'pair'; ids: [string, string]; label: string };
export type TopicPart = { h: string; items: TopicItem[] };
export type Topic = { id: string; t: string; d: string; icon: string; pv?: 'pop' | 'look' | 'hud'; parts: TopicPart[] };

// number settings that are sliders: [min, max, step, unit]
const RG: Record<string, [number, number, number, string]> = {
	'Popup corner rounding': [0, 32, 1, ''], 'Icon size': [24, 128, 4, 'px'], 'Font size': [10, 32, 1, 'px'], 'FPS font size': [0, 32, 1, 'px'],
	'Achievement title font size': [0, 32, 1, 'px'], 'Achievement description font size': [0, 32, 1, 'px'], 'Popup animation (s)': [0, 2, 0.05, 's'],
	'Progress popup time (s)': [1, 15, 0.5, 's'], 'Achievement popup time (s)': [1, 15, 0.5, 's'], 'Invitation popup time (s)': [1, 15, 0.5, 's'],
	'Chat popup time (s)': [1, 15, 0.5, 's'], 'Screenshot popup time (s)': [1, 15, 0.5, 's'], 'Delay between achievement popups (s)': [0, 10, 0.5, 's'],
	'Overlay hook delay (s)': [0, 30, 1, 's'], 'Renderer detection timeout (s)': [0, 60, 1, 's'],
};

const find = (fam: string, label: string): string | undefined => ALL_ROWS.find((r) => r.id.startsWith(fam + '|') && r.label === label)?.id;
const missing: string[] = [];
const need = (fam: string, label: string): string => {
	const id = find(fam, label);
	if (!id) missing.push(`${fam}: ${label}`);
	return id ?? '';
};

type Spec = string | { col: string; label: string } | { pair: [string, string]; label: string };
function build(fam: string, s: Spec): TopicItem {
	if (typeof s !== 'string') {
		if ('col' in s) return { k: 'col', ids: ['R', 'G', 'B', 'A'].map((c) => need(fam, `${s.col} ${c}`)) as [string, string, string, string], label: s.label };
		return { k: 'pair', ids: [need(fam, s.pair[0]), need(fam, s.pair[1])], label: s.label };
	}
	const [l, n] = s.split('>');
	return { k: 'row', ids: [need(fam, l)], label: n || l.replace(/ \(s\)$/, ''), rng: RG[l] };
}
const col = (label: string, col: string): Spec => ({ col, label });
const pair = (label: string, a: string, b: string): Spec => ({ pair: [a, b], label });
const topic = (id: string, t: string, d: string, icon: string, pv: Topic['pv'], parts: Array<[string, ...Spec[]]>, fam = 'gbe'): Topic => ({
	id, t, d, icon, pv,
	parts: parts.map(([h, ...s]) => ({ h, items: s.map((x) => build(id === 'oth' ? FAMS[h] : fam, x)) })),
});
const FAMS: Record<string, string> = { 'Online patch': 'onlinefix', 'DLC unlocker': 'cream', 'steam_emu.ini': 'codex', 'steam_api.ini': 'skidrow', 'SteamConfig.ini': 'ali213' };

export const TOPICS: Topic[] = [
	topic('pop', 'Pop-ups', 'Where they appear, how long they stay, how they look.', 'bell', 'pop', [
		['Where they appear', 'Achievement popup position>Achievements', 'Invitation popup position>Invitations', 'Chat popup position>Chat', pair('Distance from the edge', 'Popup margin X', 'Popup margin Y')],
		['Look', col('Colour', 'Notification'), 'Popup corner rounding>Rounded corners', 'Icon size', 'Bold achievement title>Bold title'],
		['How long they stay', 'Achievement popup time (s)>Achievements', 'Progress popup time (s)>Progress', 'Invitation popup time (s)>Invitations', 'Chat popup time (s)>Chat', 'Screenshot popup time (s)>Screenshots', 'Popup animation (s)>Slide in and out', 'Delay between achievement popups (s)>Gap between two unlocks'],
		['Do not show', 'Hide achievement progress popups>Achievement progress', 'Hide friend popups>Friends', 'Hide local-save warning>Local save warning', 'Hide bad-AppID warning>Wrong app id warning', 'Hide all warnings>Any warning'],
	]),
	topic('look', 'Overlay colours and text', 'The emulator’s Shift+Tab window.', 'img', 'look', [
		['Colours', col('Background', 'Background'), col('Buttons', 'Element'), col('Buttons, pointer over', 'ElementHovered'), col('Buttons, pressed', 'ElementActive')],
		['Text', 'Font size>Size', 'Achievement title font size>Achievement title size', 'Achievement description font size>Achievement text size', pair('Letter spacing', 'Font Glyph Extra Spacing x', 'Font Glyph Extra Spacing y')],
		['Fonts', 'Font file>Everything', 'Achievement title font file>Achievement titles', 'Achievement description font file>Achievement text'],
		['Open from the start', 'Show achievement list>Achievement list', 'Unlocked achievements expanded>Unlocked ones', 'Locked achievements expanded>Locked ones', 'Show notification history>Notification history', 'Show playtime in user info>Play time beside your name'],
		['Dates', 'Unlock date format>Unlocks', 'Screenshot date format>Screenshots'],
	]),
	topic('hud', 'Overlay contents', 'Frame rate on screen, buttons and hotkeys.', 'page', 'hud', [
		['Always on screen', 'Always show FPS>Frames per second', 'Always show frame time>Frame time', 'Always show playtime>Play time', 'Always show user info>Your name and id'],
		['How that looks', col('Text', 'Stats Text'), col('Behind it', 'Stats Background'), 'FPS font size>Text size', pair('Position', 'Stats Pos x', 'Stats Pos y'), 'FPS averaging window>Frames averaged'],
		['Buttons in the overlay', 'Show button: achievements>Achievements', 'Show button: user info>User info', 'Show button: screenshots>Screenshots', 'Show button: notification history>Notification history', 'Show button: settings>Settings', 'Show button: copy ID>Copy ID', 'Show button: test achievement>Test achievement'],
		['Boxes to tick in the overlay', 'Show checkbox: FPS>Frames per second', 'Show checkbox: frame time>Frame time', 'Show checkbox: playtime>Play time'],
		['Hotkeys and screenshots', 'Overlay hotkey>Open the overlay', 'Screenshot hotkey>Take a screenshot', 'Overlay screenshots>Allow screenshots'],
		['If the overlay does not start', 'Overlay hook delay (s)>Wait before starting', 'Renderer detection timeout (s)>Give up after', 'Icons on the GPU>Keep icons on the graphics card'],
	]),
	topic('ach', 'Achievements and stats', 'How unlocks, progress and play time are kept.', 'trophy', undefined, [
		['Unlocks', 'Achievement progress from stats>Progress from stats', 'Keep only higher progress', 'Icons loaded per page', 'Allow unknown stats', 'Achievements bypass'],
		['Play time', 'Record playtime>Record play time', 'Pause total playtime when unfocused>Pause the total in the background', 'Pause session playtime when unfocused>Pause the session in the background'],
		['Leaderboards', 'No new leaderboards', 'Share leaderboards'],
		['Stats reports', 'Immediate game-server stats', 'Don’t share stats with game servers', 'Game stats reports folder>Reports folder'],
	]),
	topic('net', 'Online', 'Network, lobbies and servers.', 'link', undefined, [
		['Connection', 'Disable networking>Turn networking off', 'Allow internet (not LAN only)>Internet, not just the local network', 'Listen port', 'Real HTTP requests', 'Force HTTP success'],
		['Lobbies and players', 'Disable lobby creation>No new lobbies', 'Voice chat', 'Block unknown clients'],
		['Servers', 'Disable server query>Turn server queries off', 'Real server list type', 'Server details via source query'],
	]),
	topic('game', 'Game, DLC and controller', 'Branch, DLC, saves and the hardware a game sees.', 'play', undefined, [
		['DLC and version', 'Unlock every DLC', 'Beta branch', 'Branch', 'Pre-owned IDs', 'Free weekend', '32-bit inventory item IDs'],
		['Hardware the game sees', 'Steam hardware', 'Hardware preset', 'Pretend to run on Proton', 'Report as Steam Deck (old)'],
		['Controller', 'Steam Input', 'Controller type'],
		['Save folders', 'Create default save folder', 'Create specific save folders'],
	]),
	topic('acc', 'Account and compatibility', 'For the rare game that will not start or sign in.', 'shield', undefined, [
		['Account', 'Show account avatar>Show your picture', 'Country', 'Alternate SteamID64>Second Steam ID', 'Calls before the swap>Calls before switching to it'],
		['Tickets', 'Auth ticket', 'New app ticket', 'GC token'],
		['When something breaks', 'Skip SteamOverlayGameId variable', 'Crash log file'],
	]),
	topic('oth', 'Other emulators', 'Five older ones, each with its own short list.', 'chip', undefined, [
		['Online patch', 'BuildId>Build ID', 'Install folder', 'Unlock every DLC', 'Purchase time', 'Extra protection', 'Photon integration', 'Emulate ticket', 'Remote Play'],
		['DLC unlocker', 'Extra protection', 'Forceoffline>Force offline', 'Wrappermode>Wrapper mode', 'Wrapperremotestorage>Wrapper: cloud storage', 'Wrapperuserstats>Wrapper: stats', 'Wrapperugc>Wrapper: workshop', 'Saveindirectory>Save in the game’s folder', 'Forcefullsavepath>Force the full save path', 'Disableuserinterface>Disable user interface'],
		['steam_emu.ini', 'Lobbies', 'Self protection', 'Block connection', 'Legacy callbacks'],
		['steam_api.ini', 'Save location', 'Build ID', 'Game root folder', 'Controller type', 'Controller support'],
		['SteamConfig.ini', 'Save type'],
	]),
];

/** Every row id the front page (You / In the game) shows. */
export const FRONT = ['username', 'steamid', 'avatar', 'language', 'overlay', 'offline', 'popups', 'saves', 'gbe|configs.user.ini|user::saves|local_save_path'];

const named = new Set<string>(FRONT);
for (const t of TOPICS) for (const p of t.parts) for (const i of p.items) for (const id of i.ids) named.add(id);

/** "Advanced": whatever no topic names, one row each with the file's own name for it. */
export const ADVANCED: Topic = {
	id: 'adv', t: 'Advanced', d: 'Settings nothing above covers, named as the files name them.', icon: 'cog',
	parts: [],
};
{
	const left = ALL_ROWS.filter((r) => !named.has(r.id));
	const byFile = new Map<string, TopicItem[]>();
	for (const r of left) {
		const file = r.id.split('|')[1] ?? 'Other';
		byFile.set(file, [...(byFile.get(file) ?? []), { k: 'row', ids: [r.id], label: r.label }]);
	}
	for (const [h, items] of byFile) ADVANCED.parts.push({ h, items });
}

/** Every id the page can show, with how many times (the `emu.options` check wants exactly once each). */
export function placement(): { counts: Record<string, number>; unknown: string[]; missing: string[] } {
	const counts: Record<string, number> = {};
	const bump = (id: string) => (counts[id] = (counts[id] ?? 0) + 1);
	FRONT.forEach(bump);
	for (const t of [...TOPICS, ADVANCED]) for (const p of t.parts) for (const i of p.items) i.ids.forEach(bump);
	return { counts, unknown: Object.keys(counts).filter((id) => !ROWS[id]), missing: [...missing] };
}
