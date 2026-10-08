import { definePlugin, Field, TextField, ButtonItem, ToggleField } from 'millennium';
import { useEffect, useState } from 'react';
import { renderNotePreview } from './notePreview';
import { startLinkButtonsWatcher, getPreferredOpenMethod, setPreferredOpenMethod } from './linkButtons';

/**
 * Millennium's own loader REQUIRES `icon` (checked explicitly:
 * `void 0!==a.title&&void 0!==a.icon&&void 0!==a.content`, confirmed by
 * reading `non-steam-playtimes`'s compiled output) -- without it, it
 * console.warns and silently never mounts the plugin's settings panel at
 * all. This is the actual root cause of "the settings menu did not
 * appear" -- neither plugin had one.
 */
const PluginIcon = () => (
	<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
		<path d="M3.9 12a5 5 0 0 1 5-5h4v2h-4a3 3 0 1 0 0 6h4v2h-4a5 5 0 0 1-5-5zm7-1h6v2h-6v-2zm3-4h4a5 5 0 0 1 0 10h-4v-2h4a3 3 0 1 0 0-6h-4V7z" />
	</svg>
);

/**
 * NOTE on plugin identity: this plugin's internal id is still
 * `dev.hudock.notesenhancer` (unchanged, to avoid orphaning the already-
 * installed data folder / .star) even though its scope grew beyond notes --
 * it now also owns the "Custom Link Buttons" game-page panel. User-facing
 * title updated below to reflect that; a proper id/rename can happen later
 * if wanted, separately from this feature change.
 */

type Preset = { name: string; url_template: string; enabled_by_default?: boolean; default?: boolean };
type GameState = { preset_overrides?: Record<string, boolean>; slug_override?: string };
type LinkDescriptor = { name: string; url: string };

/**
 * starlight's generated types declare every `---@return string json` Lua
 * function as returning `Promise<string>`, but the RPC bridge actually
 * auto-parses that JSON before resolving (confirmed live -- see
 * game-page-enhancer/frontend/index.tsx's refreshOverrideCache comment) --
 * the `.then()` callback receives the real parsed value, not a string.
 */
function asJson<T>(alreadyParsedByBridge: string): T {
	return alreadyParsedByBridge as unknown as T;
}

function slugify(name: string): string {
	return name
		.toLowerCase()
		.replace(/'/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
}

/** `{appid}` support added for templates that want the raw numeric Steam AppID directly (e.g. a wiki with clean numeric-ID URLs) -- only meaningful for native games; harmless (produces a nonsense-but-valid-looking id) for non-Steam pseudo-appids, disable that preset per-game if it matters. */
function applyTemplate(template: string, appid: number, displayName: string): string | null {
	if (!displayName) return null; // guard against the empty-string-search bug reported live -- never emit a broken "search for nothing" URL
	return template
		.replace('{slug}', slugify(displayName))
		.replace('{query}', encodeURIComponent(displayName))
		.replace('{appid}', String(appid));
}

/**
 * Preloaded once at startup (presets + every game's per-preset overrides),
 * so linkButtons.tsx's injector can answer synchronously -- no RPC
 * round-trip possible mid-render/mid-injection (same reasoning as
 * game-page-enhancer's override cache).
 */
let presetCache: Preset[] = [];
let gameStateCache: Record<string, GameState> = {};

function refreshPresetCache(): Promise<void> {
	return backend
		.get_all_preset_data()
		.then(asJson<{ presets: Preset[]; game_state: Record<string, GameState> }>)
		.then((data) => {
			presetCache = data.presets ?? [];
			gameStateCache = data.game_state ?? {};
		})
		.catch((e: unknown) => console.error('[NotesEnhancer] get_all_preset_data FAILED: ' + String(e)));
}

/** Per-game state is keyed by the game's own (stringified) AppID -- works uniformly for native and non-Steam entries, no cross-plugin dependency on game-page-enhancer's separate override store. */
function getLinksForApp(appid: number, displayName: string): LinkDescriptor[] {
	const state = gameStateCache[String(appid)];
	const nameForTemplate = state?.slug_override || displayName;
	const links: LinkDescriptor[] = [];
	for (const p of presetCache) {
		const enabled = state?.preset_overrides?.[p.name] ?? p.enabled_by_default ?? false;
		if (!enabled) continue;
		const url = applyTemplate(p.url_template, appid, nameForTemplate);
		if (url) links.push({ name: p.name, url });
	}
	return links;
}

const OpenMethodSetting = () => {
	const [preferSteam, setPreferSteam] = useState(() => getPreferredOpenMethod() === 'steam');
	return (
		<ToggleField
			label="Left-click opens in Steam's own browser"
			description="Off = left-click opens your system browser, right-click opens in Steam. On = the reverse."
			checked={preferSteam}
			onChange={(checked) => {
				setPreferSteam(checked);
				setPreferredOpenMethod(checked ? 'steam' : 'browser');
			}}
		/>
	);
};

const PresetManager = () => {
	const [presets, setPresets] = useState<Preset[]>([]);
	const [newName, setNewName] = useState('');
	const [newTemplate, setNewTemplate] = useState('');

	const reload = () => refreshPresetCache().then(() => setPresets(presetCache));

	useEffect(() => {
		reload();
	}, []);

	const add = () => {
		const template = newTemplate.trim();
		if (!newName.trim() || !(template.includes('{slug}') || template.includes('{query}') || template.includes('{appid}'))) return;
		backend.save_preset(newName.trim(), template, false).then(reload).then(() => {
			setNewName('');
			setNewTemplate('');
		});
	};

	const toggleDefault = (p: Preset, enabled: boolean) => {
		backend.save_preset(p.name, p.url_template, enabled).then(reload);
	};

	return (
		<div>
			<Field
				label="Custom Link Buttons"
				description="Presets appear as a button row on every game's library page. Template must contain {slug}, {query}, and/or {appid}."
			/>
			{presets.map((p) => (
				<Field key={p.name} label={p.name + (p.default ? ' (built-in)' : '')} description={p.url_template}>
					<ToggleField
						label="Enabled by default"
						checked={p.enabled_by_default ?? false}
						onChange={(checked) => toggleDefault(p, checked)}
					/>
				</Field>
			))}
			{presets.map((p) => (
				<ButtonItem key={p.name + '-remove'} label={`Remove "${p.name}"`} onClick={() => backend.delete_preset(p.name).then(reload)}>
					Remove
				</ButtonItem>
			))}
			<Field label="New preset name">
				<TextField
					value={newName}
					placeholder="e.g. Nexus Mods"
					onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNewName(e.target.value)}
				/>
			</Field>
			<Field label="New preset URL template">
				<TextField
					value={newTemplate}
					placeholder="e.g. https://www.nexusmods.com/search/?gsearch={query}"
					onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNewTemplate(e.target.value)}
				/>
			</Field>
			<ButtonItem label="Add preset" onClick={add}>
				Add
			</ButtonItem>
		</div>
	);
};

function downloadJson(filename: string, data: unknown) {
	const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = filename;
	a.click();
	URL.revokeObjectURL(url);
}

const BackupRestore = () => {
	const [status, setStatus] = useState('');
	const fileInputRef = { current: null as HTMLInputElement | null };

	const doExport = () => {
		backend
			.export_all()
			.then((result: unknown) => {
				const json = typeof result === 'string' ? result : JSON.stringify(result);
				downloadJson('custom-link-buttons-backup.json', JSON.parse(json));
				setStatus('Backup downloaded.');
			})
			.catch((e: unknown) => setStatus(`Export failed: ${String(e)}`));
	};

	const doImport = (file: File) => {
		file
			.text()
			.then((text) => backend.import_all(text))
			.then(asJson<{ ok: boolean; error?: string }>)
			.then((result) => {
				if (!result.ok) {
					setStatus(`Restore failed: ${result.error}`);
					return Promise.resolve();
				}
				setStatus('Restored.');
				return refreshPresetCache();
			})
			.catch((e: unknown) => setStatus(`Restore failed: ${String(e)}`));
	};

	return (
		<div>
			<Field label="Backup" description={status || 'Save or restore your presets and per-game settings as a file.'} />
			<ButtonItem label="Download backup" onClick={doExport}>
				Download backup
			</ButtonItem>
			<ButtonItem label="Restore from file" onClick={() => fileInputRef.current?.click()}>
				Restore from file
			</ButtonItem>
			<input
				ref={(el) => {
					fileInputRef.current = el;
				}}
				type="file"
				accept="application/json"
				style={{ display: 'none' }}
				onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
					const file = e.target.files?.[0];
					if (file) doImport(file);
					e.target.value = '';
				}}
			/>
		</div>
	);
};

const SettingsContent = () => {
	return (
		<div>
			<OpenMethodSetting />
			<PresetManager />
			<BackupRestore />
		</div>
	);
};

async function initializePlugin() {
	console.log('[NotesEnhancer] frontend initialized');
	// Exposed so the chunk patch in backend/main.lua's get_patches() can call
	// into real React/TSX code instead of building JSX inline in a regex replace.
	// @ts-expect-error -- deliberate global, see notePreview.tsx.
	window.__notesEnhancerRenderPreview = renderNotePreview;
	// @ts-expect-error -- deliberate global, read by linkButtons.tsx.
	window.__clbGetLinksForApp = getLinksForApp;
	refreshPresetCache();
	startLinkButtonsWatcher();
}

export default definePlugin(() => {
	initializePlugin();

	return {
		title: 'Custom Link Buttons',
		icon: <PluginIcon />,
		content: <SettingsContent />,
	};
});
