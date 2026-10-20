import { useEffect, useState } from 'react';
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
export async function pickFolder(title: string, initial: string): Promise<string> {
	try {
		const r = await sc()?.System?.OpenFileDialog?.({ strTitle: title, strInitialFile: initial || undefined, bChooseDirectory: true });
		return typeof r === 'string' ? r.replace(/^"|"$/g, '') : '';
	} catch {
		return '';
	}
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
