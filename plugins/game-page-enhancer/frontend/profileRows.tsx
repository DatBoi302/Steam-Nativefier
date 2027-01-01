import type { ReactNode } from 'react';
import { CATALOG, type CatalogKey } from './emulatorCatalog';
import { breaks } from './diag/breaks';
import { boolString, fieldMeta, groupOf, isOn, POSITIONS } from './emulatorMeta';
import { FAMILY_NAMES, OWN_FAMILY, LANGUAGES, myAccountName, steamLanguage, type Family } from './emulators';
import { pickFolder } from './backupFolder';
import type { EmuField, EmuProfile } from './prefs';
import { Combo, Sel, Seg } from './settingsKit';
import type { Opt } from './settingsModel';

/**
 * Every setting the emulator profile can hold, as data: the ones with their own storage (name, Steam ID, avatar, language, overlay, offline,
 * popups, save folder) and one row for every other key of every emulator's ini files (emulatorCatalog.ts + emulatorMeta.ts), stored in
 * `EmuProfile.extra` by `family|file|section|key`. The profile window shows them as rows in groups; nothing here renders a window.
 */

export type Put = (patch: Partial<EmuProfile>) => void;

export interface PRow {
	/** Stable id: a profile field name, or `family|file|section|key` for an extra. */
	id: string;
	/** Own storage in the profile (and its Always-replace switch); extras have none. */
	field?: EmuField;
	label: string;
	tip: string;
	/** Which emulators read it, as a short line under the label. */
	applies: string;
	/** The same setting in other emulators' files: this row writes them too, and they have no row of their own (SAME). */
	also?: string[];
	/** How this emulator writes on and off (extras that are switches). */
	word?: (on: boolean) => string;
	/** The value the emulator uses when the key is absent (extras only; the live pictures draw it for a setting that is not set). */
	def?: string;
	/** Is the setting something other than "leave as is"? */
	set: (p: EmuProfile) => boolean;
	/** What a game will get, in words (only called when `set`). */
	show: (p: EmuProfile) => string;
	control: (p: EmuProfile, put: Put) => ReactNode;
	/** A second line under the row. */
	sub?: (p: EmuProfile, put: Put) => ReactNode;
}

export interface PGroup {
	id: string;
	title: string;
	/** Nav heading: "Account", "In the game", or an emulator's name. */
	section: string;
	rows: string[];
	/** The section is one emulator's: the nav folds it away until it is needed. */
	emu?: boolean;
	/** A note above the rows. */
	note?: string;
}

export const SHORT: Record<Family, string> = { gbe: 'steam_settings', codex: 'steam_emu.ini', ali213: 'SteamConfig.ini', skidrow: 'steam_api.ini', onlinefix: 'Online patch', cream: 'DLC unlocker' };
const SUPPORT: Record<string, Family[]> = {
	username: ['gbe', 'codex', 'ali213', 'skidrow'],
	steamid: ['gbe', 'skidrow'],
	avatar: ['gbe'],
	language: ['gbe', 'codex', 'ali213', 'skidrow', 'onlinefix'],
	overlay: ['gbe', 'codex'],
	offline: ['gbe', 'codex', 'skidrow'],
	popups: ['gbe'],
	saves: ['gbe'],
};
const appliesTo = (fams: Family[]) => fams.map((f) => SHORT[f]).join(' · ');

/** "Leave as is": the emulator's file is not touched for this setting. */
export const LEAVE = 'Leave as is';
const KEEP: Opt = { v: 'keep', l: '—', tip: LEAVE };
const KEEP_ON_OFF: Opt[] = [
	KEEP,
	{ v: 'on', l: 'On' },
	{ v: 'off', l: 'Off' },
];
export const ID_OK = (v: string) => /^7656119\d{10}$/.test(v);

const seg3 = (key: 'overlay' | 'offline' | 'popups', label: string) => (p: EmuProfile, put: Put) => <Seg opts={KEEP_ON_OFF} value={p[key]} onChange={(v) => put({ [key]: v } as Partial<EmuProfile>)} label={label} />;

async function pickPicture(): Promise<string> {
	try {
		const r = await (globalThis as any).SteamClient?.System?.OpenFileDialog?.({ strTitle: 'Choose a picture (PNG or JPEG)', rgFilters: [{ strFileTypeName: 'Pictures', rgExtensions: ['png', 'jpg', 'jpeg'] }] });
		const s = typeof r === 'string' ? r : Array.isArray(r) ? r[0] : r?.path ?? r?.strPath ?? '';
		return String(s ?? '').replace(/^"|"$/g, '');
	} catch {
		return '';
	}
}
export async function pickFile(title: string, kinds?: Array<{ strFileTypeName: string; rgExtensions: string[] }>): Promise<string> {
	try {
		const r = await (globalThis as any).SteamClient?.System?.OpenFileDialog?.({ strTitle: title, ...(kinds ? { rgFilters: kinds } : {}) });
		const s = typeof r === 'string' ? r : Array.isArray(r) ? r[0] : r?.path ?? r?.strPath ?? '';
		return String(s ?? '').replace(/^"|"$/g, '');
	} catch {
		return '';
	}
}

// ---- the settings that have their own storage ------------------------------------------------------------------------------------------

export const LOCAL_SAVE_ID = 'gbe|configs.user.ini|user::saves|local_save_path';

const OWN: PRow[] = [
	{
		id: 'username',
		field: 'username',
		label: 'Player name',
		tip: 'The name games show for you.',
		applies: appliesTo(SUPPORT.username),
		set: (p) => !!p.username.trim(),
		show: (p) => p.username,
		control: (p, put) => (
			<Combo value={p.username} onCommit={(v) => put({ username: v })} ph={LEAVE} label="Player name" sugg={myAccountName() ? [{ v: myAccountName(), l: `${myAccountName()} (your Steam name)` }] : undefined} />
		),
	},
	{
		id: 'steamid',
		field: 'steamid',
		label: 'Steam ID',
		tip: 'The account number the emulator reports to the game. “My Steam ID” makes friends and your picture work, but the game then sees your real ID.',
		applies: appliesTo(SUPPORT.steamid),
		set: (p) => p.steamidMode !== 'keep',
		show: (p) => (p.steamidMode === 'mine' ? 'Your Steam ID' : ID_OK(p.steamidCustom) ? p.steamidCustom : 'Custom, not set yet'),
		control: (p, put) => (
			<Seg
				opts={[
					KEEP,
						{ v: 'mine', l: 'My Steam ID' },
					{ v: 'custom', l: 'Custom' },
				]}
				value={p.steamidMode}
				onChange={(v) => put({ steamidMode: v as EmuProfile['steamidMode'] })}
				label="Steam ID"
			/>
		),
		sub: (p, put) =>
			p.steamidMode === 'custom' ? (
				<div className="ep-sub in">
					<span className="gs-mut">{p.steamidCustom && !ID_OK(p.steamidCustom) ? '17 digits, starting 7656119' : p.steamidCustom ? 'Games will see this ID' : 'The 17-digit ID from a Steam profile link'}</span>
					<Combo value={p.steamidCustom} onCommit={(v) => put({ steamidCustom: v.replace(/\D/g, '') })} ph="7656119…" label="Custom Steam ID" mono />
				</div>
			) : null,
	},
	{
		id: 'avatar',
		field: 'avatar',
		label: 'Account avatar',
		tip: 'The picture steam_settings games show for you: your Steam picture, or a PNG / JPEG file up to 2 MB.',
		applies: appliesTo(SUPPORT.avatar),
		set: (p) => p.avatarMode !== 'keep',
		show: (p) => (p.avatarMode === 'steam' ? 'Your Steam picture' : p.avatarFile ? p.avatarFile.split(/[\\/]/).pop() ?? 'A file' : 'A file, not chosen yet'),
		control: (p, put) => (
			<Seg
				opts={[
					KEEP,
						{ v: 'steam', l: 'Steam Picture' },
						{ v: 'file', l: 'File' },
				]}
				value={p.avatarMode}
				onChange={(v) => put({ avatarMode: v as EmuProfile['avatarMode'] })}
				label="Account avatar"
			/>
		),
		sub: (p, put) =>
			p.avatarMode === 'file' ? (
				<div className="ep-sub in">
					<Combo
							value={p.avatarFile}
							onCommit={(v) => put({ avatarFile: v })}
							ph="C:\Pictures\me.png"
							label="Avatar file"
							browse={async () => {
								const f = await pickPicture();
								if (f) put({ avatarFile: f });
							}}
						/>
				</div>
			) : null,
	},
	{
		id: 'language',
		field: 'language',
		label: 'Language',
		tip: 'The language the game starts in: Steam’s own, or one you pick.',
		applies: appliesTo(SUPPORT.language),
		set: (p) => p.language !== 'keep',
		show: (p) => (p.language === 'steam' ? `Steam’s language (${steamLanguage()})` : LANGUAGES.find((l) => l.data === p.language)?.label ?? p.language),
		control: (p, put) => <Sel opts={[{ v: 'keep', l: LEAVE }, { v: 'steam', l: `Steam’s language (${steamLanguage()})` }, ...LANGUAGES.map((l) => ({ v: l.data, l: l.label }))]} value={p.language} onChange={(v) => put({ language: String(v) })} label="Language" />,
	},
	{ id: 'overlay', field: 'overlay', label: 'In-game overlay', tip: 'The emulator’s Shift+Tab overlay.', applies: appliesTo(SUPPORT.overlay), set: (p) => p.overlay !== 'keep', show: (p) => (p.overlay === 'on' ? 'On' : 'Off'), control: seg3('overlay', 'In-game overlay') },
	{ id: 'offline', field: 'offline', label: 'Offline mode', tip: 'Turns the emulator’s online functions off.', applies: appliesTo(SUPPORT.offline), set: (p) => p.offline !== 'keep', show: (p) => (p.offline === 'on' ? 'On' : 'Off'), control: seg3('offline', 'Offline mode') },
	{ id: 'popups', field: 'popups', label: 'Emulator achievement popups', tip: 'The popup some emulators draw in the game. Turn it off to get only this plugin’s toast, not two per unlock. Steam games are never affected.', applies: appliesTo(SUPPORT.popups), set: (p) => p.popups !== 'keep', show: (p) => (p.popups === 'on' ? 'On' : 'Off'), control: seg3('popups', 'Emulator achievement popups') },
	{
		id: 'saves',
		field: 'saves',
		label: 'Save folder name',
		tip: 'The folder under %AppData% that holds saves and achievements. One name for every game keeps them together.',
		applies: appliesTo(SUPPORT.saves),
		set: (p) => !!p.saves.trim(),
		show: (p) => p.saves,
		control: (p, put) => (
			<Combo value={p.saves} onCommit={(v) => put({ saves: v })} ph={`${LEAVE} (GSE Saves)`} label="Save folder name" />
		),
	},
];

// ---- one row for every other key of every emulator ---------------------------------------------------------------------------------------

/** Keys the rows above already write (so they are not listed twice). */
const COVERED = new Set([
	'gbe|account_name', 'gbe|account_steamid', 'gbe|language', 'gbe|enable_experimental_overlay', 'gbe|offline', 'gbe|disable_achievement_notification', 'gbe|saves_folder_name',
	'codex|username', 'codex|language', 'codex|overlays', 'codex|offline',
	'ali213|playername', 'ali213|language',
	'skidrow|username', 'skidrow|accountid', 'skidrow|language', 'skidrow|offline',
	'onlinefix|language',
]);
const PICK: Record<string, 'folder' | 'file'> = {
	'gbe|local_save_path': 'folder',
	'gbe|steam_game_stats_reports_dir': 'folder',
	'gbe|crash_printer_location': 'file',
	'gbe|font_override': 'file',
	'skidrow|gamerootdir': 'folder',
};

const setX = (p: EmuProfile, id: string, val: string | null): Partial<EmuProfile> => {
	const x = { ...(p.extra ?? {}) };
	if (val === null || val === '') delete x[id];
	else x[id] = val;
	return { extra: x };
};

function extraRow(family: Family, file: string, k: CatalogKey): PRow {
	const id = `${family}|${file}|${k.sec}|${k.key}`;
	const meta = fieldMeta(k.key, k.sec, k.def);
	const pick = PICK[`${family}|${k.key.toLowerCase()}`];
	const tf = /^(true|false)$/i.test(k.def);
	const val = (p: EmuProfile) => p.extra?.[id];
	const def = k.def === '' ? 'empty' : k.def;
	const tip = `${meta.desc ? meta.desc + ' ' : ''}Default: ${def}. Written to ${file}.`;
	let control: PRow['control'];
	let show: PRow['show'] = (p) => val(p) ?? '';
	if (meta.type === 'bool') {
		show = (p) => (isOn(val(p) ?? '') ? 'On' : 'Off');
		control = (p, put) => (
			<Seg opts={KEEP_ON_OFF} value={val(p) === undefined ? 'keep' : isOn(val(p)!) ? 'on' : 'off'} onChange={(v) => put(setX(p, id, v === 'keep' ? null : boolString(tf ? 'true' : '1', v === 'on')))} label={meta.label} />
		);
	} else if (meta.type === 'language') {
		show = (p) => LANGUAGES.find((l) => l.data === val(p))?.label ?? val(p) ?? '';
		control = (p, put) => <Sel opts={[{ v: 'keep', l: LEAVE }, ...LANGUAGES.map((l) => ({ v: l.data, l: l.label }))]} value={val(p) ?? 'keep'} onChange={(v) => put(setX(p, id, v === 'keep' ? null : String(v)))} label={meta.label} />;
	} else if (meta.type === 'choice') {
		const o = meta.opts ?? [];
		show = (p) => o.find(([v]) => v === val(p))?.[1] ?? val(p) ?? '';
		control = (p, put) => <Sel opts={[{ v: 'keep', l: LEAVE }, ...o.map(([v, l]) => ({ v, l }))]} value={val(p) ?? 'keep'} onChange={(v) => put(setX(p, id, v === 'keep' ? null : String(v)))} label={meta.label} />;
	} else if (meta.type === 'position') {
		show = (p) => (val(p) ?? '').replace('_', ' ');
		control = (p, put) => <Sel opts={[{ v: 'keep', l: LEAVE }, ...POSITIONS.map((o) => ({ v: o, l: o.replace('_', ' ') }))]} value={val(p) ?? 'keep'} onChange={(v) => put(setX(p, id, v === 'keep' ? null : String(v)))} label={meta.label} />;
	} else {
		control = (p, put) => (
				<Combo
					value={val(p) ?? ''}
					onCommit={(v) => put(setX(p, id, v.trim() === '' ? null : v.trim()))}
					ph={`${LEAVE}${k.def ? ` (${k.def})` : ''}`}
					label={meta.label}
					mono={meta.type === 'number'}
					browse={
						pick
							? async () => {
									const f = pick === 'folder' ? await pickFolder(meta.label, val(p) ?? '') : await pickFile(meta.label);
									if (f) put(setX(p, id, f));
								}
							: undefined
					}
				/>
			);
	}
	return { id, label: meta.label, tip, applies: '', def: k.def, word: meta.type === 'bool' ? (on) => boolString(tf ? 'true' : '1', on) : undefined, set: (p) => val(p) !== undefined, show, control };
}

export const ROWS: Record<string, PRow> = {};
for (const r of OWN) ROWS[r.id] = r;

/** The groups of the nav: the universal ones first, then one section per emulator with a group for every part of its files. */
export const GROUPS: PGroup[] = [
	{ id: 'identity', title: 'Identity', section: 'Account', rows: ['username', 'steamid', 'avatar'] },
	{ id: 'language', title: 'Language', section: 'Account', rows: ['language'] },
	{ id: 'overlay', title: 'Overlay & popups', section: 'In the game', rows: ['overlay', 'offline', 'popups'] },
	{
		id: 'saves',
		title: 'Saves',
		section: 'In the game',
		rows: ['saves', LOCAL_SAVE_ID],
		note: 'Most people set the save location per game, in the emulator box on that game’s page. A value here goes to every game the profile is applied to.',
	},
];

for (const family of Object.keys(CATALOG) as Family[]) {
	const files = CATALOG[family] ?? {};
	const byGroup = new Map<string, string[]>();
	for (const [file, keys] of Object.entries(files)) {
		for (const k of keys) {
			const row = extraRow(family, file, k);
			if (row.id === LOCAL_SAVE_ID) {
				row.label = 'Save folder';
				row.tip = 'Keep saves and achievements in this folder instead of under %AppData%. Choose a folder on your drive (a full path). Default: empty. Written to configs.user.ini.';
				ROWS[row.id] = row;
				continue;
			}
			if (COVERED.has(`${family}|${k.key.toLowerCase()}`)) continue;
			if (ROWS[row.id]) continue; // a key listed twice
			ROWS[row.id] = row;
			const g = groupOf(k.sec);
			byGroup.set(g, [...(byGroup.get(g) ?? []), row.id]);
		}
	}
	for (const [title, ids] of byGroup) GROUPS.push({ id: `${family}:${title}`, title, section: FAMILY_NAMES[family], rows: ids, emu: true });
}

// ---- one box for a setting several emulators keep, each under a name of its own ------------------------------------------------------------
// (name, Steam ID, language, overlay and offline are shared by the emulators' own code already; these are the rest)

export const SAME: Array<[string, ...string[]]> = [
	['offline', 'cream|cream_api.ini|steam|forceoffline'],
	[`${OWN_FAMILY}|configs.app.ini|app::dlcs|unlock_all`, 'onlinefix|onlinefix.ini|Main|UnlockAllDLC'],
	['onlinefix|onlinefix.ini|Main|BuildId', 'skidrow|steam_api.ini|GameSettings|AppBuildId'],
	['onlinefix|onlinefix.ini|Misc|ExtraProtection', 'cream|cream_api.ini|steam|extraprotection'],
];
const WORDS = Object.fromEntries(SAME.flat().map((id) => [id, ROWS[id]?.word]));
/** What is chosen for one stored setting: 'on' / 'off' for a switch, else its text; null = leave as is. */
export const chosen = (p: EmuProfile, id: string): string | null => {
	if (id === 'offline') return p.offline === 'keep' ? null : p.offline;
	const v = p.extra?.[id];
	return v === undefined ? null : WORDS[id] ? (isOn(v) ? 'on' : 'off') : v;
};
const write = (p: EmuProfile, id: string, v: string | null): EmuProfile => ({ ...p, ...(id === 'offline' ? { offline: (v ?? 'keep') as EmuProfile['offline'] } : setX(p, id, v === null ? null : WORDS[id] ? WORDS[id]!(v === 'on') : v)) });
/** Writes one choice to every emulator that has the setting. */
export const choose = (p: EmuProfile, ids: string[], v: string | null): EmuProfile => (breaks.emusame ? ids.slice(0, 1) : ids).reduce((q, id) => write(q, id, v), p);
for (const ids of SAME) {
	const [id, ...also] = ids;
	const own = ROWS[id];
	if (!own || also.some((o) => !ROWS[o])) continue;
	// set for one of the others only (before they shared a box): that is the value shown
	const seen = (p: EmuProfile): EmuProfile => {
		const other = chosen(p, id) === null ? also.map((o) => chosen(p, o)).find((v) => v !== null) : undefined;
		return other ? write(p, id, other) : p;
	};
	ROWS[id] = {
		...own,
		also,
		set: (p) => own.set(seen(p)),
		show: (p) => own.show(seen(p)),
		control: (p, put) =>
			own.control(seen(p), (patch) => {
				const next = { ...seen(p), ...patch };
				const { offline, extra } = choose(next, ids, chosen(next, id));
				put({ offline, extra });
			}),
	};
	for (const o of also) delete ROWS[o];
}
for (const g of GROUPS) g.rows = g.rows.filter((id) => ROWS[id]);

/** Every row, for the search box. */
export const ALL_ROWS = Object.values(ROWS);
