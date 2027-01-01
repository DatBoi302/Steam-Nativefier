import { useEffect, useState } from 'react';
import { breaks } from './diag/breaks';
import { Btn, TextInput } from './ui';

/**
 * The place a backup goes: a path box with a "Browse" button (Steam's own folder dialog) beside it. Empty = the default folder inside the plugin's
 * folder; a path = only that folder (nothing is also written to the default). Shared by the artwork backup and the settings backup.
 */

const sc = () => (globalThis as any).SteamClient;

export function openFolder(path: string) {
	try {
		sc()?.System?.OpenLocalDirectoryInSystemExplorer?.(path.replace(/\//g, '\\'));
	} catch (e) {
		console.warn('[GamePageEnhancer] could not open ' + path + ': ' + String(e));
	}
}

/** Steam's folder picker; resolves to the chosen path, or '' when it was cancelled. */
export let pickFailed = ''; // why the last pick gave nothing: '' = the user cancelled, else the reason
/** The result of Steam's picker as it comes: a path, or (as seen in other Steam versions) an object / list holding one. */
const asPath = (r: unknown): string => {
	if (typeof r === 'string') return r.replace(/^"|"$/g, '');
	if (Array.isArray(r)) return asPath(r[0]);
	if (r && typeof r === 'object') return asPath((r as any).path ?? (r as any).strPath ?? (r as any).file ?? (r as any).strFile ?? (r as any).rgPaths ?? '');
	return '';
};
/** Steam's file window for the download of one game; '' when it was cancelled. */
export async function pickGameFile(game: string): Promise<string> {
	try {
		return asPath(await sc()?.System?.OpenFileDialog?.({ strTitle: `The download of ${game}`, rgFilters: [{ strFileTypeName: 'Game downloads', rgExtensions: ['zip', '7z', 'rar', 'gz', 'exe'] }] }));
	} catch {
		return '';
	}
}
/** Steam's file window for a program a link shall start; '' when it was cancelled. */
export async function pickProgram(): Promise<string> {
	try {
		return asPath(await sc()?.System?.OpenFileDialog?.({ strTitle: 'A program or file to open from the game page', rgFilters: [{ strFileTypeName: 'Programs', rgExtensions: ['exe', 'bat', 'cmd', 'lnk', 'jar', 'ahk'] }, { strFileTypeName: 'All files', rgExtensions: ['*'] }] }));
	} catch {
		return '';
	}
}
export async function pickFolder(title: string, initial: string): Promise<string> {
	pickFailed = '';
	const dialog = sc()?.System?.OpenFileDialog;
	if (typeof dialog !== 'function') {
		pickFailed = 'Steam’s folder window is not available here';
		return '';
	}
	// a remembered folder that no longer exists makes some dialogs refuse to open: try with it, then without
	for (const start of initial ? [initial, ''] : ['']) {
		const t0 = Date.now();
		try {
			// The start folder is left out when there is none: Steam does nothing at all (no window, no promise) for `strInitialFile: undefined`,
			// which is what everybody without a game folder yet got.
			const pending = dialog.call(sc().System, { strTitle: title, ...(start ? { strInitialFile: start } : breaks.folder ? { strInitialFile: undefined } : {}), bChooseDirectory: true });
			if (!pending) {
				pickFailed = 'Steam did not open its folder window';
				continue;
			}
			const r = await pending;
			const p = asPath(r);
			if (p) return p;
			pickFailed = r ? 'Steam’s folder window returned something unexpected' : '';
			return '';
		} catch (e) {
			// Steam rejects with a `result` code when the window is cancelled: that is an answer (a retry opened the window again). Only a rejection that
			// comes at once (a remembered folder the window refuses to start in) is tried again without it.
			if ((e as any)?.result !== undefined && (start === '' || Date.now() - t0 > 400)) return '';
			if (start === '') {
				pickFailed = String((e as any)?.message ?? e);
				return '';
			}
		}
	}
	return '';
}

/**
 * Steam's "save as" window (the one its own screenshot export uses): the user types the file name and picks the place. Resolves to the folder and
 * the name without its extension, or null when cancelled / unavailable (`pickFailed` tells which).
 */
export async function pickSaveFile(title: string, startDir: string, fileName: string, ext: string, typeName: string): Promise<{ dir: string; stem: string } | null> {
	pickFailed = '';
	const dialog = sc()?.System?.OpenFileDialog;
	if (typeof dialog !== 'function') {
		pickFailed = 'Steam’s save window is not available here';
		return null;
	}
	const name = fileName.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() + '.' + ext;
	for (const dir of startDir ? [startDir, ''] : ['']) {
		const t0 = Date.now();
		try {
			const pending = dialog.call(sc().System, {
				strTitle: title,
				bSaveMode: true,
				strInitialFile: dir ? dir.replace(/[\\/]+$/, '') + '\\' + name : name,
				rgFilters: [{ rFilePatterns: ['*.' + ext], strFileTypeName: typeName, bUseAsDefault: true }],
			});
			if (!pending) {
				pickFailed = 'Steam did not open its save window';
				continue;
			}
			const r = await pending;
			const p = asPath(r).replace(/\//g, '\\');
			if (!p) {
				pickFailed = r ? 'Steam’s save window returned something unexpected' : '';
				return null;
			}
			const cut = p.lastIndexOf('\\');
			const leaf = p.slice(cut + 1);
			return { dir: cut > 0 ? p.slice(0, cut) : '', stem: leaf.replace(/\.[A-Za-z0-9]{1,5}$/, '') || name.replace(/\.[^.]*$/, '') };
		} catch (e) {
			if ((e as any)?.result !== undefined && (dir === '' || Date.now() - t0 > 400)) return null; // cancelled (see pickFolder)
			if (dir === '') {
				pickFailed = String((e as any)?.message ?? e);
				return null;
			}
		}
	}
	return null;
}

const clean = (v: string) => {
	const c = v.trim().replace(/^"|"$/g, '');
	return c.length > 3 ? c.replace(/[\\/]+$/, '') : c;
};

export function FolderField({
	value,
	onCommit,
	title,
	placeholder,
	openPath,
}: {
	value: string;
	onCommit: (v: string) => void;
	title: string;
	placeholder: string;
	/** what the "Open" button opens when no folder is set (the default folder) */
	openPath?: string;
}) {
	const [text, setText] = useState(value);
	useEffect(() => setText(value), [value]);
	const commit = (v: string) => {
		const c = clean(v);
		setText(c);
		if (c !== value) onCommit(c);
	};
	return (
		<div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
			<div style={{ width: 300 }}>
				<TextInput
					value={text}
					placeholder={placeholder}
					spellCheck={false}
					onChange={(e) => setText(e.target.value)}
					onBlur={() => commit(text)}
					onKeyDown={(e) => {
						if (e.key === 'Enter') commit(text);
					}}
					onClear={() => commit('')}
				/>
			</div>
			<Btn
				onClick={() =>
					void pickFolder(title, value).then((p) => {
						if (p) commit(p);
					})
				}
			>
				Browse…
			</Btn>
			<Btn disabled={!(value || openPath)} onClick={() => openFolder(value || openPath || '')}>
				Open
			</Btn>
		</div>
	);
}
