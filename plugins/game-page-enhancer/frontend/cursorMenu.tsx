import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ensureStyles } from './dom';
import { applyMenuLook, nc } from './nativeClasses';

/**
 * Right-click menu that opens exactly where the mouse is, instantly. Steam's own
 * `showContextMenu` spawns a separate popup window (slow to appear, placed beside
 * the clicked element, not at the cursor); this one is an in-window list in the
 * skin's menu look (Steam's menu classes + the colours read from a live menu popup),
 * the same look as the plugin's drop-downs. One menu at a time; closes on a click
 * elsewhere, Esc, scrolling, a window blur, or a choice.
 */

export type MenuEntry = { label: string; onSelect: () => void; /** small accent tag on the right, e.g. "Default" */ tag?: string };

let root: Root | undefined;
let host: HTMLElement | undefined;

/** Closes the menu with a short fade-out (`instant === true`: at once, used when another menu replaces it). Also usable as an event listener. */
export function closeCursorMenu(instant?: unknown) {
	const h = host;
	const r = root;
	root = undefined;
	host = undefined;
	if (!h) return;
	const finish = () => {
		try {
			r?.unmount();
		} catch {
			/* already gone */
		}
		h.remove();
	};
	if (instant === true || h.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return finish();
	h.classList.add('leaving');
	setTimeout(finish, 120);
}

function Menu({ x, y, entries }: { x: number; y: number; entries: MenuEntry[] }) {
	const box = useRef<HTMLDivElement | null>(null);
	const [pos, setPos] = useState({ left: x, top: y });
	const [hi, setHi] = useState(0);

	// keep the whole menu on screen: flip to the left of / above the cursor when it would overflow
	useLayoutEffect(() => {
		const el = box.current;
		if (!el) return;
		applyMenuLook(el);
		const view = el.ownerDocument.defaultView;
		const r = el.getBoundingClientRect();
		const vw = view?.innerWidth ?? 1920;
		const vh = view?.innerHeight ?? 1080;
		setPos({
			left: x + r.width > vw - 6 ? Math.max(6, x - r.width) : x,
			top: y + r.height > vh - 6 ? Math.max(6, y - r.height) : y,
		});
	}, [x, y]);

	useEffect(() => {
		const doc = box.current?.ownerDocument;
		const view = doc?.defaultView;
		if (!doc || !view) return undefined;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.preventDefault();
				closeCursorMenu();
			} else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
				e.preventDefault();
				setHi((h) => (h + (e.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length);
			} else if (e.key === 'Enter') {
				e.preventDefault();
				const entry = entries[hi];
				closeCursorMenu();
				entry?.onSelect();
			}
		};
		doc.addEventListener('keydown', onKey, true);
		view.addEventListener('blur', closeCursorMenu);
		view.addEventListener('wheel', closeCursorMenu, { passive: true, capture: true });
		return () => {
			doc.removeEventListener('keydown', onKey, true);
			view.removeEventListener('blur', closeCursorMenu);
			view.removeEventListener('wheel', closeCursorMenu, true);
		};
	}, [entries, hi]);

	return (
		<div ref={box} className={`${nc('menu', 'contextMenuContents')} gpe-cm`} style={{ left: pos.left, top: pos.top }} role="menu" onContextMenu={(e) => e.preventDefault()}>
			{entries.map((en, i) => (
				<div
					key={en.label}
					role="menuitem"
					className={`${nc('menu', 'contextMenuItem')} gpe-select-item ${i === hi ? 'hi' : ''}`}
					onMouseEnter={() => setHi(i)}
					onMouseDown={(e) => {
						e.preventDefault();
						e.stopPropagation();
						closeCursorMenu();
						en.onSelect();
					}}
				>
					<span>{en.label}</span>
					{en.tag && <span className="gpe-cm-tag">{en.tag}</span>}
				</div>
			))}
		</div>
	);
}

/** Opens the menu at the mouse position of `e` (a right-click). */
export function showCursorMenu(e: { clientX: number; clientY: number; currentTarget: EventTarget | null }, entries: MenuEntry[]) {
	const el = e.currentTarget as (Node & { ownerDocument?: Document }) | null;
	const doc = el?.ownerDocument ?? document;
	closeCursorMenu(true);
	ensureStyles(doc);
	host = doc.createElement('div');
	host.className = 'gpe-cm-host';
	// a transparent catcher over the whole window: any click outside the menu closes it and is swallowed
	host.addEventListener('mousedown', (ev) => {
		if ((ev.target as Element).closest('.gpe-cm')) return;
		ev.preventDefault();
		closeCursorMenu();
	});
	host.addEventListener('contextmenu', (ev) => {
		ev.preventDefault();
		if (!(ev.target as Element).closest('.gpe-cm')) closeCursorMenu();
	});
	doc.body.appendChild(host);
	root = createRoot(host);
	root.render(<Menu x={e.clientX} y={e.clientY} entries={entries} />);
}
