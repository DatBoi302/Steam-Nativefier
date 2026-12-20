/**
 * The browser shows its focus ring as soon as ANY key is pressed (Shift, a letter), also on a button that was clicked with the mouse. Our rings are for
 * people who move with the keyboard: while the last move was made with the mouse, the document carries `data-gpe-mouse` and the rings of our own parts stay off.
 */

const MOVES = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);
const ROOTS = ['.gs', '.ep', '.gm', '[class^="gpe-"]', '[class*=" gpe-"]', '[class^="gst-"]', '[class^="gwi-"]', '[class^="ga-"]'];
const FLAG = 'data-gpe-mouse';

const onDown = (e: Event): void => (e.currentTarget as Document).documentElement.setAttribute(FLAG, '');
const onKey = (e: KeyboardEvent): void => {
	if (MOVES.has(e.key)) (e.currentTarget as Document).documentElement.removeAttribute(FLAG);
};

const watched = new WeakSet<Document>();

export function watchFocusRing(doc: Document): void {
	if (watched.has(doc)) return;
	watched.add(doc);
	const st = doc.getElementById('gpe-focus-css') ?? doc.head.appendChild(Object.assign(doc.createElement('style'), { id: 'gpe-focus-css' }));
	st.textContent = ROOTS.map((r) => `[${FLAG}] ${r}:focus-visible, [${FLAG}] ${r} :focus-visible`).join(', ') + ' { outline: none !important; }';
	doc.addEventListener('pointerdown', onDown, true);
	doc.addEventListener('keydown', onKey, true);
}
