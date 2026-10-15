import { useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { EmulatorEditor } from './emulatorEditor';
import { FAMILY_NAMES, getRow, onEmulatorData, type Family } from './emulators';
import { getLibraryDocument, ensureStyles } from './dom';
import { getCurrentAppid } from './pageWatcher';
import { Muted } from './ui';

/**
 * The dedicated page for every setting of one game's emulator: a sidebar of categories on the left, the settings of the chosen
 * category on the right, one Save for the whole page. It opens over the game page (the way the Achievements page does), so the page's own
 * widgets never have to make room for dozens of settings. Esc, the X or a click outside closes it.
 */

const MARKER = 'data-gpe-emu-page';
let host: HTMLElement | null = null;
let root: Root | null = null;
let outside: ((e: MouseEvent) => void) | null = null;
let keys: ((e: KeyboardEvent) => void) | null = null;

export function closeEmulatorEditor() {
	const doc = getLibraryDocument();
	if (outside) doc.removeEventListener('mousedown', outside, true);
	if (keys) doc.removeEventListener('keydown', keys, true);
	outside = keys = null;
	const h = host;
	const r = root;
	host = null;
	root = null;
	if (h) {
		h.classList.add('leaving');
		setTimeout(() => {
			try {
				r?.unmount();
			} catch {
				/* already gone */
			}
			h.remove();
		}, 200);
	}
}

export function openEmulatorEditor(appid: number, dir: string, family: Family) {
	const doc = getLibraryDocument();
	ensureStyles(doc);
	if (host) closeEmulatorEditor();
	const parent = doc.querySelector('.AppDetailsMain') ?? doc.body;
	const h = doc.createElement('div');
	h.setAttribute(MARKER, String(appid));
	h.className = 'gpe-emu-page-host';
	parent.appendChild(h);
	host = h;
	outside = (e) => {
		const t = e.target as Element | null;
		if (t?.closest?.('.gpe-emu-page, .gpe-select-list, .gpe-tip')) return;
		closeEmulatorEditor();
	};
	keys = (e) => {
		if (e.key === 'Escape' && !doc.querySelector('.gpe-select-list')) {
			e.stopPropagation();
			closeEmulatorEditor();
		}
	};
	doc.addEventListener('mousedown', outside, true);
	doc.addEventListener('keydown', keys, true);
	root = createRoot(h);
	root.render(<EditorPage appid={appid} dir={dir} family={family} />);
	void getCurrentAppid;
}

// ---- the page ----------------------------------------------------------------------------------------------------------

function EditorPage({ appid, dir, family }: { appid: number; dir: string; family: Family }) {
	const [, bump] = useState(0);
	useEffect(() => onEmulatorData(() => bump((n) => n + 1)), []);
	const row = getRow(appid);
	const inst = row?.installs.find((i) => i.dir === dir && i.family === family);
	if (!inst) return <div className="gpe-emu-page" onMouseDown={(e) => e.stopPropagation()}><Muted>This game no longer has an emulator install.</Muted></div>;

	return (
		<div className="gpe-emu-page" role="dialog" aria-label="Emulator settings">
			<div className="gpe-emu-page-head">
				<div>
					<div className="gpe-emu-page-title">{row?.name}</div>
					<div className="gpe-emu-page-sub">
						{FAMILY_NAMES[inst.family]} · <span title={inst.dir}>{inst.rel === '.' ? 'game folder' : inst.rel}</span>
					</div>
				</div>
				<div style={{ flex: 1 }} />
				<div className="gpe-emu-page-x" role="button" aria-label="Close (Esc)" title="Close (Esc)" onClick={closeEmulatorEditor}>
					<span />
					<span />
				</div>
			</div>
			<EmulatorEditor appid={appid} dir={dir} family={family} layout="sidebar" />
		</div>
	);
}
